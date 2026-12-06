export type CameraMode = 'chase' | 'pilot' | 'wingtip';

export type TerrainEngine = 'tiles3d' | 'maps3d' | 'procedural';

export type GliderBrand =
  | 'Ozone'
  | 'Advance'
  | 'Gin'
  | 'Nova'
  | 'Niviuk'
  | 'BGD'
  | 'Skywalk'
  | 'UP'
  | 'Phi';

export type EnRating = 'EN B' | 'EN C' | 'EN D';

export interface GliderCanopyColors {
  primary: string;
  secondary: string;
  accent: string;
}

export interface GliderSpec {
  id: string;
  brand: GliderBrand;
  brandKo: string;
  model: string;
  enRating: EnRating;
  category: string; // e.g. High-B XC, 2-Liner XC
  glideRatio: number; // Still-air trim L/D
  trimSpeedKmh: number; // Hands-off trim airspeed
  maxSpeedKmh: number; // Full speedbar airspeed
  minSpeedKmh: number; // Deep brake minimum airspeed
  aspectRatio: number; // Flat aspect ratio
  barGlideRetention: number; // L/D fraction retained at full speedbar (0.62..0.80)
  colors: GliderCanopyColors;
  description: string;
}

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
  polarSinkMs: number;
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
