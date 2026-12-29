import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { TilesRenderer } from '3d-tiles-renderer';
import { GoogleCloudAuthPlugin } from '3d-tiles-renderer/core/plugins';
import { GLTFExtensionsPlugin, ReorientationPlugin } from '3d-tiles-renderer/plugins';
import {
  CameraMode,
  ControlInputs,
  FlightTelemetry,
  GliderSpec,
  LaunchSite,
  TerrainEngine,
} from '../types/flight';
import {
  buildTelemetrySnapshot,
  createInitialParagliderState,
  generateThermalsForSite,
  ParagliderState,
  stepParagliderPhysics,
} from '../simulation/paragliderPhysics';
import { localEnuToGeodetic } from '../data/launchSites';
import { computeSolarAtmosphere, SolarAtmosphere } from '../simulation/solarPosition';
import { createParagliderModel, ParagliderRig } from '../three/createParagliderModel';
import { createFlightEnvironment } from '../three/createProceduralTerrain';
import { VarioAudioEngine } from '../audio/varioAudio';
import { Map3DCameraSyncState } from './GoogleMaps3DBackground';

// Pre-allocated math helpers for zero GC in the animation loop
const _camDesiredPos = new THREE.Vector3();
const _camLookTarget = new THREE.Vector3();
const _forwardVec = new THREE.Vector3();
const _rightVec = new THREE.Vector3();
const _upVec = new THREE.Vector3(0, 1, 0);
const _rayOrigin = new THREE.Vector3();
const _rayDir = new THREE.Vector3(0, -1, 0);
const _raycaster = new THREE.Raycaster();

interface ParagliderViewportProps {
  site: LaunchSite;
  glider: GliderSpec;
  flightStarted: boolean;
  paused: boolean;
  flightTimeMinutes: number;
  engine: TerrainEngine;
  cameraMode: CameraMode;
  audioEnabled: boolean;
  relaunchNonce: number;
  abortNonce: number;
  controlsRef: React.MutableRefObject<ControlInputs>;
  map3dCameraStateRef: React.MutableRefObject<Map3DCameraSyncState>;
  onTelemetry: (telemetry: FlightTelemetry) => void;
  onAttributionsChange: (attributions: string) => void;
  onEngineFallback: (nextEngine: TerrainEngine, reason?: string) => void;
  onTilesReadyChange: (ready: boolean) => void;
}

export const ParagliderViewport: React.FC<ParagliderViewportProps> = ({
  site,
  glider,
  flightStarted,
  paused,
  flightTimeMinutes,
  engine,
  cameraMode,
  audioEnabled,
  relaunchNonce,
  abortNonce,
  controlsRef,
  map3dCameraStateRef,
  onTelemetry,
  onAttributionsChange,
  onEngineFallback,
  onTilesReadyChange,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);

  // Store latest React props in refs so the WebGL scene never tears down on HUD updates
  const gliderRef = useRef<GliderSpec>(glider);
  gliderRef.current = glider;

  const flightStartedRef = useRef<boolean>(flightStarted);
  flightStartedRef.current = flightStarted;

  const pausedRef = useRef<boolean>(paused);
  pausedRef.current = paused;

  const flightTimeMinutesRef = useRef<number>(flightTimeMinutes);
  flightTimeMinutesRef.current = flightTimeMinutes;

  const cameraModeRef = useRef<CameraMode>(cameraMode);
  cameraModeRef.current = cameraMode;

  const engineRef = useRef<TerrainEngine>(engine);
  engineRef.current = engine;

  const onTelemetryRef = useRef(onTelemetry);
  onTelemetryRef.current = onTelemetry;

  const onAttributionsRef = useRef(onAttributionsChange);
  onAttributionsRef.current = onAttributionsChange;

  const onEngineFallbackRef = useRef(onEngineFallback);
  onEngineFallbackRef.current = onEngineFallback;

  const onTilesReadyRef = useRef(onTilesReadyChange);
  onTilesReadyRef.current = onTilesReadyChange;

  const audioEngineRef = useRef<VarioAudioEngine | null>(null);
  const paragliderRigRef = useRef<ParagliderRig | null>(null);
  const flightStateRef = useRef<ParagliderState>(
    createInitialParagliderState(site, glider)
  );
  const thermalsRef = useRef(generateThermalsForSite(site));

  // Update 3D wing livery immediately when user picks a different glider
  useEffect(() => {
    paragliderRigRef.current?.updateCanopyColors(glider.colors);
    if (!flightStartedRef.current) {
      const fresh = createInitialParagliderState(site, glider);
      flightStateRef.current = fresh;
      onTelemetryRef.current(buildTelemetrySnapshot(fresh, site));
    }
  }, [glider, site]);

  // Sync audio toggle & unlock Web Audio on first user interaction
  useEffect(() => {
    audioEngineRef.current?.setEnabled(audioEnabled);
  }, [audioEnabled]);

  // Silence the variometer & wind while the flight is paused
  useEffect(() => {
    audioEngineRef.current?.setPaused(paused);
  }, [paused]);

  useEffect(() => {
    const unlockAudio = () => {
      audioEngineRef.current?.unlock();
    };
    window.addEventListener('keydown', unlockAudio, { passive: true });
    window.addEventListener('pointerdown', unlockAudio, { passive: true });
    return () => {
      window.removeEventListener('keydown', unlockAudio);
      window.removeEventListener('pointerdown', unlockAudio);
    };
  }, []);

  // Reset flight position when relaunchNonce, site, or flightStarted changes
  useEffect(() => {
    const fresh = createInitialParagliderState(site, gliderRef.current);
    flightStateRef.current = fresh;
    thermalsRef.current = generateThermalsForSite(site);
    onTelemetryRef.current(buildTelemetrySnapshot(fresh, site));
  }, [site, relaunchNonce, flightStarted]);

  // Immediately stop flight when user clicks Abort Flight
  useEffect(() => {
    if (abortNonce <= 0) return;
    const state = flightStateRef.current;
    state.landed = true;
    state.airspeedMs = 0;
    state.verticalSpeedMs = 0;
    state.thermalling = false;
    state.inThermal = false;
    state.ridgeLiftMs = 0;
    state.thermalLiftMs = 0;
    state.leftBrake = 0;
    state.rightBrake = 0;
    state.speedBar = 0;
    state.bankRad = 0;
    state.pitchRad = 0;
    audioEngineRef.current?.update(0, 0, true, 0);
    onTelemetryRef.current(buildTelemetrySnapshot(state, site));
  }, [abortNonce, site]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;

    // Software WebGL detection per Three.js directives
    const isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      onEngineFallbackRef.current('procedural', 'WebGL 초기화 실패');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearColor(0x000000, 0);

    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    container.appendChild(canvas);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
    };
    canvas.addEventListener('webglcontextlost', handleContextLost, false);

    // Scene & Camera
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      62,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.25,
      55000
    );

    // Mandatory studio environment reflection (RoomEnvironment)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTexture;
    pmremGenerator.dispose();

    // Balanced outdoor 3-point lighting rig
    const keyLight = new THREE.DirectionalLight(0xfff5e0, 2.1);
    keyLight.position.set(1800, 2600, 1200);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 100;
    keyLight.shadow.camera.far = 6500;
    keyLight.shadow.camera.left = -45;
    keyLight.shadow.camera.right = 45;
    keyLight.shadow.camera.top = 45;
    keyLight.shadow.camera.bottom = -45;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);
    scene.add(keyLight.target);

    const hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x334155, 0.95);
    scene.add(hemiLight);

    const rimLight = new THREE.DirectionalLight(0xbae6fd, 0.55);
    rimLight.position.set(-1200, 900, -1400);
    scene.add(rimLight);

    // Procedural paraglider & environment
    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
    const paraglider = createParagliderModel(maxAnisotropy, gliderRef.current.colors);
    paraglider.root.rotation.order = 'YXZ';
    paragliderRigRef.current = paraglider;
    scene.add(paraglider.root);

    const thermals = thermalsRef.current;
    const env = createFlightEnvironment(site, thermals, {
      apiKey,
      maxAnisotropy,
      isSoftwareGl,
      onSatelliteSource: (source) => {
        if (engineRef.current === 'procedural') {
          onAttributionsRef.current(
            source === 'google'
              ? 'Google Satellite Imagery'
              : source === 'esri'
                ? 'Esri, Maxar, Earthstar Geographics'
                : source === 'bundled'
                  ? 'Contains modified Copernicus Sentinel data 2022–2024 · Elevation: Terrain Tiles (AWS)'
                  : 'EOX Sentinel-2 Cloudless'
          );
        }
      },
    });
    scene.add(env.skyDome);
    scene.add(env.windParticles);
    scene.add(env.thermalGroup);
    scene.add(env.fallbackTerrainGroup);

    // Audio engine
    const varioAudio = new VarioAudioEngine();
    varioAudio.setPaused(pausedRef.current);
    varioAudio.setEnabled(audioEnabled);
    audioEngineRef.current = varioAudio;

    // Optional Google Photorealistic 3D Tiles Renderer
    let tilesRenderer: TilesRenderer | null = null;
    let dracoLoader: DRACOLoader | null = null;
    let tilesErrorHandled = false;
    let tilesLoadedCount = 0;

    if (engine === 'tiles3d' && apiKey) {
      onTilesReadyRef.current(false);
      dracoLoader = new DRACOLoader();
      dracoLoader.setDecoderPath('/draco/');

      tilesRenderer = new TilesRenderer(
        'https://tile.googleapis.com/v1/3dtiles/root.json'
      );
      tilesRenderer.errorTarget = isSoftwareGl ? 6 : 2.0;
      tilesRenderer.fetchOptions = {
        headers: {
          'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
        },
      };
      tilesRenderer.registerPlugin(
        new GoogleCloudAuthPlugin({
          apiToken: apiKey,
          useRecommendedSettings: true,
        })
      );
      tilesRenderer.registerPlugin(
        new GLTFExtensionsPlugin({
          dracoLoader,
          autoDispose: false,
        })
      );
      tilesRenderer.registerPlugin(
        new ReorientationPlugin({
          lat: THREE.MathUtils.degToRad(site.lat),
          lon: THREE.MathUtils.degToRad(site.lon),
          height: site.launchAltitude,
        })
      );

      tilesRenderer.addEventListener('load-model', () => {
        tilesLoadedCount += 1;
        if (tilesLoadedCount === 1) {
          onTilesReadyRef.current(true);
        }
      });

      tilesRenderer.addEventListener('load-error', (ev: unknown) => {
        if (tilesErrorHandled) return;
        const errEvent = ev as { error?: { message?: string; status?: number }; url?: string };
        const msg = String(errEvent?.error?.message ?? '');
        const status = errEvent?.error?.status;

        if (status === 429 || msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
          tilesErrorHandled = true;
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          onEngineFallbackRef.current('procedural', '3D Tiles 할당량 초과');
          return;
        }

        // If root tileset itself fails (403/401/network), fall back cleanly to Maps 3D Engine
        if (tilesLoadedCount === 0) {
          tilesErrorHandled = true;
          console.warn('3D Tiles root load failed, falling back to Google Maps 3D Engine:', msg);
          onEngineFallbackRef.current('maps3d', 'Google Maps 3D 엔진으로 전환됨');
        }
      });

      scene.add(tilesRenderer.group);
    } else {
      onTilesReadyRef.current(true);
    }

    // Mouse/pointer camera look-around offset in Chase mode
    let dragActive = false;
    let lastPointerX = 0;
    let lastPointerY = 0;
    let camYawOffset = 0;
    let camPitchOffset = 0;

    const onPointerDown = (e: PointerEvent) => {
      dragActive = true;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragActive) return;
      const dx = e.clientX - lastPointerX;
      const dy = e.clientY - lastPointerY;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      camYawOffset = THREE.MathUtils.clamp(camYawOffset - dx * 0.005, -1.6, 1.6);
      camPitchOffset = THREE.MathUtils.clamp(camPitchOffset + dy * 0.004, -0.5, 0.7);
    };
    const onPointerUp = () => {
      dragActive = false;
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    // Initialize camera behind launch position immediately so frame 1 looks crisp
    const initState = flightStateRef.current;
    const initFx = -Math.sin(initState.headingRad);
    const initFz = Math.cos(initState.headingRad);
    camera.position.set(
      initState.position.x - initFx * 16,
      initState.position.y + 6.5,
      initState.position.z - initFz * 16
    );
    camera.lookAt(initState.position.x, initState.position.y + 1.8, initState.position.z);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Resize handling
    const handleResize = () => {
      if (!container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    // Animation loop state
    const clock = new THREE.Clock();
    let frameId = 0;
    let disposed = false;
    // Simulation time only advances while unpaused, so gusts & animations resume seamlessly
    let simElapsed = 0;
    let windX = 0;
    let windZ = 0;
    let lastTelemetryPush = 0;
    let lastRaycastTime = 0;
    let lastAttributionTime = 0;
    let raycastedGroundY: number | null = null;
    let raycastedSlopeAlongWind: number | null = null;
    const attributionsBuffer: Array<{ value: string; type: string }> = [];

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    let cachedAtmosMin = -9999;
    let cachedAtmos: SolarAtmosphere = computeSolarAtmosphere(
      site.lat,
      flightTimeMinutesRef.current
    );

    const tick = () => {
      if (disposed) return;

      // Read the clock every frame, even when paused, so resuming never sees a large delta
      const frameDt = clock.getDelta();
      const elapsed = clock.getElapsedTime();
      const isPaused = pausedRef.current;
      const dt = isPaused ? 0 : frameDt;
      simElapsed += dt;
      const currentEngine = engineRef.current;
      const state = flightStateRef.current;

      // Update solar position & atmosphere whenever simulated flight time changes
      const currentSimMinutes =
        flightTimeMinutesRef.current + (flightStartedRef.current ? state.flightTimeSec / 60 : 0);
      if (Math.abs(currentSimMinutes - cachedAtmosMin) >= 0.25) {
        cachedAtmosMin = currentSimMinutes;
        cachedAtmos = computeSolarAtmosphere(site.lat, currentSimMinutes);
        env.updateSkyAtmosphere(cachedAtmos);
        keyLight.color.copy(cachedAtmos.keyLightColor);
        keyLight.intensity = cachedAtmos.keyLightIntensity;
        hemiLight.color.copy(cachedAtmos.hemiSkyColor);
        hemiLight.groundColor.copy(cachedAtmos.hemiGroundColor);
        hemiLight.intensity = cachedAtmos.hemiIntensity;
      }

      // Update environment visibility per engine
      if (currentEngine === 'maps3d') {
        env.setSkyVisible(false);
        env.setFallbackTerrainVisible(false);
        scene.fog = null;
      } else if (currentEngine === 'tiles3d') {
        env.setSkyVisible(true);
        env.setFallbackTerrainVisible(false);
        if (!(scene.fog instanceof THREE.FogExp2)) {
          scene.fog = new THREE.FogExp2(cachedAtmos.horizonColor.getHex(), 0.000042);
        } else {
          scene.fog.color.copy(cachedAtmos.horizonColor);
          scene.fog.density = 0.000042;
        }
      } else {
        env.setSkyVisible(true);
        env.setFallbackTerrainVisible(true);
        if (!(scene.fog instanceof THREE.FogExp2)) {
          scene.fog = new THREE.FogExp2(cachedAtmos.horizonColor.getHex(), 0.000085);
        } else {
          scene.fog.color.copy(cachedAtmos.horizonColor);
          scene.fog.density = 0.000085;
        }
      }

      // Determine terrain elevation & along-wind slope beneath paraglider (for dynamic ridge lift)
      const windMoveRad = THREE.MathUtils.degToRad(state.windDirDeg) + Math.PI;
      const wHatX = -Math.sin(windMoveRad);
      const wHatZ = Math.cos(windMoveRad);

      if (currentEngine === 'procedural') {
        raycastedGroundY = env.getFallbackTerrainHeight(
          state.position.x,
          state.position.z
        );
        const hDown = env.getFallbackTerrainHeight(
          state.position.x + wHatX * 26,
          state.position.z + wHatZ * 26
        );
        const hUp = env.getFallbackTerrainHeight(
          state.position.x - wHatX * 26,
          state.position.z - wHatZ * 26
        );
        raycastedSlopeAlongWind = (hDown - hUp) / 52;
      } else if (
        currentEngine === 'tiles3d' &&
        tilesRenderer &&
        elapsed - lastRaycastTime > 0.14
      ) {
        lastRaycastTime = elapsed;
        _rayOrigin.set(state.position.x, state.position.y + 40, state.position.z);
        _raycaster.set(_rayOrigin, _rayDir);
        _raycaster.far = 4500;
        const hits = _raycaster.intersectObject(tilesRenderer.group, true);
        if (hits.length > 0) {
          raycastedGroundY = hits[0].point.y;
        }

        // Measure 3D tile slope upwind vs downwind along wind vector
        _rayOrigin.set(
          state.position.x + wHatX * 26,
          state.position.y + 80,
          state.position.z + wHatZ * 26
        );
        _raycaster.set(_rayOrigin, _rayDir);
        const downHits = _raycaster.intersectObject(tilesRenderer.group, true);

        _rayOrigin.set(
          state.position.x - wHatX * 26,
          state.position.y + 80,
          state.position.z - wHatZ * 26
        );
        _raycaster.set(_rayOrigin, _rayDir);
        const upHits = _raycaster.intersectObject(tilesRenderer.group, true);

        if (downHits.length > 0 && upHits.length > 0) {
          raycastedSlopeAlongWind = (downHits[0].point.y - upHits[0].point.y) / 52;
        }
      }

      if (isPaused) {
        // Hold the current flight state and last wind until the settings window closes
      } else if (flightStartedRef.current) {
        // Step paraglider flight aerodynamics with selected glider polar speed & glide ratio
        const windRes = stepParagliderPhysics(
          state,
          controlsRef.current,
          site,
          gliderRef.current,
          thermalsRef.current,
          simElapsed,
          dt,
          raycastedGroundY,
          raycastedSlopeAlongWind
        );
        windX = windRes.wx;
        windZ = windRes.wz;
      } else {
        // Pre-flight launch stand idle (gentle breeze indicator without descending)
        const windMoveRad = THREE.MathUtils.degToRad(site.windDirDeg) + Math.PI;
        windX = -Math.sin(windMoveRad) * site.windSpeedMs;
        windZ = Math.cos(windMoveRad) * site.windSpeedMs;
      }

      // Update paraglider 3D model transform & canopy deformation
      paraglider.root.position.copy(state.position);
      paraglider.root.rotation.y = -state.headingRad;
      paraglider.root.rotation.x = -state.pitchRad;
      paraglider.root.rotation.z = state.bankRad;
      paraglider.updateVisuals(
        state.leftBrake,
        state.rightBrake,
        state.speedBar,
        state.airspeedMs,
        simElapsed
      );

      // Align shadow keyLight with real solar azimuth & elevation
      const lightDirY = Math.max(0.14, cachedAtmos.sunDir.y);
      keyLight.position.set(
        state.position.x + cachedAtmos.sunDir.x * 3200,
        state.position.y + lightDirY * 3200,
        state.position.z + cachedAtmos.sunDir.z * 3200
      );
      keyLight.target.position.copy(state.position);

      // Update wind particles & thermals
      env.updateEnvironment(
        state.position,
        state.airspeedMs,
        windX,
        windZ,
        simElapsed,
        dt,
        state.activeThermalId
      );

      // Slowly relax manual mouse camera offset when not dragging
      if (!dragActive) {
        camYawOffset = THREE.MathUtils.damp(camYawOffset, 0, 2.2, dt);
        camPitchOffset = THREE.MathUtils.damp(camPitchOffset, 0, 2.2, dt);
      }

      // Compute forward & right vectors from current glider heading
      const effectiveHeading = state.headingRad + camYawOffset;
      _forwardVec.set(-Math.sin(effectiveHeading), 0, Math.cos(effectiveHeading));
      _rightVec.crossVectors(_upVec, _forwardVec).normalize();

      const mode = cameraModeRef.current;
      let targetFov = 62 + state.speedBar * 8.5;

      if (mode === 'pilot') {
        // First-person pilot cockpit view looking out over the harness & instruments
        const gFx = -Math.sin(state.headingRad);
        const gFz = Math.cos(state.headingRad);
        _camDesiredPos.set(
          state.position.x + gFx * 0.25,
          state.position.y + 0.52,
          state.position.z + gFz * 0.25
        );
        _camLookTarget.set(
          state.position.x + gFx * 45,
          state.position.y + 0.52 + Math.sin(state.pitchRad) * 28 - 4,
          state.position.z + gFz * 45
        );
        camera.position.lerp(_camDesiredPos, 1 - Math.exp(-18 * dt));
        camera.lookAt(_camLookTarget);
        targetFov = 72 + state.speedBar * 7;
      } else if (mode === 'wingtip') {
        // Wingtip action-cam looking back at pilot & valley
        const gFx = -Math.sin(state.headingRad);
        const gFz = Math.cos(state.headingRad);
        _rightVec.set(-gFz, 0, gFx); // local right
        _camDesiredPos.set(
          state.position.x - _rightVec.x * 5.8 - gFx * 1.4,
          state.position.y + 4.4,
          state.position.z - _rightVec.z * 5.8 - gFz * 1.4
        );
        _camLookTarget.set(
          state.position.x + gFx * 5,
          state.position.y + 1.2,
          state.position.z + gFz * 5
        );
        camera.position.lerp(_camDesiredPos, 1 - Math.exp(-10 * dt));
        camera.lookAt(_camLookTarget);
        targetFov = 68 + state.speedBar * 6;
      } else {
        // Third-person chase cam with dynamic speed-bar distance & look damping
        const chaseDist = 15.5 + state.speedBar * 2.2;
        const chaseHeight = 5.0 + camPitchOffset * 7.5;
        _camDesiredPos.set(
          state.position.x - _forwardVec.x * chaseDist,
          state.position.y + chaseHeight,
          state.position.z - _forwardVec.z * chaseDist
        );
        _camLookTarget.set(
          state.position.x + _forwardVec.x * 10,
          state.position.y + 1.8 - camPitchOffset * 4,
          state.position.z + _forwardVec.z * 10
        );
        camera.position.lerp(_camDesiredPos, 1 - Math.exp(-7.5 * dt));
        camera.lookAt(_camLookTarget);
      }

      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 4.5, dt);
        camera.updateProjectionMatrix();
      }

      // Sync Google Maps 3D camera state ref if maps3d mode is active
      if (currentEngine === 'maps3d') {
        const geo = localEnuToGeodetic(
          state.position.x,
          state.position.y,
          state.position.z,
          site.lat,
          site.lon,
          site.launchAltitude
        );
        map3dCameraStateRef.current.lat = geo.lat;
        map3dCameraStateRef.current.lon = geo.lon;
        map3dCameraStateRef.current.altitude = geo.altitude;
        map3dCameraStateRef.current.headingDeg =
          (THREE.MathUtils.radToDeg(effectiveHeading) + 360) % 360;
        map3dCameraStateRef.current.tiltDeg =
          mode === 'pilot' ? 84 : 74 - camPitchOffset * 18;
        map3dCameraStateRef.current.rangeM = mode === 'pilot' ? 2 : 18;
        map3dCameraStateRef.current.rollDeg =
          mode === 'pilot' ? THREE.MathUtils.radToDeg(state.bankRad) * 0.4 : 0;
      }

      // Update Google 3D Tiles LOD & traversal
      if (tilesRenderer && currentEngine === 'tiles3d') {
        camera.updateMatrixWorld();
        tilesRenderer.setCamera(camera);
        tilesRenderer.setResolutionFromRenderer(camera, renderer);
        tilesRenderer.update();

        if (elapsed - lastAttributionTime > 0.6) {
          lastAttributionTime = elapsed;
          attributionsBuffer.length = 0;
          tilesRenderer.getAttributions(attributionsBuffer);
          const textParts = attributionsBuffer
            .filter((a) => a.type === 'string' && a.value)
            .map((a) => a.value);
          onAttributionsRef.current(textParts.join(' · '));
        }
      }

      // Update procedural variometer-altimeter audio
      if (flightStartedRef.current) {
        varioAudio.update(
          state.airspeedMs,
          state.verticalSpeedMs,
          state.landed,
          state.windSpeedMs
        );
      } else {
        varioAudio.update(0, 0, true, 0);
      }

      // Push throttled telemetry snapshot (~12 Hz) to React HUD
      if (elapsed - lastTelemetryPush > 0.08) {
        lastTelemetryPush = elapsed;
        onTelemetryRef.current(buildTelemetrySnapshot(state, site));
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    if (isSoftwareGl) {
      frameId = window.setTimeout(tick, 16);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);

      varioAudio.dispose();
      audioEngineRef.current = null;
      paragliderRigRef.current = null;

      if (tilesRenderer) {
        scene.remove(tilesRenderer.group);
        tilesRenderer.dispose();
      }
      dracoLoader?.dispose();
      paraglider.dispose();
      env.dispose();
      envTexture.dispose();
      renderer.dispose();
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    };
  }, [site, engine, map3dCameraStateRef, controlsRef]);

  return (
    <div
      ref={mountRef}
      className="absolute inset-0 w-full h-full z-10 cursor-grab active:cursor-grabbing touch-none select-none"
    />
  );
};
