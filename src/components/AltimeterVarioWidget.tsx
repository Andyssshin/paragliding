import React from 'react';
import { Gauge, Volume2, VolumeX, X } from 'lucide-react';
import { FlightTelemetry } from '../types/flight';

interface AltimeterVarioWidgetProps {
  telemetry: FlightTelemetry;
  audioEnabled: boolean;
  onToggleAudio: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
}

export const AltimeterVarioWidget: React.FC<AltimeterVarioWidgetProps> = ({
  telemetry,
  audioEnabled,
  onToggleAudio,
  collapsed,
  onToggleCollapse,
}) => {
  const {
    varioMs,
    altitudeMsl,
    altitudeAgl,
    ridgeLiftMs,
    thermalLiftMs,
    thermalling,
    landed,
  } = telemetry;

  const isClimbing = !landed && varioMs > 0.15;
  const isStrongSink = !landed && varioMs < -2.3;

  // Map varioMs (-4..+5) onto bi-directional vertical bar around 50% midpoint
  const maxClimb = 5.0;
  const maxSink = 4.0;
  const climbPct =
    varioMs >= 0
      ? Math.min(50, (varioMs / maxClimb) * 50)
      : 0;
  const sinkPct =
    varioMs < 0
      ? Math.min(50, (-varioMs / maxSink) * 50)
      : 0;

  // Audio beep intensity bars (1..5) based on climb rate
  const activeSoundBars = isClimbing && audioEnabled
    ? Math.min(5, Math.max(1, Math.ceil((varioMs / 4.0) * 5)))
    : 0;

  let liftLabel = '일반 활공';
  let liftClass = 'text-slate-400';
  if (landed) {
    liftLabel = '착륙 상태';
    liftClass = 'text-slate-400';
  } else if (ridgeLiftMs > 0.3 && thermalLiftMs > 0.3) {
    liftLabel = `릿지+써멀 (+${(ridgeLiftMs + thermalLiftMs).toFixed(1)})`;
    liftClass = 'text-emerald-400';
  } else if (thermalling) {
    liftLabel = `써멀링 (+${thermalLiftMs.toFixed(1)})`;
    liftClass = 'text-emerald-400';
  } else if (thermalLiftMs > 0.25) {
    liftLabel = `써멀 감지 (+${thermalLiftMs.toFixed(1)})`;
    liftClass = 'text-amber-300';
  } else if (ridgeLiftMs > 0.25) {
    liftLabel = `릿지 바람 (+${ridgeLiftMs.toFixed(1)})`;
    liftClass = 'text-sky-300';
  }

  const varioTextColor = isClimbing
    ? 'text-emerald-400'
    : isStrongSink
      ? 'text-amber-400'
      : 'text-white';

  if (collapsed) {
    return (
      <div className="fixed left-2.5 top-[58px] sm:left-4 sm:top-24 z-20 pointer-events-auto flex items-center gap-1.5">
        <button
          type="button"
          onClick={onToggleCollapse}
          title="고도계 패널 열기"
          className="px-2.5 py-1.5 rounded-xl bg-slate-950/90 border border-white/15 shadow-lg text-xs font-medium text-slate-200 hover:text-white flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <Gauge className="w-3.5 h-3.5 text-sky-400" />
          <span>고도계</span>
          <span className={`font-mono-tabular text-[11px] font-semibold ${varioTextColor}`}>
            {varioMs >= 0 ? '+' : ''}
            {varioMs.toFixed(1)}
          </span>
        </button>
      </div>
    );
  }

  return (
    <section
      aria-label="고도계 및 바리오미터"
      className="fixed left-2.5 top-[58px] sm:left-4 sm:top-24 z-20 w-[152px] sm:w-[214px] pointer-events-auto rounded-xl bg-slate-950/90 border border-white/15 shadow-lg p-2 sm:p-3 space-y-1.5 sm:space-y-2.5"
    >
      {/* Header + Audio Button + Close Button */}
      <div className="flex items-center justify-between gap-1">
        <span className="text-[10px] sm:text-[11px] font-semibold tracking-wider text-slate-300 truncate">
          고도계<span className="hidden sm:inline"> · VARIO</span>
        </span>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onToggleAudio}
            title="고도계 상승음 켜기/끄기 (M)"
            aria-label={audioEnabled ? '고도계 소리 끄기' : '고도계 소리 켜기'}
            className={`px-1.5 sm:px-2 py-0.5 rounded-md border text-[10px] sm:text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer ${
              audioEnabled
                ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300 hover:bg-emerald-500/25'
                : 'bg-slate-900 border-white/15 text-slate-400 hover:text-white'
            }`}
          >
            {audioEnabled ? (
              <>
                <Volume2 className="w-3 h-3" />
                <span className="hidden sm:inline">소리 ON</span>
              </>
            ) : (
              <>
                <VolumeX className="w-3 h-3" />
                <span className="hidden sm:inline">음소거</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onToggleCollapse}
            title="고도계 닫기"
            aria-label="고도계 닫기"
            className="p-0.5 sm:p-1 rounded-md text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Variometer Climb / Sink Bar + Numeric Rate */}
      <div className="flex items-stretch gap-2 sm:gap-3 bg-slate-900/90 border border-white/10 rounded-lg p-1.5 sm:p-2.5">
        {/* Vertical Bar Scale (-4 to +5 m/s) */}
        <div className="relative w-2.5 sm:w-3 h-12 sm:h-20 rounded-sm bg-slate-950 border border-white/10 overflow-hidden shrink-0">
          {/* Zero midpoint reference */}
          <div className="absolute left-0 right-0 top-1/2 h-px bg-slate-500/70 z-10" />
          {/* Climb fill (upward from 50%) */}
          {climbPct > 0 && (
            <div
              className="absolute left-0 right-0 bg-emerald-400 transition-all duration-100"
              style={{
                bottom: '50%',
                height: `${climbPct}%`,
              }}
            />
          )}
          {/* Sink fill (downward from 50%) */}
          {sinkPct > 0 && (
            <div
              className="absolute left-0 right-0 bg-amber-400 transition-all duration-100"
              style={{
                top: '50%',
                height: `${sinkPct}%`,
              }}
            />
          )}
        </div>

        {/* Vario Readout + Sound Intensity Bars */}
        <div className="flex-1 flex flex-col justify-between min-w-0">
          <div>
            <div className="text-[9px] sm:text-[10px] text-slate-400">승강률</div>
            <div className={`font-mono-tabular text-base sm:text-xl font-bold leading-tight ${varioTextColor}`}>
              {varioMs >= 0 ? '+' : ''}
              {varioMs.toFixed(1)}
              <span className="text-[10px] sm:text-[11px] font-normal text-slate-400 ml-0.5 sm:ml-1">m/s</span>
            </div>
          </div>

          {/* Vario Audio Pitch / Cadence Meter */}
          <div className="flex items-end justify-between gap-1 sm:gap-2 pt-0.5 sm:pt-1">
            <span className="text-[9px] sm:text-[10px] text-slate-400 truncate">
              {isClimbing
                ? audioEnabled
                  ? '상승 비프'
                  : '음소거됨'
                : isStrongSink
                  ? '하강 주의'
                  : '대기'}
            </span>
            <div className="flex items-end gap-0.5 h-3 sm:h-3.5 shrink-0" aria-hidden="true">
              {[1, 2, 3, 4, 5].map((lvl) => (
                <span
                  key={lvl}
                  className={`w-0.5 sm:w-1 rounded-xs transition-colors ${
                    lvl <= activeSoundBars
                      ? 'bg-emerald-400'
                      : isStrongSink && audioEnabled && lvl === 1
                        ? 'bg-amber-400'
                        : 'bg-slate-700'
                  }`}
                  style={{ height: `${3 + lvl * 2}px` }}
                />
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Altitude Readouts (MSL / AGL) */}
      <div className="grid grid-cols-2 gap-1.5 sm:gap-2 text-left">
        <div className="bg-slate-900/75 border border-white/10 rounded-lg px-1.5 py-1 sm:px-2.5 sm:py-1.5">
          <div className="text-[9px] sm:text-[10px] text-slate-400">해발</div>
          <div className="font-mono-tabular text-xs sm:text-sm font-semibold text-white">
            {Math.round(altitudeMsl).toLocaleString()}
            <span className="text-[9px] sm:text-[10px] text-slate-400 ml-0.5">m</span>
          </div>
        </div>
        <div className="bg-slate-900/75 border border-white/10 rounded-lg px-1.5 py-1 sm:px-2.5 sm:py-1.5">
          <div className="text-[9px] sm:text-[10px] text-slate-400">지표</div>
          <div className="font-mono-tabular text-xs sm:text-sm font-semibold text-white">
            {Math.round(altitudeAgl).toLocaleString()}
            <span className="text-[9px] sm:text-[10px] text-slate-400 ml-0.5">m</span>
          </div>
        </div>
      </div>

      {/* Active Lift Source */}
      <div className="flex items-center justify-between gap-1 text-[10px] sm:text-[11px] pt-0.5 border-t border-white/10">
        <span className="text-slate-400 hidden sm:inline">상승 기류</span>
        <span className={`font-mono-tabular font-medium truncate ${liftClass}`}>
          {liftLabel}
        </span>
      </div>
    </section>
  );
};
