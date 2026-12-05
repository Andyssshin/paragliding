import * as THREE from 'three';
import {
  ControlInputs,
  FlightTelemetry,
  LaunchSite,
  ThermalColumn,
} from '../types/flight';
import { localEnuToGeodetic } from '../data/launchSites';

export const TRIM_AIRSPEED_KMH = 28;
export const TRIM_AIRSPEED_MS = TRIM_AIRSPEED_KMH / 3.6; // ~7.778 m/s

export interface ParagliderState {
  position: THREE.Vector3; // local Three.js ENU (+X West, +Y Up, +Z North)
  headingRad: number; // 0 = North (+Z), +PI/2 = East (-X)
  bankRad: number; // + = right bank (right wing down)
  pitchRad: number; // + = nose up
  airspeedMs: number;
  verticalSpeedMs: number;
  leftBrake: number; // 0..1
  rightBrake: number; // 0..1
  speedBar: number; // 0..1
  flightTimeSec: number;
  distanceMeters: number;
  landed: boolean;
  inThermal: boolean;
  thermalling: boolean;
  ridgeLiftMs: number;
  thermalLiftMs: number;
  activeThermalId: string | null;
  windSpeedMs: number;
  windDirDeg: number;
  groundY: number;
}

export function createInitialParagliderState(site: LaunchSite): ParagliderState {
  const headingRad = THREE.MathUtils.degToRad(site.headingDeg);
  return {
    position: new THREE.Vector3(0, 0, 0),
    headingRad,
    bankRad: 0,
    pitchRad: 0,
    airspeedMs: TRIM_AIRSPEED_MS,
    verticalSpeedMs: -0.9,
    leftBrake: 0,
    rightBrake: 0,
    speedBar: 0,
    flightTimeSec: 0,
    distanceMeters: 0,
    landed: false,
    inThermal: false,
    thermalling: false,
    ridgeLiftMs: 0,
    thermalLiftMs: 0,
    activeThermalId: null,
    windSpeedMs: site.windSpeedMs,
    windDirDeg: site.windDirDeg,
    groundY: -(site.launchAltitude - site.groundAltitude),
  };
}

export function generateThermalsForSite(site: LaunchSite): ThermalColumn[] {
  const baseHeading = THREE.MathUtils.degToRad(site.headingDeg);
  const valleyDrop = site.launchAltitude - site.groundAltitude;
  const columns: ThermalColumn[] = [];

  // Place first thermal right along the initial glide path (~210m out) so pilots can soar quickly
  const offsets = [
    { dist: 210, angleOffset: 0.03, radius: 130, strength: 3.1 },
    { dist: 560, angleOffset: -0.2, radius: 155, strength: 3.4 },
    { dist: 1020, angleOffset: 0.16, radius: 180, strength: 3.7 },
    { dist: 1580, angleOffset: -0.14, radius: 200, strength: 3.5 },
    { dist: 2250, angleOffset: 0.22, radius: 215, strength: 3.9 },
    { dist: 3050, angleOffset: -0.06, radius: 225, strength: 3.3 },
  ];

  offsets.forEach((o, idx) => {
    const angle = baseHeading + o.angleOffset;
    const x = -Math.sin(angle) * o.dist;
    const z = Math.cos(angle) * o.dist;
    columns.push({
      id: `thermal-${site.id}-${idx}`,
      x,
      z,
      radius: o.radius,
      baseY: -valleyDrop - 120,
      topY: 1150,
      strengthMs: o.strength,
    });
  });

  return columns;
}

/**
 * Computes instantaneous ambient wind velocity (ENU m/s) with realistic slow gusts and direction shifts.
 */
export function computeAmbientWind(
  site: LaunchSite,
  elapsedSec: number
): { wx: number; wz: number; speedMs: number; dirDeg: number } {
  const gustSpeed =
    site.windSpeedMs +
    Math.sin(elapsedSec * 0.22) * 0.9 +
    Math.cos(elapsedSec * 0.57) * 0.45;
  const speedMs = Math.max(0.8, gustSpeed);
  const dirShiftDeg = Math.sin(elapsedSec * 0.14) * 12;
  const dirDeg = (site.windDirDeg + dirShiftDeg + 360) % 360;

  // Wind blowing FROM dirDeg moves airmass toward (dirDeg + 180)
  const windMoveRad = THREE.MathUtils.degToRad(dirDeg) + Math.PI;
  const wx = -Math.sin(windMoveRad) * speedMs;
  const wz = Math.cos(windMoveRad) * speedMs;

  return { wx, wz, speedMs, dirDeg };
}

/**
 * Steps paraglider aerodynamics with 28 km/h trim airspeed, live wind, ridge lift, and thermal circling ("thermalling").
 */
export function stepParagliderPhysics(
  state: ParagliderState,
  inputs: ControlInputs,
  site: LaunchSite,
  thermals: ThermalColumn[],
  elapsedSec: number,
  dt: number,
  terrainGroundY: number | null,
  terrainSlopeAlongWind: number | null = null
): { wx: number; wz: number } {
  const safeDt = Math.min(dt, 0.05);
  const wind = computeAmbientWind(site, elapsedSec);
  state.windSpeedMs = wind.speedMs;
  state.windDirDeg = wind.dirDeg;

  if (terrainGroundY !== null) {
    state.groundY = terrainGroundY;
  }

  if (state.landed) {
    state.airspeedMs = THREE.MathUtils.damp(state.airspeedMs, 0, 4, safeDt);
    state.verticalSpeedMs = 0;
    state.bankRad = THREE.MathUtils.damp(state.bankRad, 0, 5, safeDt);
    state.pitchRad = THREE.MathUtils.damp(state.pitchRad, 0, 5, safeDt);
    state.thermalling = false;
    state.inThermal = false;
    state.ridgeLiftMs = 0;
    state.thermalLiftMs = 0;
    return { wx: wind.wx, wz: wind.wz };
  }

  state.flightTimeSec += safeDt;

  // 1. Dynamic Ridge Lift (릿지 상승풍): wind forced upward along mountain slope
  const agl = Math.max(0, state.position.y - state.groundY);
  const aglLiftBand =
    THREE.MathUtils.smoothstep(agl, 3, 24) * Math.exp(-Math.max(0, agl - 40) / 180);

  let measuredSlopeLift = 0;
  if (terrainSlopeAlongWind !== null && terrainSlopeAlongWind > 0.02) {
    measuredSlopeLift =
      wind.speedMs * Math.min(0.85, terrainSlopeAlongWind) * aglLiftBand * 1.15;
  }

  // Launch ridge soaring band along takeoff ridge face (ensures ridge lift works across all 3D terrain engines)
  const launchRad = THREE.MathUtils.degToRad(site.headingDeg);
  const launchFx = -Math.sin(launchRad);
  const launchFz = Math.cos(launchRad);
  const forwardFromCrest = state.position.x * launchFx + state.position.z * launchFz;
  const lateralAlongRidge = Math.abs(-state.position.x * launchFz + state.position.z * launchFx);

  // Positive when wind blows from valley up onto the ridge face
  const windIntoRidge = -(wind.wx * launchFx + wind.wz * launchFz);
  const ridgeFaceProx =
    forwardFromCrest > -95 && forwardFromCrest < 360
      ? 1 - Math.abs(forwardFromCrest - 85) / 275
      : 0;
  const ridgeWidthFade = THREE.MathUtils.clamp(1 - lateralAlongRidge / 1900, 0.25, 1);
  const ridgeAltBand =
    state.position.y > -240 && state.position.y < 280
      ? Math.max(0, 1 - Math.max(0, state.position.y - 60) / 220)
      : 0;

  const ridgeFaceLift =
    Math.max(0, ridgeFaceProx) *
    ridgeWidthFade *
    ridgeAltBand *
    Math.max(0.25, windIntoRidge / Math.max(0.5, wind.speedMs)) *
    wind.speedMs *
    0.58;

  const ridgeWave = 0.88 + Math.sin(elapsedSec * 0.45 + state.position.x * 0.008) * 0.14;
  const ridgeLift = Math.min(
    3.2,
    Math.max(measuredSlopeLift, ridgeFaceLift) * ridgeWave
  );
  state.ridgeLiftMs = ridgeLift;

  // 2. Thermal Updraft Columns (써멀 상승기류)
  let thermalLift = 0;
  let insideThermal = false;
  let strongestThermal: ThermalColumn | null = null;
  let strongestLift = 0;

  for (let i = 0; i < thermals.length; i++) {
    const t = thermals[i];
    if (state.position.y >= t.baseY && state.position.y <= t.topY) {
      const dx = state.position.x - t.x;
      const dz = state.position.z - t.z;
      const distSq = dx * dx + dz * dz;
      if (distSq < t.radius * t.radius) {
        const factor = 1 - Math.sqrt(distSq) / t.radius;
        const lift = t.strengthMs * Math.pow(factor, 0.65);
        thermalLift += lift;
        insideThermal = true;
        if (lift > strongestLift) {
          strongestLift = lift;
          strongestThermal = t;
        }
      }
    }
  }
  state.thermalLiftMs = thermalLift;
  state.inThermal = insideThermal;
  state.activeThermalId = strongestThermal ? strongestThermal.id : null;

  const steeringHeld = (inputs.left || inputs.right) && !(inputs.left && inputs.right);
  const isThermalling = insideThermal && steeringHeld && !inputs.accelerate;
  state.thermalling = isThermalling;

  // Map keyboard arrow controls to physical riser/brake inputs:
  // ArrowDown = dual brakes, ArrowLeft/Right = turn / thermalling circle, ArrowUp = speed bar
  const dualBrake = inputs.brake ? 0.85 : 0;
  const turnBrakeInput = isThermalling ? 0.68 : 0.82;
  const targetLeftBrake = THREE.MathUtils.clamp(
    dualBrake + (inputs.left ? turnBrakeInput : 0),
    0,
    1
  );
  const targetRightBrake = THREE.MathUtils.clamp(
    dualBrake + (inputs.right ? turnBrakeInput : 0),
    0,
    1
  );
  const targetSpeedBar =
    inputs.accelerate && !inputs.brake && !inputs.left && !inputs.right ? 1 : 0;

  state.leftBrake = THREE.MathUtils.damp(state.leftBrake, targetLeftBrake, 7.5, safeDt);
  state.rightBrake = THREE.MathUtils.damp(state.rightBrake, targetRightBrake, 7.5, safeDt);
  state.speedBar = THREE.MathUtils.damp(state.speedBar, targetSpeedBar, 5.0, safeDt);

  const avgBrake = (state.leftBrake + state.rightBrake) * 0.5;
  const turnDiff = state.rightBrake - state.leftBrake; // > 0 means turning right

  // Airspeed target: Trim = 28 km/h (7.78 m/s), Speed bar = ~46 km/h (12.8 m/s), Full brake = ~19 km/h (5.2 m/s)
  const targetAirspeed = isThermalling
    ? TRIM_AIRSPEED_MS * 0.94 // ~26 km/h optimal flat-turn thermalling speed
    : TRIM_AIRSPEED_MS + state.speedBar * 5.0 - avgBrake * 2.6;
  state.airspeedMs = THREE.MathUtils.damp(state.airspeedMs, targetAirspeed, 3.0, safeDt);

  // Coordinated bank & yaw rate
  const maxBankDeg = isThermalling ? 28 : 35;
  const targetBank =
    turnDiff * THREE.MathUtils.degToRad(maxBankDeg) / (isThermalling ? 0.68 : 0.82);
  state.bankRad = THREE.MathUtils.damp(
    state.bankRad,
    THREE.MathUtils.clamp(targetBank, -0.65, 0.65),
    5.2,
    safeDt
  );

  // Yaw rate: smooth 360-degree circling when thermalling (~11-12s per full circle)
  const yawFactor = isThermalling ? 1.12 : 0.92;
  const turnRate = Math.sin(state.bankRad) * yawFactor;
  state.headingRad = (state.headingRad + turnRate * safeDt + Math.PI * 2) % (Math.PI * 2);

  // Pitch: speed bar pitches nose down, brakes pitch nose up
  const targetPitch =
    avgBrake * THREE.MathUtils.degToRad(10) -
    state.speedBar * THREE.MathUtils.degToRad(8.5);
  state.pitchRad = THREE.MathUtils.damp(state.pitchRad, targetPitch, 5.0, safeDt);

  // Polar sink rate curve (m/s, negative = descending)
  let baseSink = -0.95;
  if (state.speedBar > 0.02) {
    baseSink -= state.speedBar * state.speedBar * 1.05;
  } else if (avgBrake > 0.02) {
    const minSinkBonus = Math.sin(Math.min(avgBrake, 0.5) * Math.PI) * 0.16;
    const deepStallPenalty = Math.max(0, avgBrake - 0.62) * 1.45;
    baseSink = baseSink + minSinkBonus - deepStallPenalty;
  }

  // Thermalling uses efficient flat turns with reduced sink penalty and core climb bonus
  const bankPenaltyGain = isThermalling ? 0.65 : 1.35;
  const bankSinkPenalty = (1 / Math.max(0.65, Math.cos(state.bankRad)) - 1) * bankPenaltyGain;
  const thermallingEfficiencyBonus = isThermalling ? 0.55 : 0;
  const gliderSink = baseSink - bankSinkPenalty;

  const targetVerticalSpeed =
    gliderSink + thermalLift + ridgeLift + thermallingEfficiencyBonus;
  state.verticalSpeedMs = THREE.MathUtils.damp(
    state.verticalSpeedMs,
    targetVerticalSpeed,
    3.6,
    safeDt
  );

  // Forward velocity in ENU (+X West, +Z North)
  const fx = -Math.sin(state.headingRad);
  const fz = Math.cos(state.headingRad);

  let vx = fx * state.airspeedMs + wind.wx;
  let vz = fz * state.airspeedMs + wind.wz;

  // When actively circling inside a thermal, gently stabilize orbit toward the thermal core
  // so wind drift does not push the pilot out while holding Left/Right
  if (isThermalling && strongestThermal) {
    const toCoreX = strongestThermal.x - state.position.x;
    const toCoreZ = strongestThermal.z - state.position.z;
    const dist = Math.hypot(toCoreX, toCoreZ);
    if (dist > 26) {
      const pullStrength = Math.min(3.4, (dist - 26) * 0.06);
      vx += (toCoreX / dist) * pullStrength - wind.wx * 0.55;
      vz += (toCoreZ / dist) * pullStrength - wind.wz * 0.55;
    } else {
      vx -= wind.wx * 0.55;
      vz -= wind.wz * 0.55;
    }
  }

  state.position.x += vx * safeDt;
  state.position.z += vz * safeDt;
  state.position.y += state.verticalSpeedMs * safeDt;

  const horizStep = Math.hypot(vx * safeDt, vz * safeDt);
  state.distanceMeters += horizStep;

  // Ground contact check
  const clearance = 2.4;
  if (state.position.y <= state.groundY + clearance) {
    state.position.y = state.groundY + clearance;
    state.landed = true;
    state.verticalSpeedMs = 0;
    state.thermalling = false;
  }

  return { wx: wind.wx, wz: wind.wz };
}

export function buildTelemetrySnapshot(
  state: ParagliderState,
  site: LaunchSite
): FlightTelemetry {
  const fx = -Math.sin(state.headingRad);
  const fz = Math.cos(state.headingRad);
  const windMoveRad = THREE.MathUtils.degToRad(state.windDirDeg) + Math.PI;
  const wx = -Math.sin(windMoveRad) * state.windSpeedMs;
  const wz = Math.cos(windMoveRad) * state.windSpeedMs;
  const groundSpeedMs = Math.hypot(
    fx * state.airspeedMs + wx,
    fz * state.airspeedMs + wz
  );

  const geo = localEnuToGeodetic(
    state.position.x,
    state.position.y,
    state.position.z,
    site.lat,
    site.lon,
    site.launchAltitude
  );

  const sinkAbs = Math.max(0.25, -state.verticalSpeedMs);
  const glideRatio = state.verticalSpeedMs >= -0.1 ? 99.9 : groundSpeedMs / sinkAbs;

  return {
    airspeedKmh: state.airspeedMs * 3.6,
    groundSpeedKmh: groundSpeedMs * 3.6,
    altitudeMsl: geo.altitude,
    altitudeAgl: Math.max(0, state.position.y - state.groundY),
    varioMs: state.verticalSpeedMs,
    headingDeg: (THREE.MathUtils.radToDeg(state.headingRad) + 360) % 360,
    glideRatio: Math.min(99.9, glideRatio),
    brakeAmount: (state.leftBrake + state.rightBrake) * 0.5,
    speedBarAmount: state.speedBar,
    bankDeg: THREE.MathUtils.radToDeg(state.bankRad),
    pitchDeg: THREE.MathUtils.radToDeg(state.pitchRad),
    lat: geo.lat,
    lon: geo.lon,
    inThermal: state.inThermal,
    thermalling: state.thermalling,
    ridgeLiftMs: state.ridgeLiftMs,
    thermalLiftMs: state.thermalLiftMs,
    windSpeedMs: state.windSpeedMs,
    windDirDeg: state.windDirDeg,
    landed: state.landed,
    flightTimeSec: state.flightTimeSec,
    distanceKm: state.distanceMeters / 1000,
  };
}
