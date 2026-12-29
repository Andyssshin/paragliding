/// <reference types="google.maps" />
import * as THREE from 'three';
import { LAUNCH_SITES } from '../data/launchSites';
import { LaunchSite } from '../types/flight';

const EARTH_RADIUS_M = 6378137;
const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;

export type SatelliteProvider = 'google' | 'esri' | 'eox' | 'bundled';

// Set only by `vite build --mode page`, which ships terrain/ files next to the page
const USE_BUNDLED_TERRAIN = import.meta.env.VITE_BUNDLED_TERRAIN === 'true';

export interface SatelliteTerrainProjection {
  lat0: number;
  lon0: number;
  cosLat0: number;
  baseZoom: number;
  txMin: number;
  txMax: number;
  tyMin: number;
  tyMax: number;
  spanX: number;
  spanY: number;
}

export function localEnuToLatLon(
  x: number,
  z: number,
  lat0: number,
  lon0: number,
  cosLat0: number
): { lat: number; lon: number } {
  const lat = lat0 + (z / EARTH_RADIUS_M) * RAD_TO_DEG;
  const lon = lon0 - (x / (EARTH_RADIUS_M * cosLat0)) * RAD_TO_DEG;
  return { lat, lon };
}

function lonToTileX(lon: number, zoom: number): number {
  return ((lon + 180) / 360) * Math.pow(2, zoom);
}

function latToTileY(lat: number, zoom: number): number {
  const latRad = THREE.MathUtils.clamp(lat, -85.0511, 85.0511) * DEG_TO_RAD;
  return (
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) *
    Math.pow(2, zoom)
  );
}

export function createSatelliteProjection(
  site: LaunchSite,
  terrainSizeM: number,
  baseZoom = 13
): SatelliteTerrainProjection {
  const half = terrainSizeM * 0.5;
  const cosLat0 = Math.max(0.05, Math.cos(site.lat * DEG_TO_RAD));

  const nw = localEnuToLatLon(half, half, site.lat, site.lon, cosLat0);
  const se = localEnuToLatLon(-half, -half, site.lat, site.lon, cosLat0);

  const fxMin = lonToTileX(nw.lon, baseZoom);
  const fxMax = lonToTileX(se.lon, baseZoom);
  const fyMin = latToTileY(nw.lat, baseZoom);
  const fyMax = latToTileY(se.lat, baseZoom);

  const txMin = Math.floor(fxMin);
  const txMax = Math.floor(fxMax);
  const tyMin = Math.floor(fyMin);
  const tyMax = Math.floor(fyMax);

  return {
    lat0: site.lat,
    lon0: site.lon,
    cosLat0,
    baseZoom,
    txMin,
    txMax,
    tyMin,
    tyMax,
    spanX: Math.max(1, txMax - txMin + 1),
    spanY: Math.max(1, tyMax - tyMin + 1),
  };
}

export function enuToMercatorUv(
  x: number,
  z: number,
  proj: SatelliteTerrainProjection
): { u: number; v: number } {
  const { lat, lon } = localEnuToLatLon(x, z, proj.lat0, proj.lon0, proj.cosLat0);
  const fx = lonToTileX(lon, proj.baseZoom);
  const fy = latToTileY(lat, proj.baseZoom);
  const u = (fx - proj.txMin) / proj.spanX;
  const v = 1 - (fy - proj.tyMin) / proj.spanY;
  return { u, v };
}

async function tryCreateGoogleSatelliteSession(
  apiKey: string,
  signal: AbortSignal
): Promise<string | null> {
  try {
    const res = await fetch(
      `https://tile.googleapis.com/v1/createSession?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
        },
        body: JSON.stringify({
          mapType: 'satellite',
          language: 'ko-KR',
          region: 'KR',
        }),
        signal,
      }
    );
    if (res.status === 429) {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      return null;
    }
    if (!res.ok) return null;
    const data = (await res.json()) as { session?: string };
    return data.session ?? null;
  } catch {
    return null;
  }
}

function decodeBlobToImage(
  blob: Blob,
  signal: AbortSignal
): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve(null);
      return;
    }
    const objUrl = URL.createObjectURL(blob);
    const img = new Image();
    const finish = (result: HTMLImageElement | null) => {
      URL.revokeObjectURL(objUrl);
      img.onload = null;
      img.onerror = null;
      resolve(result);
    };
    const onAbort = () => finish(null);
    signal.addEventListener('abort', onAbort, { once: true });
    img.onload = () => {
      signal.removeEventListener('abort', onAbort);
      finish(img);
    };
    img.onerror = () => {
      signal.removeEventListener('abort', onAbort);
      finish(null);
    };
    img.src = objUrl;
  });
}

function loadCorsImageFallback(
  url: string,
  signal: AbortSignal
): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const finish = (result: HTMLImageElement | null) => {
      img.onload = null;
      img.onerror = null;
      resolve(result);
    };
    const onAbort = () => finish(null);
    signal.addEventListener('abort', onAbort, { once: true });
    img.onload = () => {
      signal.removeEventListener('abort', onAbort);
      finish(img);
    };
    img.onerror = () => {
      signal.removeEventListener('abort', onAbort);
      finish(null);
    };
    img.src = url;
  });
}

async function fetchTileImage(
  url: string,
  useGoogleHeader: boolean,
  signal: AbortSignal,
  minBytes = 1200
): Promise<HTMLImageElement | null> {
  if (signal.aborted) return null;
  try {
    const res = await fetch(url, {
      mode: 'cors',
      headers: useGoogleHeader
        ? { 'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio' }
        : undefined,
      signal,
    });
    if (res.status === 429 && useGoogleHeader) {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      return null;
    }
    if (!res.ok) return null;
    const blob = await res.blob();
    if (blob.size < minBytes) return null;
    return await decodeBlobToImage(blob, signal);
  } catch {
    if (!useGoogleHeader) {
      return await loadCorsImageFallback(url, signal);
    }
    return null;
  }
}

function buildTileUrl(
  provider: SatelliteProvider,
  z: number,
  x: number,
  y: number,
  googleSession: string | null,
  apiKey: string | undefined
): string {
  if (provider === 'google' && googleSession && apiKey) {
    return `https://tile.googleapis.com/v1/2dtiles/${z}/${x}/${y}?session=${encodeURIComponent(
      googleSession
    )}&key=${encodeURIComponent(apiKey)}`;
  }
  if (provider === 'esri') {
    return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
  }
  return `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2021_3857/default/g/${z}/${y}/${x}.jpg`;
}

/**
 * Loads real-world satellite orthophoto tiles onto a CanvasTexture aligned to the terrain mesh.
 * Probes Google 2D Satellite -> Esri World Imagery -> EOX Sentinel-2 Cloudless so tiles never silently fail.
 */
export async function loadSatelliteImageryMosaic(
  canvas: HTMLCanvasElement,
  texture: THREE.CanvasTexture,
  proj: SatelliteTerrainProjection,
  apiKey: string | undefined,
  signal: AbortSignal,
  onSourceResolved?: (source: SatelliteProvider) => void
): Promise<void> {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const centerTx = Math.floor((proj.txMin + proj.txMax) * 0.5);
  const centerTy = Math.floor((proj.tyMin + proj.tyMax) * 0.5);

  if (USE_BUNDLED_TERRAIN) {
    // The mosaic covers exactly the projection's zoom-13 tile range (see scripts/bake_terrain.py)
    const siteId = LAUNCH_SITES.find((s) => s.lat === proj.lat0 && s.lon === proj.lon0)?.id;
    if (!siteId) return;
    const mosaic = await fetchTileImage(`./terrain/${siteId}.jpg`, false, signal);
    if (!mosaic || signal.aborted) return;
    onSourceResolved?.('bundled');
    ctx.drawImage(mosaic, 0, 0, canvas.width, canvas.height);
    texture.needsUpdate = true;
    return;
  }

  let activeProvider: SatelliteProvider | null = null;
  let googleSession: string | null = null;
  let centerProbeImg: HTMLImageElement | null = null;

  // 1. Probe Google Map Tiles 2D Satellite if API key is present
  if (apiKey && apiKey.trim().length > 0) {
    googleSession = await tryCreateGoogleSatelliteSession(apiKey.trim(), signal);
    if (googleSession && !signal.aborted) {
      const probeUrl = buildTileUrl(
        'google',
        proj.baseZoom,
        centerTx,
        centerTy,
        googleSession,
        apiKey.trim()
      );
      centerProbeImg = await fetchTileImage(probeUrl, true, signal, 800);
      if (centerProbeImg) {
        activeProvider = 'google';
      }
    }
  }
  if (signal.aborted) return;

  // 2. Probe Esri World Imagery if Google 2D Satellite isn't active
  if (!activeProvider) {
    const esriProbeUrl = buildTileUrl('esri', proj.baseZoom, centerTx, centerTy, null, undefined);
    centerProbeImg = await fetchTileImage(esriProbeUrl, false, signal, 800);
    if (centerProbeImg) {
      activeProvider = 'esri';
    }
  }
  if (signal.aborted) return;

  // 3. Probe EOX Sentinel-2 Cloudless if Esri also failed
  if (!activeProvider) {
    const eoxProbeUrl = buildTileUrl('eox', proj.baseZoom, centerTx, centerTy, null, undefined);
    centerProbeImg = await fetchTileImage(eoxProbeUrl, false, signal, 500);
    if (centerProbeImg) {
      activeProvider = 'eox';
    }
  }
  if (!activeProvider || signal.aborted) return;

  onSourceResolved?.(activeProvider);
  const useGoogleHeader = activeProvider === 'google';

  // Draw probed center tile immediately
  if (centerProbeImg) {
    const dx = ((centerTx - proj.txMin) / proj.spanX) * canvas.width;
    const dy = ((centerTy - proj.tyMin) / proj.spanY) * canvas.height;
    const dw = canvas.width / proj.spanX;
    const dh = canvas.height / proj.spanY;
    ctx.drawImage(centerProbeImg, dx, dy, dw + 1, dh + 1);
    texture.needsUpdate = true;
  }

  // Phase 1: Base zoom Z=13 tiles covering the entire 12x12km mountain range
  let drawnSinceUpload = 0;
  const baseTasks: Array<Promise<void>> = [];
  for (let ty = proj.tyMin; ty <= proj.tyMax; ty++) {
    for (let tx = proj.txMin; tx <= proj.txMax; tx++) {
      if (tx === centerTx && ty === centerTy && centerProbeImg) continue;
      const dx = ((tx - proj.txMin) / proj.spanX) * canvas.width;
      const dy = ((ty - proj.tyMin) / proj.spanY) * canvas.height;
      const dw = canvas.width / proj.spanX;
      const dh = canvas.height / proj.spanY;

      const url = buildTileUrl(
        activeProvider,
        proj.baseZoom,
        tx,
        ty,
        googleSession,
        apiKey?.trim()
      );
      baseTasks.push(
        fetchTileImage(url, useGoogleHeader, signal, 800).then(async (img) => {
          if (signal.aborted) return;
          let finalImg = img;
          // If primary provider missed a single tile, fall back to EOX for that tile
          if (!finalImg && activeProvider !== 'eox') {
            const fallbackUrl = buildTileUrl('eox', proj.baseZoom, tx, ty, null, undefined);
            finalImg = await fetchTileImage(fallbackUrl, false, signal, 500);
          }
          if (!finalImg || signal.aborted) return;
          ctx.drawImage(finalImg, dx, dy, dw + 1, dh + 1);
          drawnSinceUpload += 1;
          if (drawnSinceUpload >= 4) {
            drawnSinceUpload = 0;
            texture.needsUpdate = true;
          }
        })
      );
    }
  }
  await Promise.all(baseTasks);
  if (signal.aborted) return;
  texture.needsUpdate = true;

  // Phase 2: Higher-detail Z=14 tiles over the central ~6x6km launch ridge & valley flight corridor
  const detailZoom = proj.baseZoom + 1; // 14 (supported across Google, Esri, and EOX)
  const scaleDiff = Math.pow(2, detailZoom - proj.baseZoom); // 2
  const centerHalfM = 3000;
  const nwCenter = localEnuToLatLon(
    centerHalfM,
    centerHalfM,
    proj.lat0,
    proj.lon0,
    proj.cosLat0
  );
  const seCenter = localEnuToLatLon(
    -centerHalfM,
    -centerHalfM,
    proj.lat0,
    proj.lon0,
    proj.cosLat0
  );
  const cxMin = Math.floor(lonToTileX(nwCenter.lon, detailZoom));
  const cxMax = Math.floor(lonToTileX(seCenter.lon, detailZoom));
  const cyMin = Math.floor(latToTileY(nwCenter.lat, detailZoom));
  const cyMax = Math.floor(latToTileY(seCenter.lat, detailZoom));

  const detailTasks: Array<Promise<void>> = [];
  for (let cy = cyMin; cy <= cyMax; cy++) {
    for (let cx = cxMin; cx <= cxMax; cx++) {
      const fxBase = cx / scaleDiff;
      const fyBase = cy / scaleDiff;
      const dx = ((fxBase - proj.txMin) / proj.spanX) * canvas.width;
      const dy = ((fyBase - proj.tyMin) / proj.spanY) * canvas.height;
      const dw = (1 / scaleDiff / proj.spanX) * canvas.width;
      const dh = (1 / scaleDiff / proj.spanY) * canvas.height;

      const url = buildTileUrl(
        activeProvider,
        detailZoom,
        cx,
        cy,
        googleSession,
        apiKey?.trim()
      );
      detailTasks.push(
        fetchTileImage(url, useGoogleHeader, signal, 2400).then((img) => {
          if (!img || signal.aborted) return;
          ctx.drawImage(img, dx, dy, dw + 0.8, dh + 0.8);
        })
      );
    }
  }
  await Promise.all(detailTasks);
  if (!signal.aborted) {
    texture.needsUpdate = true;
  }
}

export interface RealDemGrid {
  sampleLocalY: (x: number, z: number) => number;
}

async function fetchBundledElevations(
  siteId: string,
  signal: AbortSignal
): Promise<number[] | null> {
  try {
    const res = await fetch(`./terrain/${siteId}.json`, { signal });
    return res.ok ? ((await res.json()) as number[]) : null;
  } catch {
    return null;
  }
}

async function fetchOpenMeteoElevations(
  coords: Array<{ lat: number; lon: number }>,
  signal: AbortSignal
): Promise<number[] | null> {
  const chunkSize = 90;
  const chunks: Array<Array<{ lat: number; lon: number }>> = [];
  for (let i = 0; i < coords.length; i += chunkSize) {
    chunks.push(coords.slice(i, i + chunkSize));
  }

  try {
    const results = await Promise.all(
      chunks.map(async (chunk) => {
        const lats = chunk.map((c) => c.lat.toFixed(5)).join(',');
        const lons = chunk.map((c) => c.lon.toFixed(5)).join(',');
        const res = await fetch(
          `https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lons}`,
          { signal }
        );
        if (!res.ok) throw new Error(`DEM HTTP ${res.status}`);
        const json = (await res.json()) as { elevation?: number[] };
        if (!Array.isArray(json.elevation) || json.elevation.length !== chunk.length) {
          throw new Error('Invalid elevation response');
        }
        return json.elevation;
      })
    );
    return results.flat();
  } catch {
    return null;
  }
}

async function fetchGoogleElevations(
  coords: Array<{ lat: number; lon: number }>,
  signal: AbortSignal
): Promise<number[] | null> {
  if (typeof google === 'undefined' || !google.maps?.ElevationService) {
    return null;
  }
  try {
    const elevator = new google.maps.ElevationService();
    const chunkSize = 400;
    const out: number[] = [];
    for (let i = 0; i < coords.length; i += chunkSize) {
      if (signal.aborted) return null;
      const chunk = coords.slice(i, i + chunkSize);
      const res = await elevator.getElevationForLocations({
        locations: chunk.map((c) => ({ lat: c.lat, lng: c.lon })),
      });
      if (!res?.results || res.results.length !== chunk.length) {
        return null;
      }
      for (const r of res.results) {
        out.push(r.elevation);
      }
    }
    return out;
  } catch {
    return null;
  }
}

function sampleBilinearGrid(
  grid: Float32Array,
  n: number,
  halfSpan: number,
  x: number,
  z: number
): number {
  const u = THREE.MathUtils.clamp((x + halfSpan) / (halfSpan * 2), 0, 1) * (n - 1);
  const v = THREE.MathUtils.clamp((z + halfSpan) / (halfSpan * 2), 0, 1) * (n - 1);
  const ix = Math.min(n - 2, Math.floor(u));
  const iz = Math.min(n - 2, Math.floor(v));
  const fx = u - ix;
  const fz = v - iz;

  const h00 = grid[iz * n + ix];
  const h10 = grid[iz * n + ix + 1];
  const h01 = grid[(iz + 1) * n + ix];
  const h11 = grid[(iz + 1) * n + ix + 1];

  const h0 = h00 + (h10 - h00) * fx;
  const h1 = h01 + (h11 - h01) * fx;
  return h0 + (h1 - h0) * fz;
}

/**
 * Fetches real-world DEM elevations for both the 12x12km macro range and 3.6x3.6km takeoff ridge.
 */
export async function loadRealTerrainDem(
  site: LaunchSite,
  terrainSizeM: number,
  signal: AbortSignal
): Promise<RealDemGrid | null> {
  const cosLat0 = Math.max(0.05, Math.cos(site.lat * DEG_TO_RAD));
  const outerHalf = terrainSizeM * 0.5;
  const outerN = 21; // 441 points (~600m spacing)
  const innerHalf = 1800;
  const innerN = 15; // 225 points (~257m spacing right around ridge & launch)

  const coords: Array<{ lat: number; lon: number }> = [];
  for (let iz = 0; iz < outerN; iz++) {
    const z = -outerHalf + (iz / (outerN - 1)) * (outerHalf * 2);
    for (let ix = 0; ix < outerN; ix++) {
      const x = -outerHalf + (ix / (outerN - 1)) * (outerHalf * 2);
      coords.push(localEnuToLatLon(x, z, site.lat, site.lon, cosLat0));
    }
  }
  for (let iz = 0; iz < innerN; iz++) {
    const z = -innerHalf + (iz / (innerN - 1)) * (innerHalf * 2);
    for (let ix = 0; ix < innerN; ix++) {
      const x = -innerHalf + (ix / (innerN - 1)) * (innerHalf * 2);
      coords.push(localEnuToLatLon(x, z, site.lat, site.lon, cosLat0));
    }
  }

  let elevations = USE_BUNDLED_TERRAIN
    ? await fetchBundledElevations(site.id, signal)
    : await fetchGoogleElevations(coords, signal);
  if (signal.aborted) return null;
  if (!elevations && !USE_BUNDLED_TERRAIN) {
    elevations = await fetchOpenMeteoElevations(coords, signal);
  }
  if (!elevations || signal.aborted || elevations.length !== coords.length) {
    return null;
  }

  const outerCount = outerN * outerN;
  const outerGrid = new Float32Array(outerCount);
  const innerGrid = new Float32Array(innerN * innerN);
  for (let i = 0; i < outerCount; i++) outerGrid[i] = elevations[i];
  for (let i = 0; i < innerN * innerN; i++) innerGrid[i] = elevations[outerCount + i];

  const sampleMsl = (x: number, z: number): number => {
    const hOuter = sampleBilinearGrid(outerGrid, outerN, outerHalf, x, z);
    const maxAbs = Math.max(Math.abs(x), Math.abs(z));
    if (maxAbs >= innerHalf) return hOuter;
    const hInner = sampleBilinearGrid(innerGrid, innerN, innerHalf, x, z);
    const blend = 1 - THREE.MathUtils.smoothstep(maxAbs, innerHalf * 0.72, innerHalf);
    return hOuter + (hInner - hOuter) * blend;
  };

  // Anchor launch point (0, 0) cleanly 22m below initial takeoff altitude so launch always clears the crest
  const launchDemMsl = sampleMsl(0, 0);

  return {
    sampleLocalY: (x: number, z: number) => sampleMsl(x, z) - launchDemMsl - 22,
  };
}
