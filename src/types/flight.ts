export type CameraMode = 'chase' | 'pilot' | 'wingtip';

export type TerrainEngine = 'tiles3d' | 'maps3d' | 'procedural';

export interface LaunchSite {
  id: string;
  name: string;
  region: string;
  lat: number;
  lon: number;
  launchAltitude: number; // meters MSL
  groundAltitude: number; // valley floor meters MSL
  headingDeg: number; // initial launch compass heading (0 = North, 90 = East)
  windSpeedMs: number;
  windDirDeg: number;
}

export interface ControlInputs {
  left: boolean;
  right: boolean;
  brake: boolean;
  accelerate: boolean;
}

export interface ThermalColumn {
  id: string;
  x: number;
  z: number;
  radius: number;
  baseY: number;
  topY: number;
  strengthMs: number;
}

export interface FlightTelemetry {
  airspeedKmh: number;
  groundSpeedKmh: number;
  altitudeMsl: number;
  altitudeAgl: number;
  varioMs: number;
  headingDeg: number;
  glideRatio: number;
  brakeAmount: number; // 0..1
  speedBarAmount: number; // 0..1
  bankDeg: number;
  pitchDeg: number;
  lat: number;
  lon: number;
  inThermal: boolean;
  thermalling: boolean;
  ridgeLiftMs: number;
  thermalLiftMs: number;
  windSpeedMs: number;
  windDirDeg: number;
  landed: boolean;
  flightTimeSec: number;
  distanceKm: number;
}
