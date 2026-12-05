/// <reference types="google.maps" />
import React, { useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { MapPin, Search, X } from 'lucide-react';
import { LaunchSite } from '../types/flight';

interface PlaceSuggestionItem {
  placeId: string;
  mainText: string;
  secondaryText: string;
  prediction: google.maps.places.PlacePrediction;
}

interface PlaceSearchModalProps {
  open: boolean;
  onClose: () => void;
  onSelectSite: (site: LaunchSite) => void;
}

export const PlaceSearchModal: React.FC<PlaceSearchModalProps> = ({
  open,
  onClose,
  onSelectSite,
}) => {
  const placesLib = useMapsLibrary('places');
  const elevationLib = useMapsLibrary('elevation');
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<PlaceSuggestionItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(
    null
  );
  const lastQueryRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open || !placesLib) return;
    if (!sessionTokenRef.current) {
      sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
    }
  }, [open, placesLib]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      setErrorMsg(null);
      return;
    }
    if (!placesLib || lastQueryRef.current === trimmed) {
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        setLoading(true);
        setErrorMsg(null);
        lastQueryRef.current = trimmed;

        const request: google.maps.places.AutocompleteRequest = {
          input: trimmed,
          sessionToken: sessionTokenRef.current ?? undefined,
        };

        const { suggestions: raw } =
          await placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions(
            request
          );

        if (cancelled) return;
        const mapped: PlaceSuggestionItem[] = [];
        for (const item of raw) {
          const pred = item.placePrediction;
          if (!pred) continue;
          mapped.push({
            placeId: pred.placeId,
            mainText: pred.mainText?.text ?? pred.text.text,
            secondaryText: pred.secondaryText?.text ?? '',
            prediction: pred,
          });
        }
        setSuggestions(mapped);
      } catch (err: unknown) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('OVER_QUERY_LIMIT') ||
          msg.includes('429')
        ) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          setErrorMsg('Google Maps 할당량 한도에 도달했습니다.');
        } else {
          setErrorMsg('장소 검색에 실패했습니다. 잠시 후 다시 시도해 주세요.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 320);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query, placesLib]);

  const handleSelectSuggestion = async (item: PlaceSuggestionItem) => {
    if (!placesLib) return;
    try {
      setLoading(true);
      setErrorMsg(null);
      const place = item.prediction.toPlace();
      await place.fetchFields({
        fields: ['displayName', 'formattedAddress', 'location'],
      });
      // Reset session token after Place Details completes
      sessionTokenRef.current = new placesLib.AutocompleteSessionToken();

      const loc = place.location;
      if (!loc) {
        setErrorMsg('선택한 장소의 좌표를 찾을 수 없습니다.');
        setLoading(false);
        return;
      }

      const lat = loc.lat();
      const lon = loc.lng();
      let groundAlt = 50;

      // Fetch real terrain elevation via ElevationService if available
      if (elevationLib?.ElevationService) {
        try {
          const elevator = new elevationLib.ElevationService();
          const elevRes = await elevator.getElevationForLocations({
            locations: [{ lat, lng: lon }],
          });
          if (elevRes.results?.[0]) {
            groundAlt = Math.max(0, Math.round(elevRes.results[0].elevation));
          }
        } catch {
          // Non-fatal fallback if elevation query is unavailable
        }
      }

      const launchAlt = groundAlt + 650; // Launch 650m AGL above the chosen location
      onSelectSite({
        id: `custom-${item.placeId}`,
        name: place.displayName || item.mainText,
        region: place.formattedAddress || item.secondaryText || '사용자 지정 이륙지',
        lat,
        lon,
        launchAltitude: launchAlt,
        groundAltitude: groundAlt,
        headingDeg: 180,
        windSpeedMs: 3.2,
        windDirDeg: 185,
      });
      setQuery('');
      setSuggestions([]);
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('OVER_QUERY_LIMIT') ||
        msg.includes('429')
      ) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        setErrorMsg('Google Maps 할당량 한도에 도달했습니다.');
      } else {
        setErrorMsg('장소 정보를 불러오지 못했습니다.');
      }
    } finally {
      setLoading(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[86dvh] flex flex-col rounded-xl bg-slate-900 border border-white/15 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 sm:px-5 sm:py-4 border-b border-white/10 shrink-0">
          <div className="min-w-0 pr-2">
            <h2 className="font-display text-sm sm:text-base font-semibold text-white">
              지구 어디서든 이륙하기
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5">
              산맥, 도시, 해안을 검색하면 해당 상공 650m에서 비행을 시작합니다.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="p-1.5 sm:p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3.5 sm:p-5 space-y-3 overflow-y-auto">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="예: 그랜드 캐니언, 한라산, 후지산, 리우데자네이루..."
              className="w-full pl-10 pr-4 py-2.5 rounded-lg bg-slate-950 border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
          </div>

          {errorMsg && (
            <div className="text-xs text-amber-300 bg-amber-950/50 border border-amber-500/30 rounded-lg px-3 py-2">
              {errorMsg}
            </div>
          )}

          {loading && (
            <div className="text-xs text-slate-400 px-1 py-2">
              위치 데이터를 조회하는 중...
            </div>
          )}

          {!loading && suggestions.length > 0 && (
            <ul className="divide-y divide-white/10 max-h-64 overflow-y-auto rounded-lg border border-white/10 bg-slate-950/60">
              {suggestions.map((item) => (
                <li key={item.placeId}>
                  <button
                    type="button"
                    onClick={() => handleSelectSuggestion(item)}
                    className="w-full text-left px-3.5 py-2.5 hover:bg-sky-500/15 transition-colors flex items-start gap-2.5 cursor-pointer"
                  >
                    <MapPin className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-white truncate">
                        {item.mainText}
                      </div>
                      {item.secondaryText && (
                        <div className="text-xs text-slate-400 truncate">
                          {item.secondaryText}
                        </div>
                      )}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {!loading && query.trim().length >= 2 && suggestions.length === 0 && !errorMsg && (
            <p className="text-xs text-slate-400 px-1 py-2">
              검색 결과가 없습니다. 다른 지명을 입력해 보세요.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
