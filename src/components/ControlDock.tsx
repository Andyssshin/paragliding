import React from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Compass,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  CameraMode,
  ControlInputs,
  LaunchSite,
  TerrainEngine,
} from '../types/flight';

interface ControlDockProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  activeInputs: ControlInputs;
  onInputHold: (key: keyof ControlInputs, pressed: boolean) => void;
  sites: LaunchSite[];
  selectedSite: LaunchSite;
  onSelectSite: (site: LaunchSite) => void;
  onOpenSearch: () => void;
  onOpenSetup: () => void;
  cameraMode: CameraMode;
  onChangeCameraMode: (mode: CameraMode) => void;
  engine: TerrainEngine;
  onChangeEngine: (engine: TerrainEngine) => void;
  hasMapsApiKey: boolean;
  audioEnabled: boolean;
  onToggleAudio: () => void;
  landed: boolean;
  onAbortFlight: () => void;
  onRelaunch: () => void;
}

export const ControlDock: React.FC<ControlDockProps> = ({
  collapsed,
  onToggleCollapse,
  activeInputs,
  onInputHold,
  sites,
  selectedSite,
  onSelectSite,
  onOpenSearch,
  onOpenSetup,
  cameraMode,
  onChangeCameraMode,
  engine,
  onChangeEngine,
  hasMapsApiKey,
  audioEnabled,
  onToggleAudio,
  landed,
  onAbortFlight,
  onRelaunch,
}) => {
  const bindHold = (key: keyof ControlInputs) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unsupported
      }
      onInputHold(key, true);
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
      onInputHold(key, false);
    },
    onPointerCancel: () => onInputHold(key, false),
    onLostPointerCapture: () => onInputHold(key, false),
  });

  const keyBtnClass = (active: boolean) =>
    `w-9 h-8 sm:w-10 sm:h-9 rounded-lg border flex items-center justify-center transition-colors cursor-pointer select-none touch-none ${
      active
        ? 'bg-amber-500 border-amber-400 text-slate-950 font-semibold'
        : 'bg-slate-900/95 border-white/15 text-slate-200 hover:bg-slate-800'
    }`;

  return (
    <div
      className="fixed bottom-2 sm:bottom-5 left-1/2 z-30 w-[min(940px,96vw)] pointer-events-none transition-transform duration-200 ease-out"
      style={{
        transform: collapsed ? 'translate(-50%, calc(100% + 20px))' : 'translate(-50%, 0)',
      }}
    >
      {/* Collapse / Expand tab attached to top edge of dock */}
      <div className="flex justify-center mb-1 pointer-events-auto">
        <button
          type="button"
          onClick={onToggleCollapse}
          style={{
            transform: collapsed ? 'translateY(calc(-100% - 26px))' : 'none',
          }}
          className="px-3 sm:px-3.5 py-1 rounded-t-lg bg-slate-950/90 border border-b-0 border-white/15 text-[11px] sm:text-xs font-medium text-slate-300 hover:text-white flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shadow-md"
        >
          {collapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5 text-sky-400" />
              <span>
                조종 패널 열기<span className="hidden sm:inline"> (H)</span>
              </span>
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5 hidden sm:block" />
              <X className="w-3.5 h-3.5 sm:hidden" />
              <span>
                패널 닫기<span className="hidden sm:inline"> (H)</span>
              </span>
            </>
          )}
        </button>
      </div>

      {/* Main Horizontal Control Dock */}
      <div className="pointer-events-auto rounded-xl bg-slate-950/90 border border-white/15 shadow-2xl px-2.5 py-2 sm:px-4 sm:py-3 flex flex-wrap items-center justify-between gap-2 sm:gap-4 max-h-[44dvh] overflow-y-auto sm:max-h-none sm:overflow-visible">
        {/* Zone 1: Arrow Key / Touch D-Pad Flight Controls */}
        <div className="flex items-center gap-2.5 sm:gap-3">
          <div className="grid grid-cols-3 gap-1 w-[114px] sm:w-[132px] touch-none">
            <div />
            <button
              type="button"
              title="가속 · 스피드바 (↑)"
              aria-label="가속"
              className={keyBtnClass(activeInputs.accelerate)}
              {...bindHold('accelerate')}
            >
              <ArrowUp className="w-4 h-4" />
            </button>
            <div />
            <button
              type="button"
              title="좌선회 (←)"
              aria-label="좌선회"
              className={keyBtnClass(activeInputs.left)}
              {...bindHold('left')}
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              title="브레이크 · 감속 (↓)"
              aria-label="브레이크"
              className={keyBtnClass(activeInputs.brake)}
              {...bindHold('brake')}
            >
              <ArrowDown className="w-4 h-4" />
            </button>
            <button
              type="button"
              title="우선회 (→)"
              aria-label="우선회"
              className={keyBtnClass(activeInputs.right)}
              {...bindHold('right')}
            >
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
          <div className="hidden sm:flex flex-col text-xs text-slate-300 leading-relaxed">
            <span className="font-medium text-white">방향키 비행 조종</span>
            <span className="text-slate-400">
              ←/→ 선회·써멀링 · ↑ 가속 · ↓ 브레이크
            </span>
          </div>
        </div>

        {/* Zone 2: Launch Site & Earth Search */}
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <div className="flex items-center gap-1 sm:gap-1.5 bg-slate-900 border border-white/10 rounded-lg px-2 py-1 sm:px-2.5 sm:py-1.5 min-w-0">
            <Compass className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <select
              aria-label="활공장 선택"
              value={selectedSite.id}
              onChange={(e) => {
                const found = sites.find((s) => s.id === e.target.value);
                if (found) onSelectSite(found);
              }}
              className="bg-transparent text-[11px] sm:text-xs font-medium text-slate-100 focus:outline-none cursor-pointer max-w-[115px] sm:max-w-[175px] truncate"
            >
              {sites.map((s) => (
                <option key={s.id} value={s.id} className="bg-slate-900 text-slate-100">
                  {s.name}
                </option>
              ))}
              {!sites.some((s) => s.id === selectedSite.id) && (
                <option value={selectedSite.id} className="bg-slate-900 text-slate-100">
                  {selectedSite.name}
                </option>
              )}
            </select>
          </div>

          {hasMapsApiKey && (
            <button
              type="button"
              onClick={onOpenSearch}
              className="px-2 sm:px-3 py-1 sm:py-1.5 rounded-lg bg-slate-900 border border-white/10 hover:border-sky-400/50 text-[11px] sm:text-xs font-medium text-slate-200 hover:text-white flex items-center gap-1 sm:gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Search className="w-3.5 h-3.5 text-sky-400" />
              <span className="sm:hidden">검색</span>
              <span className="hidden sm:inline">지구 검색</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenSetup}
            title="브랜드별 글라이더 및 활공장 변경"
            className="px-2 sm:px-3 py-1 sm:py-1.5 rounded-lg bg-slate-900 border border-white/10 hover:border-amber-400/50 text-[11px] sm:text-xs font-medium text-slate-200 hover:text-white flex items-center gap-1 sm:gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
            <span className="sm:hidden">기체</span>
            <span className="hidden sm:inline">기체·장소</span>
          </button>
        </div>

        {/* Zone 3: Camera, Engine, Audio, Abort & Relaunch */}
        <div className="w-full sm:w-auto flex items-center justify-between sm:justify-start gap-1.5 sm:gap-2 flex-wrap border-t border-white/10 pt-2 sm:border-t-0 sm:pt-0">
          <div className="flex items-center bg-slate-900 p-0.5 rounded-lg border border-white/10">
            {(
              [
                { id: 'chase', label: '추적' },
                { id: 'pilot', label: '1인칭' },
                { id: 'wingtip', label: '윙팁' },
              ] as const
            ).map((cam) => (
              <button
                key={cam.id}
                type="button"
                onClick={() => onChangeCameraMode(cam.id)}
                className={`px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  cameraMode === cam.id
                    ? 'bg-sky-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {cam.label}
              </button>
            ))}
          </div>

          {hasMapsApiKey && (
            <div className="flex items-center bg-slate-900 p-0.5 rounded-lg border border-white/10">
              {(
                [
                  { id: 'tiles3d', label: '3D Tiles', shortLabel: '3D' },
                  { id: 'maps3d', label: 'Maps 3D', shortLabel: 'Maps' },
                  { id: 'procedural', label: '위성 지형', shortLabel: '위성' },
                ] as const
              ).map((eng) => (
                <button
                  key={eng.id}
                  type="button"
                  onClick={() => onChangeEngine(eng.id)}
                  className={`px-1.5 sm:px-2 py-1 text-[11px] sm:text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    engine === eng.id
                      ? 'bg-white text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <span className="sm:hidden">{eng.shortLabel}</span>
                  <span className="hidden sm:inline">{eng.label}</span>
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center gap-1.5 sm:gap-2 ml-auto sm:ml-0">
            <button
              type="button"
              onClick={onToggleAudio}
              title="바리오미터 및 바람 소리 켜기/끄기 (M)"
              aria-label="오디오 전환"
              className={`p-1.5 sm:p-2 rounded-lg border transition-colors cursor-pointer ${
                audioEnabled
                  ? 'bg-sky-500/20 border-sky-400/50 text-sky-300'
                  : 'bg-slate-900 border-white/10 text-slate-400 hover:text-white'
              }`}
            >
              {audioEnabled ? (
                <Volume2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              )}
            </button>

            {!landed && (
              <button
                type="button"
                onClick={onAbortFlight}
                title="현재 비행 중단하기"
                className="px-2 sm:px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/40 text-rose-200 text-[11px] sm:text-xs font-semibold flex items-center gap-1 sm:gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Square className="w-3 h-3 fill-current" />
                <span className="sm:hidden">중단</span>
                <span className="hidden sm:inline">비행 중단</span>
              </button>
            )}

            <button
              type="button"
              onClick={onRelaunch}
              title="현재 활공장에서 다시 이륙 (R)"
              className="px-2.5 sm:px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] sm:text-xs font-semibold flex items-center gap-1 sm:gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              <span>재이륙</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
