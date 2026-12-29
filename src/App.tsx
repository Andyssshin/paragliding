import React, { useCallback, useEffect, useRef, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { Activity, X } from 'lucide-react';
import {
  LAUNCH_SITES,
} from './data/launchSites';
import { DEFAULT_GLIDER } from './data/gliders';
import {
  computeSolarAtmosphere,
  formatMinutesToHHMM,
  parseTimeStringToMinutes,
} from './simulation/solarPosition';
import {
  CameraMode,
  ControlInputs,
  FlightTelemetry,
  GliderSpec,
  LaunchSite,
  TerrainEngine,
} from './types/flight';
import {
  GoogleMaps3DBackground,
  Map3DCameraSyncState,
} from './components/GoogleMaps3DBackground';
import { ParagliderViewport } from './components/ParagliderViewport';
import { ControlDock } from './components/ControlDock';
import { PlaceSearchModal } from './components/PlaceSearchModal';
import { AltimeterVarioWidget } from './components/AltimeterVarioWidget';
import { PreFlightModal } from './components/PreFlightModal';

const API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';

function formatHeadingCompass(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round(((deg % 360) / 45)) % 8;
  return `${Math.round(deg).toString().padStart(3, '0')}° ${dirs[idx]}`;
}

function formatCompassDir(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

export default function App() {
  const hasMapsApiKey = API_KEY.trim().length > 0;

  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [selectedGlider, setSelectedGlider] = useState<GliderSpec>(DEFAULT_GLIDER);
  const [selectedSite, setSelectedSite] = useState<LaunchSite>(LAUNCH_SITES[0]);
  const [flightTimeStr, setFlightTimeStr] = useState<string>('15:30');
  const [flightStarted, setFlightStarted] = useState(false);
  const [setupOpen, setSetupOpen] = useState(true);
  const [engine, setEngine] = useState<TerrainEngine>(
    hasMapsApiKey ? 'tiles3d' : 'procedural'
  );
  const [cameraMode, setCameraMode] = useState<CameraMode>('chase');
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [telemetryOpen, setTelemetryOpen] = useState(true);
  const [altimeterOpen, setAltimeterOpen] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [relaunchNonce, setRelaunchNonce] = useState(0);
  const [abortNonce, setAbortNonce] = useState(0);
  const [flightAborted, setFlightAborted] = useState(false);
  const [tilesReady, setTilesReady] = useState(!hasMapsApiKey);
  const [attributions, setAttributions] = useState<string>('');
  const [engineNotice, setEngineNotice] = useState<string | null>(null);

  const [activeInputs, setActiveInputs] = useState<ControlInputs>({
    left: false,
    right: false,
    brake: false,
    accelerate: false,
  });

  const controlsRef = useRef<ControlInputs>({
    left: false,
    right: false,
    brake: false,
    accelerate: false,
  });

  const map3dCameraStateRef = useRef<Map3DCameraSyncState>({
    lat: LAUNCH_SITES[0].lat,
    lon: LAUNCH_SITES[0].lon,
    altitude: LAUNCH_SITES[0].launchAltitude,
    headingDeg: LAUNCH_SITES[0].headingDeg,
    tiltDeg: 74,
    rangeM: 18,
    rollDeg: 0,
  });

  const initialPolarSink =
    -(DEFAULT_GLIDER.trimSpeedKmh / 3.6) / DEFAULT_GLIDER.glideRatio;

  const [telemetry, setTelemetry] = useState<FlightTelemetry>({
    airspeedKmh: DEFAULT_GLIDER.trimSpeedKmh,
    groundSpeedKmh: DEFAULT_GLIDER.trimSpeedKmh,
    altitudeMsl: LAUNCH_SITES[0].launchAltitude,
    altitudeAgl: LAUNCH_SITES[0].launchAltitude - LAUNCH_SITES[0].groundAltitude,
    varioMs: initialPolarSink,
    headingDeg: LAUNCH_SITES[0].headingDeg,
    glideRatio: DEFAULT_GLIDER.glideRatio,
    polarSinkMs: initialPolarSink,
    brakeAmount: 0,
    speedBarAmount: 0,
    bankDeg: 0,
    pitchDeg: 0,
    lat: LAUNCH_SITES[0].lat,
    lon: LAUNCH_SITES[0].lon,
    inThermal: false,
    thermalling: false,
    ridgeLiftMs: 0,
    thermalLiftMs: 0,
    windSpeedMs: LAUNCH_SITES[0].windSpeedMs,
    windDirDeg: LAUNCH_SITES[0].windDirDeg,
    landed: false,
    flightTimeSec: 0,
    distanceKm: 0,
  });

  // Listen for Google Maps Platform Demo Key quota exhaustion events
  useEffect(() => {
    const onQuotaExceeded = () => {
      setQuotaExceeded(true);
    };
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => {
      window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
    };
  }, []);

  const updateInputState = useCallback(
    (key: keyof ControlInputs, pressed: boolean) => {
      if (controlsRef.current[key] === pressed) return;
      controlsRef.current[key] = pressed;
      setActiveInputs({ ...controlsRef.current });
    },
    []
  );

  // Keyboard arrow controls + quick flight hotkeys
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!flightStarted || setupOpen || searchOpen) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }

      switch (e.code) {
        case 'ArrowLeft':
          e.preventDefault();
          updateInputState('left', true);
          break;
        case 'ArrowRight':
          e.preventDefault();
          updateInputState('right', true);
          break;
        case 'ArrowDown':
          e.preventDefault();
          updateInputState('brake', true);
          break;
        case 'ArrowUp':
          e.preventDefault();
          updateInputState('accelerate', true);
          break;
        case 'KeyC':
          setCameraMode((prev) =>
            prev === 'chase' ? 'pilot' : prev === 'pilot' ? 'wingtip' : 'chase'
          );
          break;
        case 'KeyH':
          setDockCollapsed((prev) => !prev);
          break;
        case 'KeyM':
          setAudioEnabled((prev) => !prev);
          break;
        case 'KeyR':
          setFlightAborted(false);
          setRelaunchNonce((n) => n + 1);
          break;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      switch (e.code) {
        case 'ArrowLeft':
          updateInputState('left', false);
          break;
        case 'ArrowRight':
          updateInputState('right', false);
          break;
        case 'ArrowDown':
          updateInputState('brake', false);
          break;
        case 'ArrowUp':
          updateInputState('accelerate', false);
          break;
      }
    };

    const onBlur = () => {
      controlsRef.current = {
        left: false,
        right: false,
        brake: false,
        accelerate: false,
      };
      setActiveInputs({ ...controlsRef.current });
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [updateInputState, flightStarted, setupOpen, searchOpen]);

  const handleSelectSite = useCallback(
    (site: LaunchSite) => {
      setSelectedSite(site);
      setFlightAborted(false);
      if (flightStarted && !setupOpen) {
        setRelaunchNonce((n) => n + 1);
      }
      map3dCameraStateRef.current = {
        lat: site.lat,
        lon: site.lon,
        altitude: site.launchAltitude,
        headingDeg: site.headingDeg,
        tiltDeg: 74,
        rangeM: 18,
        rollDeg: 0,
      };
    },
    [flightStarted, setupOpen]
  );

  const handleStartFlight = useCallback(() => {
    controlsRef.current = {
      left: false,
      right: false,
      brake: false,
      accelerate: false,
    };
    setActiveInputs({ ...controlsRef.current });
    setFlightAborted(false);
    setFlightStarted(true);
    setSetupOpen(false);
    setRelaunchNonce((n) => n + 1);
    map3dCameraStateRef.current = {
      lat: selectedSite.lat,
      lon: selectedSite.lon,
      altitude: selectedSite.launchAltitude,
      headingDeg: selectedSite.headingDeg,
      tiltDeg: 74,
      rangeM: 18,
      rollDeg: 0,
    };
  }, [selectedSite]);

  const handleRelaunch = useCallback(() => {
    setFlightAborted(false);
    setFlightStarted(true);
    setRelaunchNonce((n) => n + 1);
  }, []);

  const handleAbortFlight = useCallback(() => {
    controlsRef.current = {
      left: false,
      right: false,
      brake: false,
      accelerate: false,
    };
    setActiveInputs({ ...controlsRef.current });
    setFlightAborted(true);
    setAbortNonce((n) => n + 1);
  }, []);

  const handleEngineFallback = useCallback(
    (nextEngine: TerrainEngine, reason?: string) => {
      setEngine((curr) => {
        if (curr === nextEngine) return curr;
        if (reason) setEngineNotice(reason);
        return nextEngine;
      });
    },
    []
  );

  const handleMap3DError = useCallback(() => {
    setEngine('procedural');
    setEngineNotice('실시간 위성 DEM 지형 엔진으로 전환되었습니다.');
  }, []);

  const varioColor =
    telemetry.varioMs > 0.25
      ? 'text-emerald-400'
      : telemetry.varioMs < -1.8
        ? 'text-amber-400'
        : 'text-slate-100';

  const flightModeLabel = telemetry.landed
    ? flightAborted
      ? '비행 중단됨'
      : '착륙 완료'
    : telemetry.thermalling
      ? '써멀링 상승 중'
      : telemetry.inThermal
        ? '써멀 진입 (←/→ 선회)'
        : telemetry.ridgeLiftMs > 0.35 && telemetry.varioMs > 0.1
          ? '릿지 상승풍 비행'
          : telemetry.speedBarAmount > 0.25
            ? '스피드바 가속'
            : telemetry.brakeAmount > 0.25
              ? '브레이크 감속'
              : '트림 활공';

  const flightModeColor = telemetry.thermalling
    ? 'text-emerald-400 font-semibold'
    : telemetry.inThermal
      ? 'text-amber-300 font-medium'
      : telemetry.ridgeLiftMs > 0.35 && telemetry.varioMs > 0.1
        ? 'text-sky-300 font-medium'
        : 'text-slate-200';

  const content = (
    <div className="relative w-screen h-dvh overflow-hidden bg-slate-950">
      {/* Demo Key Quota Exceeded Banner (Required Case A Defense) */}
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Optional Google Maps 3D Engine Background (Fallback/Selectable Mode) */}
      {hasMapsApiKey && (
        <GoogleMaps3DBackground
          site={selectedSite}
          cameraStateRef={map3dCameraStateRef}
          active={engine === 'maps3d'}
          onMapError={handleMap3DError}
        />
      )}

      {/* Primary Three.js WebGL Viewport (Paraglider + Google 3D Tiles / Satellite DEM) */}
      <ParagliderViewport
        site={selectedSite}
        glider={selectedGlider}
        flightStarted={flightStarted}
        paused={flightStarted && setupOpen}
        flightTimeMinutes={parseTimeStringToMinutes(flightTimeStr)}
        engine={engine}
        cameraMode={cameraMode}
        audioEnabled={audioEnabled}
        relaunchNonce={relaunchNonce}
        abortNonce={abortNonce}
        controlsRef={controlsRef}
        map3dCameraStateRef={map3dCameraStateRef}
        onTelemetry={setTelemetry}
        onAttributionsChange={setAttributions}
        onEngineFallback={handleEngineFallback}
        onTilesReadyChange={setTilesReady}
      />

      {/* In-Flight Cockpit HUD Overlays */}
      {flightStarted && (
        <>
          {/* Top-Left Minimal Brand & Active Glider + Launch Metadata */}
          <header className="fixed top-2.5 left-2.5 sm:top-4 sm:left-4 z-20 pointer-events-none max-w-[38vw] sm:max-w-[44vw]">
            <div className="px-2.5 py-1.5 sm:px-4 sm:py-2.5 rounded-xl bg-slate-950/85 border border-white/10 shadow-lg">
              <div className="font-display text-xs sm:text-base font-bold tracking-tight text-white leading-tight truncate">
                {selectedGlider.brand} {selectedGlider.model}
                <span className="hidden sm:inline text-xs font-medium text-sky-300 ml-1.5">
                  {selectedGlider.enRating} · {selectedGlider.glideRatio.toFixed(1)}:1
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-[10px] sm:text-xs text-slate-300 mt-0.5 truncate">
                <span className="truncate">{selectedSite.name}</span>
                <span aria-hidden="true" className="text-slate-500">
                  ·
                </span>
                <span className="font-mono-tabular text-amber-300 shrink-0">
                  {formatMinutesToHHMM(
                    parseTimeStringToMinutes(flightTimeStr) + telemetry.flightTimeSec / 60
                  )}
                </span>
                <span aria-hidden="true" className="text-slate-500 hidden md:inline">
                  ·
                </span>
                <span className="text-slate-400 truncate hidden md:inline">
                  태양 {(() => {
                    const s = computeSolarAtmosphere(
                      selectedSite.lat,
                      parseTimeStringToMinutes(flightTimeStr) + telemetry.flightTimeSec / 60
                    );
                    return `${Math.round(s.azimuthDeg)}° ${s.compassKo}`;
                  })()}
                </span>
              </div>
            </div>
          </header>

          {/* Left Cockpit Altimeter & Variometer Instrument (Closable) */}
          <AltimeterVarioWidget
            telemetry={telemetry}
            audioEnabled={audioEnabled}
            onToggleAudio={() => setAudioEnabled((a) => !a)}
            collapsed={!altimeterOpen}
            onToggleCollapse={() => setAltimeterOpen((o) => !o)}
          />

          {/* Top-Right Compact Flight Telemetry Strip (Closable) */}
          <aside
            aria-label="비행 계기판"
            className="fixed top-2.5 right-2.5 sm:top-4 sm:right-4 z-20 pointer-events-none"
          >
            {telemetryOpen ? (
              <div className="pointer-events-auto px-2.5 py-1.5 sm:px-4 sm:py-2.5 rounded-xl bg-slate-950/85 border border-white/10 shadow-lg flex items-center gap-2 sm:gap-5">
                <div>
                  <div className="text-[9px] sm:text-[11px] text-slate-400">속도</div>
                  <div className="font-mono-tabular text-xs sm:text-base font-semibold text-white">
                    {telemetry.airspeedKmh.toFixed(0)}
                    <span className="text-[9px] sm:text-[11px] text-slate-400 ml-0.5 sm:ml-1">km/h</span>
                  </div>
                </div>

                <div className="h-5 sm:h-7 w-px bg-white/10" />

                <div>
                  <div className="text-[9px] sm:text-[11px] text-slate-400">
                    고도<span className="hidden sm:inline"> (AGL)</span>
                  </div>
                  <div className="font-mono-tabular text-xs sm:text-base font-semibold text-white">
                    {Math.round(telemetry.altitudeMsl)}
                    <span className="text-[9px] sm:text-[11px] text-slate-400 ml-0.5 sm:ml-1">
                      m<span className="hidden sm:inline"> ({Math.round(telemetry.altitudeAgl)}m)</span>
                    </span>
                  </div>
                </div>

                <div className="h-5 sm:h-7 w-px bg-white/10" />

                <div>
                  <div className="text-[9px] sm:text-[11px] text-slate-400">
                    승강<span className="hidden sm:inline">률</span>
                  </div>
                  <div className={`font-mono-tabular text-xs sm:text-base font-semibold ${varioColor}`}>
                    {telemetry.varioMs >= 0 ? '+' : ''}
                    {telemetry.varioMs.toFixed(1)}
                    <span className="text-[9px] sm:text-[11px] text-slate-400 ml-0.5 sm:ml-1">m/s</span>
                  </div>
                </div>

                <div className="hidden lg:block h-7 w-px bg-white/10" />

                <div className="hidden lg:block">
                  <div className="text-[11px] text-slate-400">바람</div>
                  <div className="font-mono-tabular text-sm font-semibold text-slate-100">
                    {telemetry.windSpeedMs.toFixed(1)}
                    <span className="text-[11px] text-slate-400 ml-1">
                      m/s {formatCompassDir(telemetry.windDirDeg)}
                    </span>
                  </div>
                </div>

                <div className="hidden md:block h-7 w-px bg-white/10" />

                <div className="hidden md:block">
                  <div className="text-[11px] text-slate-400">방위 · 비행 상태</div>
                  <div className="font-mono-tabular text-sm font-medium text-sky-300">
                    {formatHeadingCompass(telemetry.headingDeg)}
                    <span className="text-slate-400 mx-1.5 font-sans">·</span>
                    <span className={`font-sans text-xs ${flightModeColor}`}>{flightModeLabel}</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setTelemetryOpen(false)}
                  title="계기판 닫기"
                  aria-label="계기판 닫기"
                  className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer ml-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setTelemetryOpen(true)}
                title="비행 계기판 열기"
                className="pointer-events-auto px-2.5 py-1.5 rounded-xl bg-slate-950/90 border border-white/15 shadow-lg text-xs font-medium text-slate-200 hover:text-white flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Activity className="w-3.5 h-3.5 text-sky-400" />
                <span>계기판</span>
                <span className="font-mono-tabular text-[11px] text-slate-300">
                  {telemetry.airspeedKmh.toFixed(0)}km/h
                </span>
              </button>
            )}
          </aside>
        </>
      )}

      {/* Non-intrusive loading or fallback notice */}
      {!tilesReady && engine === 'tiles3d' && (
        <div className="fixed top-14 sm:top-20 left-1/2 -translate-x-1/2 z-20 pointer-events-none px-3 py-1 sm:px-4 sm:py-1.5 rounded-lg bg-slate-950/85 border border-white/15 text-[11px] sm:text-xs text-slate-200 max-w-[90vw] truncate">
          Google Earth 3D 지형 타일을 불러오는 중...
        </div>
      )}

      {engineNotice && (
        <div className="fixed top-14 sm:top-20 left-1/2 -translate-x-1/2 z-20 px-3 py-1 sm:px-4 sm:py-1.5 rounded-lg bg-slate-950/90 border border-white/15 text-[11px] sm:text-xs text-slate-300 flex items-center gap-2 sm:gap-3 max-w-[90vw]">
          <span className="truncate">{engineNotice}</span>
          <button
            type="button"
            onClick={() => setEngineNotice(null)}
            className="text-sky-400 hover:text-sky-300 cursor-pointer shrink-0"
          >
            확인
          </button>
        </div>
      )}

      {/* Landing / Abort Flight Summary Card */}
      {telemetry.landed && (
        <div className="fixed inset-0 z-25 flex items-center justify-center pointer-events-none p-4">
          <div className="pointer-events-auto rounded-xl bg-slate-950/92 border border-white/15 shadow-2xl px-6 py-5 max-w-sm w-full text-center space-y-3">
            <h2 className="font-display text-lg font-bold text-white">
              {flightAborted ? '비행 중단' : '착륙 완료'}
            </h2>
            <p className="text-xs text-slate-300">
              {flightAborted
                ? `${selectedSite.name} 비행을 중단했습니다.`
                : `${selectedSite.name} 비행을 마쳤습니다.`}
              <span className="block text-slate-400 mt-0.5">
                {selectedGlider.brand} {selectedGlider.model} ({selectedGlider.enRating})
              </span>
            </p>
            <div className="grid grid-cols-2 gap-3 pt-1 text-left bg-slate-900/90 rounded-lg p-3 border border-white/10">
              <div>
                <div className="text-[11px] text-slate-400">비행 시간</div>
                <div className="font-mono-tabular text-sm font-semibold text-white">
                  {Math.floor(telemetry.flightTimeSec / 60)}분{' '}
                  {Math.floor(telemetry.flightTimeSec % 60)}초
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">비행 거리</div>
                <div className="font-mono-tabular text-sm font-semibold text-white">
                  {telemetry.distanceKm.toFixed(2)} km
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSetupOpen(true)}
                className="flex-1 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs sm:text-sm font-medium transition-colors cursor-pointer"
              >
                기체·장소 변경
              </button>
              <button
                type="button"
                onClick={handleRelaunch}
                className="flex-1 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
              >
                다시 이륙 (R)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Collapsible Bottom Control Dock */}
      {flightStarted && (
        <ControlDock
          collapsed={dockCollapsed}
          onToggleCollapse={() => setDockCollapsed((c) => !c)}
          activeInputs={activeInputs}
          onInputHold={updateInputState}
          sites={LAUNCH_SITES}
          selectedSite={selectedSite}
          onSelectSite={handleSelectSite}
          onOpenSearch={() => setSearchOpen(true)}
          onOpenSetup={() => setSetupOpen(true)}
          cameraMode={cameraMode}
          onChangeCameraMode={setCameraMode}
          engine={engine}
          onChangeEngine={(next) => {
            setEngineNotice(null);
            setEngine(next);
          }}
          hasMapsApiKey={hasMapsApiKey}
          audioEnabled={audioEnabled}
          onToggleAudio={() => setAudioEnabled((a) => !a)}
          landed={telemetry.landed}
          onAbortFlight={handleAbortFlight}
          onRelaunch={handleRelaunch}
        />
      )}

      {/* Mandatory Google Brand & Tile / Satellite Imagery Data Attributions */}
      {((engine === 'tiles3d' && hasMapsApiKey) ||
        (engine === 'procedural' && attributions)) && (
        <div className="fixed bottom-1 right-2 sm:bottom-1.5 sm:right-3 z-20 pointer-events-none flex items-center gap-1.5 sm:gap-2 px-1.5 sm:px-2 py-0.5 rounded bg-slate-950/75 text-[9px] sm:text-[10px] text-slate-300 max-w-[46vw] sm:max-w-[42vw] truncate">
          {engine === 'tiles3d' && (
            <span className="font-semibold text-white shrink-0">Google</span>
          )}
          {attributions && (
            <span className="truncate text-slate-400">{attributions}</span>
          )}
        </div>
      )}

      {/* Pre-Flight Brand Glider & Launch Site Selector */}
      <PreFlightModal
        open={!flightStarted || setupOpen}
        canClose={flightStarted}
        selectedGlider={selectedGlider}
        onSelectGlider={setSelectedGlider}
        sites={LAUNCH_SITES}
        selectedSite={selectedSite}
        onSelectSite={handleSelectSite}
        flightTimeStr={flightTimeStr}
        onChangeFlightTime={setFlightTimeStr}
        hasMapsApiKey={hasMapsApiKey}
        onOpenSearch={() => setSearchOpen(true)}
        onStartFlight={handleStartFlight}
        onClose={() => setSetupOpen(false)}
      />

      {/* Anywhere-on-Earth Place Search Modal */}
      {hasMapsApiKey && (
        <PlaceSearchModal
          open={searchOpen}
          onClose={() => setSearchOpen(false)}
          onSelectSite={handleSelectSite}
        />
      )}
    </div>
  );

  if (hasMapsApiKey) {
    return (
      <APIProvider
        apiKey={API_KEY}
        version="alpha"
        libraries={['maps3d', 'places', 'elevation']}
      >
        {content}
      </APIProvider>
    );
  }

  return content;
}
