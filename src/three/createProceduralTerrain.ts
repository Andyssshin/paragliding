import * as THREE from 'three';
import { LaunchSite, ThermalColumn } from '../types/flight';
import { SolarAtmosphere } from '../simulation/solarPosition';
import {
  createSatelliteProjection,
  enuToMercatorUv,
  loadRealTerrainDem,
  loadSatelliteImageryMosaic,
  SatelliteProvider,
} from './satelliteTerrainLoader';

export interface FlightEnvironment {
  skyDome: THREE.Mesh;
  windParticles: THREE.Points;
  thermalGroup: THREE.Group;
  fallbackTerrainGroup: THREE.Group;
  getFallbackTerrainHeight: (x: number, z: number) => number;
  updateSkyAtmosphere: (atmos: SolarAtmosphere) => void;
  updateEnvironment: (
    playerPos: THREE.Vector3,
    airspeedMs: number,
    windVx: number,
    windVz: number,
    elapsed: number,
    dt: number,
    activeThermalId: string | null
  ) => void;
  setFallbackTerrainVisible: (visible: boolean) => void;
  setSkyVisible: (visible: boolean) => void;
  dispose: () => void;
}

export interface FlightEnvironmentOptions {
  apiKey?: string;
  maxAnisotropy?: number;
  isSoftwareGl?: boolean;
  onSatelliteSource?: (source: SatelliteProvider) => void;
}

function createSkyDome(): {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  disposables: Array<{ dispose: () => void }>;
} {
  const geo = new THREE.SphereGeometry(32000, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x0c4a6e) },
      midColor: { value: new THREE.Color(0x38bdf8) },
      horizonColor: { value: new THREE.Color(0xdbeafe) },
      groundColor: { value: new THREE.Color(0x1e293b) },
      sunDir: { value: new THREE.Vector3(0.45, 0.65, -0.6).normalize() },
      sunColor: { value: new THREE.Color(0xfffbeb) },
    },
    vertexShader: `
      varying vec3 vLocalDir;
      void main() {
        vLocalDir = normalize(position);
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 groundColor;
      uniform vec3 sunDir;
      uniform vec3 sunColor;
      varying vec3 vLocalDir;

      float starHash(vec3 p) {
        p = fract(p * vec3(443.897, 441.423, 437.195));
        p += dot(p, p.yzx + 19.19);
        return fract((p.x + p.y) * p.z);
      }

      void main() {
        vec3 dir = normalize(vLocalDir);
        float h = dir.y;
        vec3 col = horizonColor;
        if (h > 0.0) {
          float t1 = smoothstep(0.0, 0.18, h);
          float t2 = smoothstep(0.18, 0.75, h);
          col = mix(horizonColor, midColor, t1);
          col = mix(col, topColor, t2);
        } else {
          col = mix(horizonColor, groundColor, smoothstep(0.0, -0.25, h));
        }

        // Solar disc, inner corona, and atmospheric Mie scattering glow
        vec3 sDir = normalize(sunDir);
        float sunDot = max(dot(dir, sDir), 0.0);
        float aboveHorizon = smoothstep(-0.02, 0.025, h);
        float sunAbove = smoothstep(-0.08, 0.03, sDir.y);

        float solarDisc = smoothstep(0.99935, 0.99972, sunDot);
        float solarCorona = pow(sunDot, 160.0) * 0.85;
        float solarGlow = pow(sunDot, 10.0) * 0.34 * (1.0 - smoothstep(0.15, 0.75, h) * 0.55);

        col += sunColor * (solarGlow + solarCorona) * aboveHorizon * sunAbove;
        col = mix(col, sunColor * 1.35, solarDisc * aboveHorizon * sunAbove);

        // Subtle stars when sun is below or near horizon
        float nightMask = clamp(-sDir.y * 5.0, 0.0, 1.0) * smoothstep(0.05, 0.35, h);
        if (nightMask > 0.01) {
          vec3 grid = floor(dir * 260.0);
          float n = starHash(grid);
          if (n > 0.9965) {
            float twinkle = (n - 0.9965) / 0.0035;
            col += vec3(0.85, 0.92, 1.0) * twinkle * nightMask * 0.85;
          }
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return { mesh, material: mat, disposables: [geo, mat] };
}

function fbmHeight(x: number, z: number, valleyDrop: number, headingRad: number): number {
  const fx = -Math.sin(headingRad);
  const fz = Math.cos(headingRad);
  const forwardDist = x * fx + z * fz;

  const slopeT = THREE.MathUtils.smoothstep(forwardDist, -150, 1450);
  const baseElevation = -slopeT * valleyDrop - 22;

  const ridgeNoise =
    Math.sin(x * 0.0022) * Math.cos(z * 0.0022) * 145 +
    Math.sin(x * 0.0055 + 1.2) * Math.sin(z * 0.0048) * 62 +
    Math.cos((x + z) * 0.011) * 24;

  const centerFlatten = THREE.MathUtils.smoothstep(Math.hypot(x, z), 40, 350);
  return baseElevation + ridgeNoise * centerFlatten;
}

export function createFlightEnvironment(
  site: LaunchSite,
  thermals: ThermalColumn[],
  options: FlightEnvironmentOptions = {}
): FlightEnvironment {
  const disposables: Array<{ dispose: () => void }> = [];
  const abortController = new AbortController();

  // 1. Atmospheric Sky Dome
  const sky = createSkyDome();
  disposables.push(...sky.disposables);

  // 2. Wind Speed & Thermal Dust Particles around player
  const particleCount = 420;
  const particlePositions = new Float32Array(particleCount * 3);
  for (let i = 0; i < particleCount; i++) {
    particlePositions[i * 3] = (Math.random() - 0.5) * 240;
    particlePositions[i * 3 + 1] = (Math.random() - 0.5) * 120;
    particlePositions[i * 3 + 2] = (Math.random() - 0.5) * 240;
  }
  const particleGeo = new THREE.BufferGeometry();
  particleGeo.setAttribute(
    'position',
    new THREE.BufferAttribute(particlePositions, 3)
  );
  disposables.push(particleGeo);
  const particleMat = new THREE.PointsMaterial({
    color: 0xf8fafc,
    size: 0.75,
    transparent: true,
    opacity: 0.5,
    sizeAttenuation: true,
    depthWrite: false,
  });
  disposables.push(particleMat);
  const windParticles = new THREE.Points(particleGeo, particleMat);
  windParticles.frustumCulled = false;

  // 3. Thermal Updraft Ring Columns (sky markers pilots can fly into and circle inside)
  const thermalGroup = new THREE.Group();
  const ringGeo = new THREE.TorusGeometry(1, 0.024, 8, 44);
  ringGeo.rotateX(Math.PI / 2);
  disposables.push(ringGeo);

  const idleRingMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });
  const activeRingMat = new THREE.MeshBasicMaterial({
    color: 0x34d399,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
  });
  disposables.push(idleRingMat, activeRingMat);

  const thermalRings: Array<{
    thermalId: string;
    mesh: THREE.Mesh;
    baseRadius: number;
    baseOffset: number;
    baseY: number;
    topY: number;
  }> = [];
  for (const t of thermals) {
    const ringCount = 6;
    const step = (t.topY - t.baseY) / ringCount;
    for (let r = 0; r < ringCount; r++) {
      const ring = new THREE.Mesh(ringGeo, idleRingMat);
      const rScale = t.radius * 0.58;
      ring.scale.set(rScale, 1, rScale);
      ring.position.set(t.x, t.baseY + r * step, t.z);
      thermalGroup.add(ring);
      thermalRings.push({
        thermalId: t.id,
        mesh: ring,
        baseRadius: rScale,
        baseOffset: r * step,
        baseY: t.baseY,
        topY: t.topY,
      });
    }
  }

  // 4. Real Satellite Orthophoto + Real DEM Elevation 3D Mountain Terrain
  const fallbackTerrainGroup = new THREE.Group();
  fallbackTerrainGroup.visible = false;

  const valleyDrop = Math.max(220, site.launchAltitude - site.groundAltitude);
  const headingRad = THREE.MathUtils.degToRad(site.headingDeg);

  const terrainSize = 12000;
  const segments = 128;
  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, segments, segments);
  terrainGeo.rotateX(-Math.PI / 2);

  const proj = createSatelliteProjection(site, terrainSize, 13);
  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const uvAttr = terrainGeo.attributes.uv as THREE.BufferAttribute;

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    posAttr.setY(i, fbmHeight(x, z, valleyDrop, headingRad));
    const { u, v } = enuToMercatorUv(x, z, proj);
    uvAttr.setXY(i, u, v);
  }
  uvAttr.needsUpdate = true;
  terrainGeo.computeVertexNormals();
  disposables.push(terrainGeo);

  const texSize = options.isSoftwareGl ? 1024 : 2048;
  const satCanvas = document.createElement('canvas');
  satCanvas.width = texSize;
  satCanvas.height = texSize;
  const satCtx = satCanvas.getContext('2d');
  if (satCtx) {
    const grad = satCtx.createLinearGradient(0, 0, texSize, texSize);
    grad.addColorStop(0, '#46524b');
    grad.addColorStop(0.5, '#3b4744');
    grad.addColorStop(1, '#2f3a37');
    satCtx.fillStyle = grad;
    satCtx.fillRect(0, 0, texSize, texSize);
  }

  const satTexture = new THREE.CanvasTexture(satCanvas);
  satTexture.colorSpace = THREE.SRGBColorSpace;
  satTexture.anisotropy = Math.min(16, options.maxAnisotropy ?? 8);
  satTexture.minFilter = options.isSoftwareGl
    ? THREE.LinearFilter
    : THREE.LinearMipmapLinearFilter;
  satTexture.magFilter = THREE.LinearFilter;
  satTexture.generateMipmaps = !options.isSoftwareGl;
  satTexture.wrapS = THREE.ClampToEdgeWrapping;
  satTexture.wrapT = THREE.ClampToEdgeWrapping;
  disposables.push(satTexture);

  const terrainMat = new THREE.MeshStandardMaterial({
    map: satTexture,
    color: 0xffffff,
    roughness: 0.94,
    metalness: 0.0,
  });
  disposables.push(terrainMat);

  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  fallbackTerrainGroup.add(terrainMesh);

  let activeHeightSampler = (x: number, z: number) =>
    fbmHeight(x, z, valleyDrop, headingRad);

  // Stream real satellite orthophoto mosaic + real elevation DEM concurrently
  void loadSatelliteImageryMosaic(
    satCanvas,
    satTexture,
    proj,
    options.apiKey,
    abortController.signal,
    options.onSatelliteSource
  );

  void loadRealTerrainDem(site, terrainSize, abortController.signal).then((dem) => {
    if (!dem || abortController.signal.aborted) return;
    activeHeightSampler = dem.sampleLocalY;
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const z = posAttr.getZ(i);
      posAttr.setY(i, dem.sampleLocalY(x, z));
    }
    posAttr.needsUpdate = true;
    terrainGeo.computeVertexNormals();
    terrainGeo.computeBoundingSphere();
  });

  const getFallbackTerrainHeight = (x: number, z: number) => activeHeightSampler(x, z);

  const updateEnvironment = (
    playerPos: THREE.Vector3,
    _airspeedMs: number,
    windVx: number,
    windVz: number,
    elapsed: number,
    dt: number,
    activeThermalId: string | null
  ) => {
    sky.mesh.position.copy(playerPos);

    // Wrap wind particles within a 240x120x240 box centered on player, drifting with live wind
    const pArr = particleGeo.attributes.position.array as Float32Array;
    const stepX = windVx * 1.45 * dt;
    const stepZ = windVz * 1.45 * dt;
    const baseUp = (activeThermalId ? 3.2 : 1.5) * dt;
    for (let i = 0; i < particleCount; i++) {
      const idx = i * 3;
      const swirl = (i % 7) * 0.15;
      pArr[idx] += stepX * (0.85 + swirl * 0.3);
      pArr[idx + 1] += baseUp;
      pArr[idx + 2] += stepZ * (0.85 + swirl * 0.3);
      let dx = pArr[idx] - playerPos.x;
      let dy = pArr[idx + 1] - playerPos.y;
      let dz = pArr[idx + 2] - playerPos.z;

      if (dx > 120) dx -= 240;
      else if (dx < -120) dx += 240;
      if (dy > 60) dy -= 120;
      else if (dy < -60) dy += 120;
      if (dz > 120) dz -= 240;
      else if (dz < -120) dz += 240;

      pArr[idx] = playerPos.x + dx;
      pArr[idx + 1] = playerPos.y + dy;
      pArr[idx + 2] = playerPos.z + dz;
    }
    particleGeo.attributes.position.needsUpdate = true;

    // Animate rising thermal rings and highlight the thermal currently entered
    for (const tr of thermalRings) {
      const span = tr.topY - tr.baseY;
      const y = tr.baseY + ((tr.baseOffset + elapsed * 24) % span);
      const isActive = activeThermalId !== null && tr.thermalId === activeThermalId;
      tr.mesh.material = isActive ? activeRingMat : idleRingMat;
      tr.mesh.position.y = y;
      const pulse = 1 + Math.sin(elapsed * 1.8 + tr.baseOffset * 0.02) * (isActive ? 0.08 : 0.04);
      tr.mesh.rotation.y = elapsed * (isActive ? 0.65 : 0.3);
      tr.mesh.scale.set(tr.baseRadius * pulse, isActive ? 1.35 : 0.9, tr.baseRadius * pulse);
    }
  };

  const updateSkyAtmosphere = (atmos: SolarAtmosphere) => {
    sky.material.uniforms.topColor.value.copy(atmos.topColor);
    sky.material.uniforms.midColor.value.copy(atmos.midColor);
    sky.material.uniforms.horizonColor.value.copy(atmos.horizonColor);
    sky.material.uniforms.groundColor.value.copy(atmos.groundColor);
    sky.material.uniforms.sunDir.value.copy(atmos.sunDir);
    sky.material.uniforms.sunColor.value.copy(atmos.sunColor);
  };

  const setFallbackTerrainVisible = (visible: boolean) => {
    fallbackTerrainGroup.visible = visible;
  };

  const setSkyVisible = (visible: boolean) => {
    sky.mesh.visible = visible;
  };

  const dispose = () => {
    abortController.abort();
    disposables.forEach((d) => d.dispose());
  };

  return {
    skyDome: sky.mesh,
    windParticles,
    thermalGroup,
    fallbackTerrainGroup,
    getFallbackTerrainHeight,
    updateSkyAtmosphere,
    updateEnvironment,
    setFallbackTerrainVisible,
    setSkyVisible,
    dispose,
  };
}
