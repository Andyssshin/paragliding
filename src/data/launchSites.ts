import { LaunchSite } from '../types/flight';

export const LAUNCH_SITES: LaunchSite[] = [
  {
    id: 'chamonix',
    name: '샤모니 플랑프라 (Planpraz)',
    region: '프랑스 알프스 · 몽블랑',
    lat: 45.9325,
    lon: 6.8548,
    launchAltitude: 2150,
    groundAltitude: 1035,
    headingDeg: 135,
    windSpeedMs: 3.5,
    windDirDeg: 145,
  },
  {
    id: 'interlaken',
    name: '인터라켄 베아텐베르크 (Beatenberg)',
    region: '스위스 알프스 · 툰 호수',
    lat: 46.6975,
    lon: 7.7985,
    launchAltitude: 1520,
    groundAltitude: 570,
    headingDeg: 145,
    windSpeedMs: 3.0,
    windDirDeg: 160,
  },
  {
    id: 'oludeniz',
    name: '욀뤼데니즈 바바다으 (Babadağ)',
    region: '튀르키예 · 블루 라군',
    lat: 36.5306,
    lon: 29.1764,
    launchAltitude: 1980,
    groundAltitude: 10,
    headingDeg: 235,
    windSpeedMs: 4.2,
    windDirDeg: 240,
  },
  {
    id: 'yumyeongsan',
    name: '양평 유명산 활공장',
    region: '대한민국 경기도 · 용문산맥',
    lat: 37.5758,
    lon: 127.4932,
    launchAltitude: 960,
    groundAltitude: 210,
    headingDeg: 215,
    windSpeedMs: 3.2,
    windDirDeg: 210,
  },
  {
    id: 'torrey-pines',
    name: '토리 파인즈 (Torrey Pines)',
    region: '미국 샌디에이고 · 태평양 해안',
    lat: 32.8902,
    lon: -117.2512,
    launchAltitude: 260,
    groundAltitude: 2,
    headingDeg: 270,
    windSpeedMs: 5.0,
    windDirDeg: 275,
  },
];

const EARTH_RADIUS_M = 6378137;
const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;

/**
 * Converts local ENU Three.js coordinates (ReorientationPlugin frame: +X = West, +Y = Up, +Z = North)
 * back into WGS84 latitude, longitude, and MSL altitude.
 */
export function localEnuToGeodetic(
  x: number,
  y: number,
  z: number,
  originLatDeg: number,
  originLonDeg: number,
  originAltM: number
): { lat: number; lon: number; altitude: number } {
  const originLatRad = originLatDeg * DEG_TO_RAD;
  const dLatDeg = (z / EARTH_RADIUS_M) * RAD_TO_DEG;
  const cosLat = Math.max(0.05, Math.cos(originLatRad));
  const dLonDeg = (-x / (EARTH_RADIUS_M * cosLat)) * RAD_TO_DEG;

  return {
    lat: originLatDeg + dLatDeg,
    lon: originLonDeg + dLonDeg,
    altitude: originAltM + y,
  };
}
