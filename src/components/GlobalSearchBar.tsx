import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, MapPin, Maximize2, Search, X } from 'lucide-react';
import { orbitalAudio } from '../lib/audio';
import {
  autocompleteGlobalPlaces,
  getSuggestedLandmarks,
  type SearchPlaceResult,
} from '../lib/globalEoApis';
import { createActiveTarget, type ActiveTarget, type ThemeMode } from '../types/workspace';

export interface GlobalSearchBarProps {
  activeLocation: ActiveTarget;
  onSelectLocation: (loc: ActiveTarget) => void;
  domainExtentKm: number;
  onChangeExtentKm: (km: number) => void;
  theme: ThemeMode;
}

const EXTENT_PRESETS = [0.5, 1, 2, 5, 16, 20, 50, 100];

export const GlobalSearchBar: React.FC<GlobalSearchBarProps> = ({
  activeLocation,
  onSelectLocation,
  domainExtentKm,
  onChangeExtentKm,
  theme,
}) => {
  const isDay = theme === 'day';
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const extentAnchorRef = useRef<HTMLDivElement | null>(null);

  const [query, setQuery] = useState<string>('');
  const [openDropdown, setOpenDropdown] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [results, setResults] = useState<SearchPlaceResult[]>(() =>
    getSuggestedLandmarks()
  );
  const [dropdownRect, setDropdownRect] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);

  const [extentOpen, setExtentOpen] = useState<boolean>(false);
  const [extentRect, setExtentRect] = useState<{
    top: number;
    left: number;
  } | null>(null);

  // Live 300ms debounced Google-Maps-style autocomplete
  useEffect(() => {
    if (!openDropdown) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults(getSuggestedLandmarks());
      setLoading(false);
      return;
    }

    setLoading(true);
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const list = await autocompleteGlobalPlaces(trimmed);
      if (!cancelled) {
        setResults(list);
        setLoading(false);
      }
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, openDropdown]);

  // Measure fixed dropdown coordinates cleanly
  const updateDropdownPosition = () => {
    if (anchorRef.current) {
      const r = anchorRef.current.getBoundingClientRect();
      setDropdownRect({
        top: r.bottom + 6,
        left: Math.max(8, r.left),
        width: Math.max(360, r.width + 60),
      });
    }
  };

  useLayoutEffect(() => {
    if (openDropdown) updateDropdownPosition();
  }, [openDropdown, query]);

  useEffect(() => {
    if (!openDropdown && !extentOpen) return;
    const onWin = () => {
      if (openDropdown) updateDropdownPosition();
      if (extentOpen && extentAnchorRef.current) {
        const r = extentAnchorRef.current.getBoundingClientRect();
        setExtentRect({ top: r.bottom + 6, left: Math.max(8, r.right - 290) });
      }
    };
    window.addEventListener('resize', onWin);
    return () => window.removeEventListener('resize', onWin);
  }, [openDropdown, extentOpen]);

  // Close popovers on outside click
  useEffect(() => {
    const onDocDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        openDropdown &&
        anchorRef.current &&
        !anchorRef.current.contains(target) &&
        !(target as HTMLElement).closest?.('[data-geonile-search-portal="true"]')
      ) {
        setOpenDropdown(false);
      }
      if (
        extentOpen &&
        extentAnchorRef.current &&
        !extentAnchorRef.current.contains(target) &&
        !(target as HTMLElement).closest?.('[data-geonile-extent-portal="true"]')
      ) {
        setExtentOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [openDropdown, extentOpen]);

  const handlePick = (item: SearchPlaceResult) => {
    orbitalAudio.playStageTransition();
    setQuery(item.name);
    setOpenDropdown(false);
    const nextExtent = item.defaultExtentKm ?? domainExtentKm;
    if (item.defaultExtentKm && item.defaultExtentKm !== domainExtentKm) {
      onChangeExtentKm(item.defaultExtentKm);
    }
    onSelectLocation(
      createActiveTarget({
        name: item.name,
        arabicName: item.name,
        lat: item.lat,
        lon: item.lon,
        zoom: item.zoom ?? (nextExtent <= 2 ? 17 : 14),
        pitch: 52,
        bearing: 0,
        extentKm: nextExtent,
        updatedFromStage: 'SEARCH',
      })
    );
  };

  return (
    <div
      className={`z-30 flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-1.5 backdrop-blur-md transition-colors ${
        isDay
          ? 'border-slate-200 bg-slate-100/85 text-slate-800'
          : 'border-slate-800/80 bg-slate-900/75 text-slate-100'
      }`}
    >
      {/* Left: Global Google-Maps-Style Autocomplete Search */}
      <div className="flex flex-wrap items-center gap-2">
        <div
          ref={anchorRef}
          className={`flex items-center gap-2 rounded-lg border px-2.5 py-1 transition ${
            openDropdown
              ? 'border-blue-500 ring-2 ring-blue-500/20'
              : isDay
                ? 'border-slate-300 bg-white'
                : 'border-slate-700 bg-slate-950/90'
          }`}
        >
          <Search className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-sky-400" />
          <input
            type="text"
            value={query}
            onFocus={() => {
              updateDropdownPosition();
              setOpenDropdown(true);
            }}
            onChange={(e) => {
              setQuery(e.target.value);
              if (!openDropdown) {
                updateDropdownPosition();
                setOpenDropdown(true);
              }
            }}
            placeholder="Search any city, governorate, or campus (e.g. العبور, بنها, Aswan, Sinai, Wuhan)..."
            className="w-64 bg-transparent text-[11px] font-medium outline-none sm:w-88"
          />
          {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />}
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setResults(getSuggestedLandmarks());
              }}
              className="rounded p-0.5 opacity-60 hover:opacity-100"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        {/* Active Target Location Pill */}
        <div
          className={`font-mono-tabular flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[10.5px] ${
            isDay
              ? 'border-emerald-300 bg-emerald-50/90 text-emerald-900'
              : 'border-emerald-500/35 bg-emerald-950/40 text-emerald-200'
          }`}
        >
          <MapPin className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span className="max-w-[230px] truncate font-bold">
            {activeLocation.arabicName || activeLocation.name}
          </span>
          <span className="opacity-65">
            ({activeLocation.lat.toFixed(4)}°, {activeLocation.lon.toFixed(4)}°)
          </span>
        </div>
      </div>

      {/* Right: Configurable Spatial Extent / Swath Selector (5, 16, 20, 50, 100 km + Custom 2-200km) */}
      <div className="flex flex-wrap items-center gap-1.5" ref={extentAnchorRef}>
        <span className="font-mono-tabular hidden text-[10px] font-bold tracking-wider opacity-70 md:inline">
          AOI / SWATH EXTENT:
        </span>

        <div
          className={`font-mono-tabular flex items-center gap-0.5 rounded-md border p-0.5 ${
            isDay ? 'border-slate-300 bg-white' : 'border-slate-700 bg-slate-950/90'
          }`}
        >
          {EXTENT_PRESETS.map((km) => {
            const active = domainExtentKm === km;
            return (
              <button
                key={km}
                onClick={() => {
                  orbitalAudio.playClick(1046.5);
                  onChangeExtentKm(km);
                }}
                className={`rounded px-2 py-0.5 text-[10.5px] font-bold transition ${
                  active
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'opacity-75 hover:opacity-100'
                }`}
              >
                {km} km
              </button>
            );
          })}
          <button
            onClick={() => {
              if (extentAnchorRef.current) {
                const r = extentAnchorRef.current.getBoundingClientRect();
                setExtentRect({ top: r.bottom + 6, left: Math.max(8, r.right - 290) });
              }
              setExtentOpen((v) => !v);
            }}
            className={`flex items-center gap-1 rounded px-2 py-0.5 text-[10.5px] font-bold transition ${
              !EXTENT_PRESETS.includes(domainExtentKm)
                ? 'bg-emerald-600 text-white'
                : 'opacity-75 hover:opacity-100'
            }`}
          >
            <Maximize2 className="h-3 w-3" />
            {!EXTENT_PRESETS.includes(domainExtentKm) ? `${domainExtentKm} km` : 'Custom'}
          </button>
        </div>
      </div>

      {/* PORTALED GOOGLE-MAPS-STYLE AUTOCOMPLETE DROPDOWN (z-index: 99999 — NEVER CLIPPED) */}
      {openDropdown &&
        dropdownRect &&
        createPortal(
          <div
            data-geonile-search-portal="true"
            style={{
              position: 'fixed',
              top: dropdownRect.top,
              left: dropdownRect.left,
              width: dropdownRect.width,
              maxWidth: 'calc(100vw - 16px)',
              zIndex: 99999,
            }}
            className={`max-h-[420px] overflow-y-auto rounded-xl border p-1.5 shadow-2xl backdrop-blur-xl ${
              isDay
                ? 'border-slate-300 bg-white/98 text-slate-900'
                : 'border-slate-700 bg-slate-950/98 text-slate-100'
            }`}
          >
            <div className="font-mono-tabular flex items-center justify-between px-2.5 py-1 text-[10px] font-bold opacity-60">
              <span>
                {query.trim()
                  ? `LIVE SEARCH RESULTS (${results.length})`
                  : 'EGYPTIAN & PARTNER LANDMARKS'}
              </span>
              <span>SELECT TO SYNC ALL 5 STAGES</span>
            </div>

            {results.length === 0 && !loading && (
              <div className="px-3 py-4 text-center text-xs opacity-65">
                No locations matched "{query}". Try a governorate, city, or landmark.
              </div>
            )}

            {results.map((item, idx) => (
              <button
                key={`${item.lat}-${item.lon}-${idx}`}
                type="button"
                onClick={() => handlePick(item)}
                className={`flex w-full items-start justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition ${
                  isDay ? 'hover:bg-blue-50' : 'hover:bg-sky-950/60'
                }`}
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-sky-400" />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-bold">{item.name}</div>
                    <div className="truncate text-[10.5px] opacity-75">{item.subtitle}</div>
                  </div>
                </div>

                <div className="shrink-0 text-right">
                  <span
                    className={`font-mono-tabular inline-block rounded px-1.5 py-0.5 text-[9px] font-bold ${
                      isDay
                        ? 'bg-slate-100 text-slate-700'
                        : 'bg-slate-800 text-sky-300'
                    }`}
                  >
                    {item.category}
                  </span>
                  <div className="font-mono-tabular mt-0.5 text-[9.5px] opacity-65">
                    {item.lat.toFixed(4)}°, {item.lon.toFixed(4)}°
                  </div>
                </div>
              </button>
            ))}
          </div>,
          document.body
        )}

      {/* PORTALED CUSTOM EXTENT SLIDER POPOVER */}
      {extentOpen &&
        extentRect &&
        createPortal(
          <div
            data-geonile-extent-portal="true"
            style={{
              position: 'fixed',
              top: extentRect.top,
              left: extentRect.left,
              width: 290,
              zIndex: 99999,
            }}
            className={`rounded-xl border p-3.5 shadow-2xl backdrop-blur-xl ${
              isDay
                ? 'border-slate-300 bg-white text-slate-900'
                : 'border-slate-700 bg-slate-950 text-slate-100'
            }`}
          >
            <div className="font-mono-tabular flex items-center justify-between text-xs font-bold">
              <span>CUSTOM AOI EXTENT</span>
              <span className="text-blue-600 dark:text-sky-300">
                {domainExtentKm} × {domainExtentKm} km
              </span>
            </div>
            <input
              type="range"
              min={0.5}
              max={200}
              step={0.5}
              value={domainExtentKm}
              onChange={(e) => onChangeExtentKm(Number(e.target.value))}
              className="mt-2.5 h-1.5 w-full cursor-pointer accent-blue-600"
            />
            <div className="font-mono-tabular mt-1 flex justify-between text-[10px] opacity-65">
              <span>0.5 km (UAV)</span>
              <span>Area: {(domainExtentKm * domainExtentKm).toLocaleString()} km²</span>
              <span>200 km</span>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
