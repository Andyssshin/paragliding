import * as THREE from 'three';

export interface SolarAtmosphere {
  sunDir: THREE.Vector3; // ENU (+X West, +Y Up, +Z North)
  elevationDeg: number;
  azimuthDeg: number; // 0 = North, 90 = East, 180 = South, 270 = West
  compassKo: string;
  phaseLabel: string;
  topColor: THREE.Color;
  midColor: THREE.Color;
  horizonColor: THREE.Color;
  groundColor: THREE.Color;
  sunColor: THREE.Color;
  keyLightColor: THREE.Color;
  keyLightIntensity: number;
  hemiSkyColor: THREE.Color;
  hemiGroundColor: THREE.Color;
  hemiIntensity: number;
}

const COMPASS_KO = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];

export function parseTimeStringToMinutes(timeStr: string): number {
  const parts = timeStr.split(':');
  if (parts.length !== 2) return 14 * 60 + 30;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 14 * 60 + 30;
  return THREE.MathUtils.clamp(Math.floor(h) * 60 + Math.floor(m), 0, 1439);
}

export function formatMinutesToHHMM(totalMinutes: number): string {
  const wrapped = ((Math.floor(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
}

/**
 * Computes realistic solar position in Three.js ENU (+X West, +Y Up, +Z North)
 * and matching atmospheric sky/lighting colors for the given latitude and local solar time.
 */
export function computeSolarAtmosphere(
  latDeg: number,
  timeMinutes: number
): SolarAtmosphere {
  const wrappedMinutes = ((timeMinutes % 1440) + 1440) % 1440;
  const hours = wrappedMinutes / 60;

  // Solar declination (~+15 deg for peak spring/summer XC soaring season)
  const declRad = THREE.MathUtils.degToRad(15);
  const latRad = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(latDeg, -85, 85));
  // Hour angle: negative in morning, 0 at 12:00 solar noon, positive in afternoon
  const hourAngleRad = THREE.MathUtils.degToRad((hours - 12) * 15);

  // Equatorial to horizontal (East, North, Up)
  const sinLat = Math.sin(latRad);
  const cosLat = Math.cos(latRad);
  const sinDecl = Math.sin(declRad);
  const cosDecl = Math.cos(declRad);
  const sinH = Math.sin(hourAngleRad);
  const cosH = Math.cos(hourAngleRad);

  const east = -cosDecl * sinH;
  const north = cosLat * sinDecl - sinLat * cosDecl * cosH;
  const up = sinLat * sinDecl + cosLat * cosDecl * cosH;

  // Map (East, Up, North) into Three.js local ENU (+X = West = -East, +Y = Up, +Z = North)
  const sunDir = new THREE.Vector3(-east, up, north).normalize();

  const elevationDeg = THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(up, -1, 1)));
  // Azimuth clockwise from North (0=N, 90=E, 180=S, 270=W)
  const azimuthDeg =
    (THREE.MathUtils.radToDeg(Math.atan2(east, north)) + 360) % 360;
  const compassIdx = Math.round(azimuthDeg / 45) % 8;
  const compassKo = COMPASS_KO[compassIdx];

  let phaseLabel = '주간';
  if (elevationDeg < -6) {
    phaseLabel = '야간';
  } else if (elevationDeg < 6) {
    phaseLabel = hours < 12 ? '일출 · 여명' : '일몰 · 노을';
  } else if (hours < 11) {
    phaseLabel = '오전';
  } else if (hours <= 14) {
    phaseLabel = '정오';
  } else if (elevationDeg < 18) {
    phaseLabel = '늦은 오후 · 골든아워';
  } else {
    phaseLabel = '오후';
  }

  // Smooth interpolation factors across Night -> Sunset/Sunrise -> Golden Hour -> Midday
  const dayFactor = THREE.MathUtils.smoothstep(elevationDeg, -4, 28);
  const goldenFactor =
    THREE.MathUtils.smoothstep(elevationDeg, -7, 4) *
    (1 - THREE.MathUtils.smoothstep(elevationDeg, 8, 28));
  const nightFactor = 1 - THREE.MathUtils.smoothstep(elevationDeg, -10, 2);

  const topDay = new THREE.Color(0x0c4a6e);
  const topGolden = new THREE.Color(0x1e3a5f);
  const topNight = new THREE.Color(0x020617);

  const midDay = new THREE.Color(0x38bdf8);
  const midGolden = new THREE.Color(0xf97316).lerp(new THREE.Color(0x60a5fa), 0.45);
  const midNight = new THREE.Color(0x0f172a);

  const horizonDay = new THREE.Color(0xdbeafe);
  const horizonGolden = new THREE.Color(0xfb923c);
  const horizonNight = new THREE.Color(0x1e293b);

  const topColor = topDay
    .clone()
    .lerp(topGolden, goldenFactor)
    .lerp(topNight, nightFactor);
  const midColor = midDay
    .clone()
    .lerp(midGolden, goldenFactor)
    .lerp(midNight, nightFactor);
  const horizonColor = horizonDay
    .clone()
    .lerp(horizonGolden, goldenFactor)
    .lerp(horizonNight, nightFactor);
  const groundColor = new THREE.Color(0x1e293b).lerp(
    new THREE.Color(0x020617),
    nightFactor * 0.85
  );

  const sunColor = new THREE.Color(0xfffbeb)
    .lerp(new THREE.Color(0xf97316), goldenFactor * 0.9)
    .lerp(new THREE.Color(0x94a3b8), nightFactor);

  const keyLightColor = new THREE.Color(0xfff5e0)
    .lerp(new THREE.Color(0xfdba74), goldenFactor * 0.9)
    .lerp(new THREE.Color(0x64748b), nightFactor);

  const keyLightIntensity = THREE.MathUtils.lerp(
    0.38,
    2.2,
    Math.max(dayFactor, goldenFactor * 0.55)
  );

  const hemiSkyColor = new THREE.Color(0x93c5fd)
    .lerp(new THREE.Color(0xfdba74), goldenFactor * 0.55)
    .lerp(new THREE.Color(0x1e293b), nightFactor * 0.85);

  const hemiGroundColor = new THREE.Color(0x334155).lerp(
    new THREE.Color(0x0f172a),
    nightFactor * 0.8
  );

  const hemiIntensity = THREE.MathUtils.lerp(0.32, 0.98, dayFactor * 0.85 + goldenFactor * 0.35);

  return {
    sunDir,
    elevationDeg,
    azimuthDeg,
    compassKo,
    phaseLabel,
    topColor,
    midColor,
    horizonColor,
    groundColor,
    sunColor,
    keyLightColor,
    keyLightIntensity,
    hemiSkyColor,
    hemiGroundColor,
    hemiIntensity,
  };
}
