import * as THREE from 'three';
import {
  ControlInputs,
  FlightTelemetry,
  GliderSpec,
  LaunchSite,
  ThermalColumn,
} from '../types/flight';
import { localEnuToGeodetic } from '../data/launchSites';
import { DEFAULT_GLIDER } from '../data/gliders';

export interface ParagliderState {
  position: THREE.Vector3; // local Three.js ENU (+X West, +Y Up, +Z North)
  headingRad: number; // 0 = North (+Z), +PI/2 = East (-X)
  bankRad: number; // + = right bank (right wing down)
  pitchRad: number; // + = nose up
  airspeedMs: number;
  verticalSpeedMs: number;
  polarSinkMs: number; // Negative value representing pure glider sink rate (m/s)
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

export function createInitialParagliderState(
  site: LaunchSite,
  glider: GliderSpec = DEFAULT_GLIDER
): ParagliderState {
  const headingRad = THREE.MathUtils.degToRad(site.headingDeg);
  const trimAirspeedMs = glider.trimSpeedKmh / 3.6;
  const trimSinkMs = -(trimAirspeedMs / Math.max(4, glider.glideRatio));
  return {
    position: new THREE.Vector3(0, 0, 0),
    headingRad,
    bankRad: 0,
    pitchRad: 0,
    airspeedMs: trimAirspeedMs,
    verticalSpeedMs: trimSinkMs,
    polarSinkMs: trimSinkMs,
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

  // Offset initial thermals slightly left/right of the launch path so hands-off flight
  // cleanly glides downward at polar sink rate while pilots can steer into visible thermals to climb.
  const offsets = [
    { dist: 330, angleOffset: 0.25, radius: 135, strength: 3.1 },
    { dist: 510, angleOffset: -0.26, radius: 145, strength: 3.4 },
    { dist: 960, angleOffset: 0.14, radius: 170, strength: 3.7 },
    { dist: 1520, angleOffset: -0.18, radius: 190, strength: 3.6 },
    { dist: 2180, angleOffset: 0.22, radius: 205, strength: 3.9 },
    { dist: 2980, angleOffset: -0.08, radius: 220, strength: 3.4 },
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
      topY: 1200,
      strengthMs: o.strength,
    });
  });

  return columns;
}

/**
 * Computes instantaneous ambient wind velocity (ENU m/s) with slow gusts and direction shifts.
 */
export function computeAmbientWind(
  site: LaunchSite,
  elapsedSec: number
): { wx: number; wz: number; speedMs: number; dirDeg: number } {
  const gustSpeed =
    site.windSpeedMs +
    Math.sin(elapsedSec * 0.22) * 0.8 +
    Math.cos(elapsedSec * 0.57) * 0.4;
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
 * Steps paraglider polar aerodynamics using the selected glider's trim/max/min airspeed
 * and glide ratio (L/D), combined with terrain-hugging ridge lift, thermal updrafts,
 * and valley/lee sink so the aircraft both descends and climbs realistically.
 */
export function stepParagliderPhysics(
  state: ParagliderState,
  inputs: ControlInputs,
  site: LaunchSite,
  glider: GliderSpec,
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
    state.polarSinkMs = 0;
    state.bankRad = THREE.MathUtils.damp(state.bankRad, 0, 5, safeDt);
    state.pitchRad = THREE.MathUtils.damp(state.pitchRad, 0, 5, safeDt);
    state.thermalling = false;
    state.inThermal = false;
    state.ridgeLiftMs = 0;
    state.thermalLiftMs = 0;
    return { wx: wind.wx, wz: wind.wz };
  }

  state.flightTimeSec += safeDt;

  // 1. Terrain-Hugging Ridge Lift (릿지 상승풍):
  // Only forms near the slope (AGL < ~95m) where ambient wind pushes air upward along a ridge face.
  const agl = Math.max(0, state.position.y - state.groundY);
  const aglLiftBand =
    THREE.MathUtils.smoothstep(agl, 4, 22) * (1 - THREE.MathUtils.smoothstep(agl, 42, 96));

  let measuredSlopeLift = 0;
  if (terrainSlopeAlongWind !== null && terrainSlopeAlongWind > 0.05) {
    measuredSlopeLift =
      wind.speedMs * Math.min(0.8, terrainSlopeAlongWind) * aglLiftBand * 1.15;
  }

  // Launch ridge edge soaring band (tightly bound to low AGL near the takeoff ridge crest)
  const launchRad = THREE.MathUtils.degToRad(site.headingDeg);
  const launchFx = -Math.sin(launchRad);
  const launchFz = Math.cos(launchRad);
  const forwardFromCrest = state.position.x * launchFx + state.position.z * launchFz;
  const lateralAlongRidge = Math.abs(-state.position.x * launchFz + state.position.z * launchFx);

  const windIntoRidge = -(wind.wx * launchFx + wind.wz * launchFz);
  const windAlignment = Math.max(0, windIntoRidge / Math.max(0.5, wind.speedMs));
  const ridgeCrestProx =
    forwardFromCrest > -35 && forwardFromCrest < 135
      ? 1 - Math.abs(forwardFromCrest - 40) / 95
      : 0;
  const ridgeWidthFade = THREE.MathUtils.clamp(1 - lateralAlongRidge / 1200, 0, 1);

  const ridgeCrestLift =
    Math.max(0, ridgeCrestProx) *
    ridgeWidthFade *
    aglLiftBand *
    windAlignment *
    wind.speedMs *
    0.58;

  const ridgeWave = 0.9 + Math.sin(elapsedSec * 0.45 + state.position.x * 0.008) * 0.1;
  const ridgeLift = Math.min(2.8, Math.max(measuredSlopeLift, ridgeCrestLift) * ridgeWave);
  state.ridgeLiftMs = ridgeLift;

  // 2. Thermal Updraft Columns + Outer Sink Halo (써멀 상승기류 및 주변 하강기류)
  let thermalLift = 0;
  let outerThermalSink = 0;
  let insideThermal = false;
  let strongestThermal: ThermalColumn | null = null;
  let strongestLift = 0;

  for (let i = 0; i < thermals.length; i++) {
    const t = thermals[i];
    if (state.position.y >= t.baseY && state.position.y <= t.topY) {
      const dx = state.position.x - t.x;
      const dz = state.position.z - t.z;
      const distSq = dx * dx + dz * dz;
      const outerRadius = t.radius * 1.45;
      if (distSq < t.radius * t.radius) {
        const factor = 1 - Math.sqrt(distSq) / t.radius;
        const lift = t.strengthMs * Math.pow(factor, 0.65);
        thermalLift += lift;
        insideThermal = true;
        if (lift > strongestLift) {
          strongestLift = lift;
          strongestThermal = t;
        }
      } else if (distSq < outerRadius * outerRadius) {
        // Subtle descending air surrounding a thermal core
        const dist = Math.sqrt(distSq);
        const haloT = 1 - Math.abs(dist - t.radius * 1.22) / (t.radius * 0.23);
        outerThermalSink = Math.max(outerThermalSink, Math.max(0, haloT) * 0.28);
      }
    }
  }
  state.thermalLiftMs = thermalLift;
  state.inThermal = insideThermal;
  state.activeThermalId = strongestThermal ? strongestThermal.id : null;

  const steeringHeld = (inputs.left || inputs.right) && !(inputs.left && inputs.right);
  const isThermalling = insideThermal && steeringHeld && !inputs.accelerate;
  state.thermalling = isThermalling;

  // 3. Map Keyboard / Touch Controls to Brakes & Speed-Bar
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

  // 4. Glider-Specific Airspeed & Polar Sink Rate (driven by trim/max/min speed & L/D)
  const trimMs = glider.trimSpeedKmh / 3.6;
  const maxMs = glider.maxSpeedKmh / 3.6;
  const minMs = glider.minSpeedKmh / 3.6;

  let targetAirspeed = trimMs;
  if (isThermalling) {
    targetAirspeed = THREE.MathUtils.lerp(trimMs, minMs, 0.28);
  } else if (state.speedBar > 0.01) {
    targetAirspeed = THREE.MathUtils.lerp(trimMs, maxMs, state.speedBar);
  } else if (avgBrake > 0.01) {
    targetAirspeed = THREE.MathUtils.lerp(trimMs, minMs, avgBrake);
  }

  state.airspeedMs = THREE.MathUtils.damp(state.airspeedMs, targetAirspeed, 3.2, safeDt);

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

  const yawFactor = isThermalling ? 1.12 : 0.92;
  const turnRate = Math.sin(state.bankRad) * yawFactor;
  state.headingRad = (state.headingRad + turnRate * safeDt + Math.PI * 2) % (Math.PI * 2);

  // Pitch angle: speedbar pitches nose down, brakes pitch nose up
  const targetPitch =
    avgBrake * THREE.MathUtils.degToRad(9.5) -
    state.speedBar * THREE.MathUtils.degToRad(8.5);
  state.pitchRad = THREE.MathUtils.damp(state.pitchRad, targetPitch, 5.0, safeDt);

  // Compute instantaneous polar glide ratio L/D along the wing's real polar curve
  let polarLD = glider.glideRatio;
  if (state.speedBar > 0.01) {
    // Higher EN-C/EN-D wings retain flatter L/D on bar via barGlideRetention
    const barLoss = (1 - glider.barGlideRetention) * state.speedBar * state.speedBar;
    polarLD = glider.glideRatio * (1 - barLoss);
  } else if (avgBrake > 0.01) {
    // Light brake (~0.3) approaches minimum sink; deep brake (>0.55) increases profile drag & sink
    const lightBrakeEfficiency = Math.sin(Math.min(avgBrake, 0.45) * (Math.PI / 0.45)) * 0.06;
    const deepBrakeDrag = Math.max(0, avgBrake - 0.5) * 0.72;
    polarLD = glider.glideRatio * Math.max(0.42, 1 + lightBrakeEfficiency - deepBrakeDrag);
  }

  // Pure polar sink rate = -(Airspeed / Effective L/D)
  const basePolarSink = -(state.airspeedMs / Math.max(3.5, polarLD));

  // Banking increases wing loading (1 / cos(phi)) and sink rate
  const bankPenaltyGain = isThermalling ? 0.55 : 1.3;
  const bankSinkPenalty = (1 / Math.max(0.65, Math.cos(state.bankRad)) - 1) * bankPenaltyGain;
  const gliderSink = basePolarSink - bankSinkPenalty;
  state.polarSinkMs = gliderSink;

  // Ambient air vertical motion: subtle valley/lee-side wave sink outside lift cores
  const ambientAirWave = Math.sin(elapsedSec * 0.35 + state.position.z * 0.004) * 0.12;
  const thermallingCoreBonus = isThermalling ? 0.45 : 0;

  const targetVerticalSpeed =
    gliderSink + thermalLift + ridgeLift + thermallingCoreBonus - outerThermalSink + ambientAirWave;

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

  // When actively circling inside a thermal, stabilize orbit around thermal core
  if (isThermalling && strongestThermal) {
    const toCoreX = strongestThermal.x - state.position.x;
    const toCoreZ = strongestThermal.z - state.position.z;
    const dist = Math.hypot(toCoreX, toCoreZ);
    if (dist > 28) {
      const pullStrength = Math.min(3.4, (dist - 28) * 0.06);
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
    state.polarSinkMs = 0;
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
    polarSinkMs: state.polarSinkMs,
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
