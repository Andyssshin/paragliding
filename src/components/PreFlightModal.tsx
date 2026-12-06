import React, { useMemo, useState } from 'react';
import { Clock, Compass, Navigation, Play, Search, Sun, Wind, X } from 'lucide-react';
import { GLIDER_BRANDS, XC_GLIDERS } from '../data/gliders';
import { EnRating, GliderBrand, GliderSpec, LaunchSite } from '../types/flight';
import { computeSolarAtmosphere, parseTimeStringToMinutes } from '../simulation/solarPosition';

interface PreFlightModalProps {
  open: boolean;
  canClose: boolean;
  selectedGlider: GliderSpec;
  onSelectGlider: (glider: GliderSpec) => void;
  sites: LaunchSite[];
  selectedSite: LaunchSite;
  onSelectSite: (site: LaunchSite) => void;
  flightTimeStr: string;
  onChangeFlightTime: (nextTime: string) => void;
  hasMapsApiKey: boolean;
  onOpenSearch: () => void;
  onStartFlight: () => void;
  onClose: () => void;
}

function formatWindDir(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

export const PreFlightModal: React.FC<PreFlightModalProps> = ({
  open,
  canClose,
  selectedGlider,
  onSelectGlider,
  sites,
  selectedSite,
  onSelectSite,
  flightTimeStr,
  onChangeFlightTime,
  hasMapsApiKey,
  onOpenSearch,
  onStartFlight,
  onClose,
}) => {
  const [activeBrand, setActiveBrand] = useState<GliderBrand | 'ALL'>(
    selectedGlider.brand
  );
  const [enFilter, setEnFilter] = useState<EnRating | 'ALL'>('ALL');

  const solarInfo = useMemo(() => {
    const mins = parseTimeStringToMinutes(flightTimeStr);
    return computeSolarAtmosphere(selectedSite.lat, mins);
  }, [flightTimeStr, selectedSite.lat]);

  const filteredGliders = useMemo(() => {
    return XC_GLIDERS.filter((g) => {
      if (activeBrand !== 'ALL' && g.brand !== activeBrand) return false;
      if (enFilter !== 'ALL' && g.enRating !== enFilter) return false;
      return true;
    });
  }, [activeBrand, enFilter]);

  // Include custom searched site if it isn't in the default list
  const allSites = useMemo(() => {
    if (sites.some((s) => s.id === selectedSite.id)) return sites;
    return [selectedSite, ...sites];
  }, [sites, selectedSite]);

  if (!open) return null;

  const trimSinkMs =
    -(selectedGlider.trimSpeedKmh / 3.6) / selectedGlider.glideRatio;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="preflight-title"
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/88 p-2.5 sm:p-5"
    >
      <div className="w-full max-w-5xl max-h-[92dvh] flex flex-col rounded-xl bg-slate-900 border border-white/15 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 sm:px-6 sm:py-4 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h1
              id="preflight-title"
              className="font-display text-base sm:text-xl font-bold text-white tracking-tight"
            >
              비행 준비 · 기체 및 활공장 선택
            </h1>
            <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5 truncate">
              브랜드별 크로스컨트리 글라이더와 이륙 활공장을 선택한 뒤 비행을 시작하세요.
            </p>
          </div>
          {canClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="설정 창 닫기"
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Main Scrollable Selection Workspace */}
        <div className="flex-1 overflow-y-auto p-3.5 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6">
          {/* Column 1: Brand & XC Glider Catalog (7 cols) */}
          <section className="lg:col-span-7 flex flex-col gap-3 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs sm:text-sm font-semibold text-white">
                01. 브랜드별 크로스컨트리 글라이더
              </h2>

              {/* EN Class Filter Segmented Buttons */}
              <div className="flex items-center bg-slate-950 p-0.5 rounded-lg border border-white/10">
                {(['ALL', 'EN B', 'EN C', 'EN D'] as const).map((rating) => (
                  <button
                    key={rating}
                    type="button"
                    onClick={() => setEnFilter(rating)}
                    className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      enFilter === rating
                        ? 'bg-sky-500 text-slate-950 font-semibold'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {rating === 'ALL' ? '전체 등급' : rating}
                  </button>
                ))}
              </div>
            </div>

            {/* Brand Tabs */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setActiveBrand('ALL')}
                className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  activeBrand === 'ALL'
                    ? 'bg-white text-slate-950 border-white font-semibold'
                    : 'bg-slate-950/70 border-white/10 text-slate-300 hover:text-white hover:border-white/25'
                }`}
              >
                전체 ({XC_GLIDERS.length})
              </button>
              {GLIDER_BRANDS.map((b) => {
                const isSelected = activeBrand === b.brand;
                return (
                  <button
                    key={b.brand}
                    type="button"
                    onClick={() => setActiveBrand(b.brand)}
                    className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      isSelected
                        ? 'bg-white text-slate-950 border-white font-semibold'
                        : 'bg-slate-950/70 border-white/10 text-slate-300 hover:text-white hover:border-white/25'
                    }`}
                  >
                    {b.brand}
                  </button>
                );
              })}
            </div>

            {/* Glider List */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {filteredGliders.length === 0 ? (
                <div className="sm:col-span-2 py-8 text-center text-xs text-slate-400 border border-white/10 rounded-lg bg-slate-950/50">
                  선택한 브랜드에 해당하는 {enFilter} 등급 기체가 없습니다.
                </div>
              ) : (
                filteredGliders.map((g) => {
                  const isActive = selectedGlider.id === g.id;
                  const gliderTrimSink =
                    -(g.trimSpeedKmh / 3.6) / g.glideRatio;
                  const enTextColor =
                    g.enRating === 'EN D'
                      ? 'text-amber-300'
                      : g.enRating === 'EN C'
                        ? 'text-sky-300'
                        : 'text-emerald-300';

                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => onSelectGlider(g)}
                      className={`text-left p-3 rounded-lg border transition-colors cursor-pointer flex flex-col justify-between gap-2 ${
                        isActive
                          ? 'bg-slate-800/95 border-amber-400 ring-1 ring-amber-400/50'
                          : 'bg-slate-950/70 border-white/10 hover:border-white/25 hover:bg-slate-950'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-sm font-semibold text-white truncate">
                            {g.brand} {g.model}
                          </div>
                          {/* Canopy Livery Swatch */}
                          <div
                            aria-hidden="true"
                            className="flex h-2.5 w-10 rounded-xs overflow-hidden border border-white/20 shrink-0"
                          >
                            <span
                              className="flex-1"
                              style={{ backgroundColor: g.colors.primary }}
                            />
                            <span
                              className="flex-1"
                              style={{ backgroundColor: g.colors.secondary }}
                            />
                            <span
                              className="flex-1"
                              style={{ backgroundColor: g.colors.accent }}
                            />
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                          <span className={`font-semibold ${enTextColor}`}>
                            {g.enRating}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{g.category}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-tabular shrink-0">
                            AR {g.aspectRatio.toFixed(1)}
                          </span>
                        </div>
                      </div>

                      <p className="text-[11px] text-slate-300 leading-snug line-clamp-2">
                        {g.description}
                      </p>

                      <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-white/10 text-[11px]">
                        <div>
                          <div className="text-slate-400 text-[10px]">활공비</div>
                          <div className="font-mono-tabular font-semibold text-white">
                            {g.glideRatio.toFixed(1)}:1
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400 text-[10px]">트림/최고</div>
                          <div className="font-mono-tabular font-semibold text-white">
                            {g.trimSpeedKmh}/{g.maxSpeedKmh}
                            <span className="text-[9px] text-slate-400 ml-0.5">km/h</span>
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400 text-[10px]">트림 침하</div>
                          <div className="font-mono-tabular font-semibold text-amber-300">
                            {gliderTrimSink.toFixed(2)} m/s
                          </div>
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </section>

          {/* Column 2: Launch Site Selection (5 cols) */}
          <section className="lg:col-span-5 flex flex-col gap-3 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs sm:text-sm font-semibold text-white">
                02. 이륙 활공장소 선택
              </h2>
              {hasMapsApiKey && (
                <button
                  type="button"
                  onClick={onOpenSearch}
                  className="px-2.5 py-1 rounded-lg bg-slate-950 border border-white/15 hover:border-sky-400/60 text-[11px] font-medium text-sky-300 hover:text-sky-200 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Search className="w-3 h-3" />
                  <span>지구 어디서든 검색</span>
                </button>
              )}
            </div>

            <div className="space-y-2">
              {allSites.map((s) => {
                const isSelected = selectedSite.id === s.id;
                const dropM = s.launchAltitude - s.groundAltitude;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => onSelectSite(s)}
                    className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer space-y-1.5 ${
                      isSelected
                        ? 'bg-slate-800/95 border-sky-400 ring-1 ring-sky-400/50'
                        : 'bg-slate-950/70 border-white/10 hover:border-white/25 hover:bg-slate-950'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs sm:text-sm font-semibold text-white truncate">
                        {s.name}
                      </span>
                      <span className="font-mono-tabular text-[11px] text-sky-300 shrink-0">
                        {s.launchAltitude.toLocaleString()}m MSL
                      </span>
                    </div>

                    <div className="text-[11px] text-slate-400 truncate">
                      {s.region}
                    </div>

                    <div className="flex items-center gap-3 text-[11px] text-slate-300 pt-1">
                      <span className="flex items-center gap-1 font-mono-tabular">
                        <Compass className="w-3 h-3 text-slate-400" />
                        고도차 {dropM.toLocaleString()}m
                      </span>
                      <span className="flex items-center gap-1 font-mono-tabular">
                        <Wind className="w-3 h-3 text-slate-400" />
                        {s.windSpeedMs.toFixed(1)} m/s {formatWindDir(s.windDirDeg)}
                      </span>
                      <span className="flex items-center gap-1 font-mono-tabular">
                        <Navigation className="w-3 h-3 text-slate-400" />
                        {s.headingDeg}°
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* 03. Flight Time & Solar Position */}
            <div className="rounded-lg bg-slate-950/80 border border-white/10 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="preflight-time-input"
                  className="text-xs font-semibold text-white flex items-center gap-1.5"
                >
                  <Clock className="w-3.5 h-3.5 text-amber-400" />
                  <span>03. 비행 시간 설정</span>
                </label>
                <span className="text-[11px] text-amber-300 font-medium flex items-center gap-1">
                  <Sun className="w-3 h-3" />
                  {solarInfo.phaseLabel}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="preflight-time-input"
                  type="time"
                  value={flightTimeStr}
                  onChange={(e) => {
                    if (e.target.value) onChangeFlightTime(e.target.value);
                  }}
                  className="px-2.5 py-1.5 rounded-md bg-slate-900 border border-white/15 text-xs font-mono-tabular text-white [color-scheme:dark] focus:outline-none focus:border-amber-400 cursor-pointer"
                />
                <div className="flex items-center gap-1 flex-wrap">
                  {[
                    { label: '일출', value: '06:20' },
                    { label: '오전', value: '10:00' },
                    { label: '정오', value: '12:30' },
                    { label: '오후', value: '15:30' },
                    { label: '노을', value: '18:05' },
                    { label: '야간', value: '21:00' },
                  ].map((preset) => (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => onChangeFlightTime(preset.value)}
                      className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                        flightTimeStr === preset.value
                          ? 'bg-amber-500 text-slate-950 font-semibold'
                          : 'bg-slate-900 text-slate-300 hover:text-white border border-white/10'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="text-[11px] text-slate-400 flex items-center gap-2 font-mono-tabular">
                <span>
                  태양 고도{' '}
                  <strong className="text-slate-200 font-semibold">
                    {solarInfo.elevationDeg >= 0
                      ? `${Math.round(solarInfo.elevationDeg)}°`
                      : `${Math.round(solarInfo.elevationDeg)}° (지평선 아래)`}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  방위{' '}
                  <strong className="text-slate-200 font-semibold">
                    {Math.round(solarInfo.azimuthDeg)}° ({solarInfo.compassKo})
                  </strong>
                </span>
              </div>
            </div>

            {/* Aerodynamics Note */}
            <div className="mt-auto rounded-lg bg-slate-950/80 border border-white/10 p-3 text-[11px] text-slate-300 leading-relaxed space-y-1">
              <div className="font-semibold text-white">비행 물리 안내</div>
              <p className="text-slate-400">
                무조작 활공 시 선택한 글라이더의 트림 속도({selectedGlider.trimSpeedKmh} km/h)와
                활공비({selectedGlider.glideRatio.toFixed(1)}:1)에 따라 약{' '}
                <span className="font-mono-tabular text-amber-300">
                  {trimSinkMs.toFixed(2)} m/s
                </span>
                로 하강합니다. 가속(↑) 시 속도가 빨라지며 더 빠르게 하강하고, 산 능선 상승풍이나
                써멀 기둥으로 선회(←/→)하면 상승합니다.
              </p>
            </div>
          </section>
        </div>

        {/* Sticky Footer Summary & Launch CTA */}
        <div className="px-4 py-3 sm:px-6 sm:py-4 border-t border-white/10 bg-slate-950/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="min-w-0 text-xs space-y-0.5">
            <div className="text-slate-400 truncate">
              선택 기체:{' '}
              <span className="text-white font-semibold">
                {selectedGlider.brand} {selectedGlider.model}
              </span>
              <span className="text-slate-500 mx-1.5">·</span>
              <span className="text-sky-300 font-medium">{selectedGlider.enRating}</span>
              <span className="text-slate-500 mx-1.5">·</span>
              <span className="font-mono-tabular text-slate-200">
                활공비 {selectedGlider.glideRatio.toFixed(1)}:1 · {selectedGlider.trimSpeedKmh}~{selectedGlider.maxSpeedKmh} km/h
              </span>
            </div>
            <div className="text-slate-400 truncate">
              이륙 활공장:{' '}
              <span className="text-white font-medium">{selectedSite.name}</span>
              <span className="text-slate-500 mx-1.5">·</span>
              <span className="font-mono-tabular text-amber-300">
                이륙 시각 {flightTimeStr}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 justify-end">
            {canClose && (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
              >
                취소
              </button>
            )}
            <button
              type="button"
              onClick={onStartFlight}
              className="px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs sm:text-sm font-bold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shadow-lg"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>비행 시작</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
