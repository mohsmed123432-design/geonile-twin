import React from 'react';
import {
  ChevronDown,
  ChevronUp,
  CircleDot,
  Compass,
  Download,
  FileSpreadsheet,
  MousePointerClick,
  Pentagon,
  Ruler,
  Trash2,
  Undo2,
  Check,
} from 'lucide-react';
import {
  buildMeasurementsCsv,
  buildMeasurementsGeoJson,
  computeGeodesicMeasurementFeature,
  computeSegmentDetails,
  type MeasuredGisFeature,
  triggerFileDownload,
} from '../lib/egyptianCadastral';
import type { ThemeMode } from '../types/workspace';

export type GisToolMode = 'INSPECT' | 'AREA' | 'DISTANCE' | 'BUFFER';

export interface Stage5GisMeasurementSuiteProps {
  mode: GisToolMode;
  onChangeMode: (m: GisToolMode) => void;
  draftCoords: Array<[number, number]>;
  savedFeatures: MeasuredGisFeature[];
  bufferRadiusM: number;
  onChangeBufferRadiusM: (m: number) => void;
  onUndoVertex: () => void;
  onFinishDraft: () => void;
  onClearAll: () => void;
  onApplyBufferToLatest: () => void;
  onDeleteFeature: (id: string) => void;
  panelOpen: boolean;
  onTogglePanelOpen: () => void;
  theme: ThemeMode;
}

const BUFFER_PRESETS_M = [
  { label: '100 m', val: 100 },
  { label: '250 m', val: 250 },
  { label: '500 m', val: 500 },
  { label: '1 km', val: 1000 },
  { label: '5 km', val: 5000 },
];

export const Stage5GisMeasurementToolbar: React.FC<{
  mode: GisToolMode;
  onChangeMode: (m: GisToolMode) => void;
  panelOpen: boolean;
  onTogglePanelOpen: () => void;
  featureCount: number;
  theme: ThemeMode;
}> = ({ mode, onChangeMode, panelOpen, onTogglePanelOpen, featureCount, theme }) => {
  const isDay = theme === 'day';

  const tools: Array<{
    id: GisToolMode;
    label: string;
    ar: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'INSPECT',
      label: 'Inspect',
      ar: 'وضع الاستعلام',
      icon: <MousePointerClick className="h-3.5 w-3.5" />,
    },
    {
      id: 'AREA',
      label: 'Area (فدان)',
      ar: 'قياس المساحة',
      icon: <Pentagon className="h-3.5 w-3.5" />,
    },
    {
      id: 'DISTANCE',
      label: 'Distance',
      ar: 'المسافات والانحراف',
      icon: <Ruler className="h-3.5 w-3.5" />,
    },
    {
      id: 'BUFFER',
      label: 'Buffer',
      ar: 'النطاق المكاني',
      icon: <CircleDot className="h-3.5 w-3.5" />,
    },
  ];

  return (
    <div className="flex flex-wrap items-center gap-1">
      <div className="studio-subcard flex items-center rounded-md p-0.5 text-[10.5px]">
        {tools.map((t) => {
          const active = mode === t.id;
          return (
            <button
              key={t.id}
              type="button"
              title={`${t.label} — ${t.ar}`}
              onClick={() => onChangeMode(t.id)}
              className={`font-mono-tabular flex items-center gap-1 rounded px-2 py-1 font-bold transition ${
                active
                  ? t.id === 'AREA'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : t.id === 'DISTANCE'
                      ? 'bg-sky-600 text-white shadow-sm'
                      : t.id === 'BUFFER'
                        ? 'bg-amber-600 text-white shadow-sm'
                        : 'bg-blue-600 text-white shadow-sm'
                  : isDay
                    ? 'text-slate-700 hover:bg-slate-200/70'
                    : 'text-slate-300 hover:bg-slate-800/70'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={onTogglePanelOpen}
        className={`font-mono-tabular flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-bold transition ${
          panelOpen
            ? isDay
              ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
              : 'border-emerald-400/60 bg-emerald-950/50 text-emerald-200'
            : 'studio-subcard opacity-85 hover:opacity-100'
        }`}
      >
        <span>GIS SUITE {featureCount > 0 ? `(${featureCount})` : ''}</span>
        {panelOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
      </button>
    </div>
  );
};

export const Stage5GisMeasurementSuite: React.FC<Stage5GisMeasurementSuiteProps> = ({
  mode,
  onChangeMode,
  draftCoords,
  savedFeatures,
  bufferRadiusM,
  onChangeBufferRadiusM,
  onUndoVertex,
  onFinishDraft,
  onClearAll,
  onApplyBufferToLatest,
  onDeleteFeature,
  panelOpen,
  onTogglePanelOpen,
  theme,
}) => {
  if (!panelOpen) return null;
  const isDay = theme === 'day';

  // Live preview calculation of active polygon or distance line
  const liveFeature =
    mode === 'AREA' && draftCoords.length >= 3
      ? computeGeodesicMeasurementFeature('LIVE-DRAFT', 'PARCEL_AREA', draftCoords)
      : mode === 'DISTANCE' && draftCoords.length >= 2
        ? computeGeodesicMeasurementFeature('LIVE-DRAFT', 'DISTANCE_AZIMUTH', draftCoords)
        : null;

  const latestSaved = savedFeatures.length > 0 ? savedFeatures[savedFeatures.length - 1] : null;
  const activeDisplay = liveFeature ?? latestSaved;
  const segments =
    mode === 'DISTANCE' && draftCoords.length >= 2
      ? computeSegmentDetails(draftCoords)
      : [];

  const allExportable: MeasuredGisFeature[] = [
    ...savedFeatures,
    ...(liveFeature ? [liveFeature] : []),
  ];

  const handleExportGeoJson = () => {
    if (allExportable.length === 0) return;
    triggerFileDownload(
      buildMeasurementsGeoJson(allExportable),
      `geonile_cadastral_${Date.now()}.geojson`,
      'application/geo+json'
    );
  };

  const handleExportCsv = () => {
    if (allExportable.length === 0) return;
    triggerFileDownload(
      buildMeasurementsCsv(allExportable),
      `geonile_cadastral_${Date.now()}.csv`,
      'text/csv;charset=utf-8'
    );
  };

  return (
    <div className="studio-panel rounded-lg p-3.5">
      <div className="flex items-center justify-between border-b border-slate-300/40 pb-2 dark:border-slate-800/80">
        <div>
          <span className="font-mono-tabular flex items-center gap-1.5 text-[11px] font-bold tracking-[0.08em] text-emerald-700 dark:text-emerald-300">
            <Compass className="h-3.5 w-3.5" />
            EGYPTIAN CADASTRAL &amp; GIS SUITE
          </span>
          <div dir="rtl" className="font-arabic text-[10.5px] font-semibold opacity-75">
            {mode === 'INSPECT'
              ? 'وضع الاستعلام — اختر أداة قياس من الأعلى'
              : mode === 'AREA'
                ? 'قياس المساحة (فدان • قيراط • سهم) — انقر لرسم المضلع'
                : mode === 'DISTANCE'
                  ? 'قياس المسافات والانحراف (True North Azimuth)'
                  : 'تحليل النطاق المكاني (Buffer) — انقر أو طبّق على آخر عنصر'}
          </div>
        </div>
        <button
          type="button"
          onClick={onTogglePanelOpen}
          className="studio-subcard rounded p-1 opacity-75 hover:opacity-100"
          title="Collapse GIS Suite"
        >
          <ChevronUp className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Mode Hint & Drawing Status */}
      {mode === 'INSPECT' && (
        <div className="studio-subcard mt-2 rounded-md p-2 text-[10.5px]">
          Point telemetry &amp; auto-sync are active. Switch to{' '}
          <button
            type="button"
            onClick={() => onChangeMode('AREA')}
            className="font-bold text-emerald-700 underline dark:text-emerald-300"
          >
            Area (فدان)
          </button>
          ,{' '}
          <button
            type="button"
            onClick={() => onChangeMode('DISTANCE')}
            className="font-bold text-sky-700 underline dark:text-sky-300"
          >
            Distance
          </button>
          , or{' '}
          <button
            type="button"
            onClick={() => onChangeMode('BUFFER')}
            className="font-bold text-amber-700 underline dark:text-amber-300"
          >
            Buffer
          </button>{' '}
          to draw on map.
        </div>
      )}

      {/* Buffer Radius Presets & Custom Input */}
      {mode === 'BUFFER' && (
        <div className="studio-subcard mt-2 space-y-2 rounded-md p-2.5 text-[10.5px]">
          <div className="flex items-center justify-between">
            <span className="font-mono-tabular font-bold text-amber-700 dark:text-amber-300">
              BUFFER RADIUS
            </span>
            <div className="flex items-center gap-1">
              <input
                type="number"
                min={10}
                max={50000}
                step={10}
                value={bufferRadiusM}
                onChange={(e) =>
                  onChangeBufferRadiusM(Math.max(10, Number(e.target.value) || 100))
                }
                className={`font-mono-tabular w-20 rounded border px-1.5 py-0.5 text-right text-[11px] font-bold outline-none ${
                  isDay ? 'border-slate-300 bg-white' : 'border-slate-700 bg-slate-900'
                }`}
              />
              <span className="font-mono-tabular text-[10px] opacity-75">m</span>
            </div>
          </div>

          <div className="flex flex-wrap gap-1">
            {BUFFER_PRESETS_M.map((p) => (
              <button
                key={p.val}
                type="button"
                onClick={() => onChangeBufferRadiusM(p.val)}
                className={`font-mono-tabular rounded border px-1.5 py-0.5 text-[10px] font-bold transition ${
                  bufferRadiusM === p.val
                    ? 'border-amber-600 bg-amber-600 text-white'
                    : 'studio-subcard hover:border-amber-400'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {latestSaved && (
            <button
              type="button"
              onClick={onApplyBufferToLatest}
              className="font-mono-tabular w-full rounded bg-amber-600 px-2 py-1 text-[10px] font-bold text-white transition hover:bg-amber-700"
            >
              Apply Buffer to Active Feature ({latestSaved.id})
            </button>
          )}
        </div>
      )}

      {/* Drawing Action Bar (Undo / Finish / Clear) */}
      {(mode === 'AREA' || mode === 'DISTANCE' || allExportable.length > 0) && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {draftCoords.length > 0 && (
            <button
              type="button"
              onClick={onUndoVertex}
              className="studio-subcard flex items-center gap-1 rounded px-2 py-1 text-[10px] font-bold transition hover:border-blue-400"
            >
              <Undo2 className="h-3 w-3" />
              <span>Undo ({draftCoords.length})</span>
            </button>
          )}

          {((mode === 'AREA' && draftCoords.length >= 3) ||
            (mode === 'DISTANCE' && draftCoords.length >= 2)) && (
            <button
              type="button"
              onClick={onFinishDraft}
              className="flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[10px] font-bold text-white transition hover:bg-emerald-700"
            >
              <Check className="h-3 w-3" />
              <span>{mode === 'AREA' ? 'Finish Parcel (إنهاء)' : 'Finish Line'}</span>
            </button>
          )}

          {(draftCoords.length > 0 || savedFeatures.length > 0) && (
            <button
              type="button"
              onClick={onClearAll}
              className="ml-auto flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-2 py-1 text-[10px] font-bold text-rose-700 transition hover:bg-rose-500/25 dark:text-rose-300"
            >
              <Trash2 className="h-3 w-3" />
              <span>Clear All</span>
            </button>
          )}
        </div>
      )}

      {/* Live / Active Egyptian Cadastral Readout Card */}
      {activeDisplay?.cadastral && (
        <div className="mt-2.5 space-y-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 p-2.5">
          <div className="flex items-center justify-between">
            <span className="font-mono-tabular text-[10px] font-bold text-emerald-800 dark:text-emerald-300">
              {activeDisplay.kind === 'SPATIAL_BUFFER'
                ? `BUFFER AREA (${activeDisplay.bufferRadiusM}m)`
                : 'EGYPTIAN CADASTRAL AREA'}
            </span>
            <span className="font-mono-tabular text-[9px] font-bold opacity-70">
              {activeDisplay.id}
            </span>
          </div>

          <div
            dir="rtl"
            className="font-arabic rounded bg-white/80 px-2.5 py-1.5 text-center text-sm font-extrabold text-emerald-900 shadow-sm dark:bg-slate-950/80 dark:text-emerald-200"
          >
            {activeDisplay.cadastral.breakdownAr}
          </div>

          <div className="font-mono-tabular grid grid-cols-2 gap-1.5 text-[10.5px]">
            <div className="studio-subcard rounded p-1.5">
              <div className="text-[9px] opacity-65">DECIMAL FEDDAN</div>
              <div dir="rtl" className="font-bold text-emerald-700 dark:text-emerald-300">
                {activeDisplay.cadastral.feddanDecimal.toFixed(3)} فدان
              </div>
            </div>
            <div className="studio-subcard rounded p-1.5">
              <div className="text-[9px] opacity-65">TOTAL QIRAT</div>
              <div dir="rtl" className="font-bold text-blue-700 dark:text-sky-300">
                {activeDisplay.cadastral.qiratTotalDecimal.toFixed(2)} قيراط
              </div>
            </div>
            <div className="studio-subcard rounded p-1.5">
              <div className="text-[9px] opacity-65">METRIC AREA</div>
              <div className="font-bold">
                {activeDisplay.cadastral.areaM2 >= 100000
                  ? `${(activeDisplay.cadastral.areaM2 / 10000).toFixed(2)} ha (${(
                      activeDisplay.cadastral.areaM2 / 1_000_000
                    ).toFixed(3)} km²)`
                  : `${Math.round(activeDisplay.cadastral.areaM2).toLocaleString()} m² (${activeDisplay.cadastral.hectares.toFixed(
                      3
                    )} ha)`}
              </div>
            </div>
            <div className="studio-subcard rounded p-1.5">
              <div className="text-[9px] opacity-65">PERIMETER</div>
              <div className="font-bold">
                {activeDisplay.cadastral.perimeterM >= 1000
                  ? `${(activeDisplay.cadastral.perimeterM / 1000).toFixed(3)} km`
                  : `${activeDisplay.cadastral.perimeterM.toFixed(1)} m`}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Distance & Forward Azimuth Readout */}
      {activeDisplay?.kind === 'DISTANCE_AZIMUTH' && activeDisplay.distanceM !== null && (
        <div className="mt-2.5 space-y-1.5 rounded-lg border border-sky-500/35 bg-sky-500/10 p-2.5">
          <div className="font-mono-tabular flex items-center justify-between text-[10px] font-bold text-sky-800 dark:text-sky-300">
            <span>GEODESIC PATH &amp; AZIMUTH</span>
            <span>{activeDisplay.id}</span>
          </div>
          <div className="font-mono-tabular grid grid-cols-2 gap-1.5 text-[11px]">
            <div className="studio-subcard rounded p-1.5">
              <div className="text-[9px] opacity-65">TOTAL DISTANCE</div>
              <div className="font-bold text-sky-700 dark:text-sky-300">
                {activeDisplay.distanceM.toFixed(1)} m ({(activeDisplay.distanceM / 1000).toFixed(3)} km)
              </div>
            </div>
            <div className="studio-subcard rounded p-1.5">
              <div className="text-[9px] opacity-65">AZIMUTH (TRUE N)</div>
              <div className="font-bold text-amber-700 dark:text-amber-300">
                {activeDisplay.lastAzimuthDeg?.toFixed(2)}°
              </div>
            </div>
          </div>

          {segments.length > 0 && (
            <div className="font-mono-tabular max-h-20 space-y-0.5 overflow-y-auto text-[9.5px] opacity-85">
              {segments.map((s) => (
                <div key={s.index} className="flex justify-between">
                  <span>Seg #{s.index}:</span>
                  <span>
                    {s.distanceM >= 1000
                      ? `${(s.distanceM / 1000).toFixed(2)} km`
                      : `${s.distanceM.toFixed(1)} m`}{' '}
                    • {s.azimuthDeg.toFixed(1)}°
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Saved Features List + Export GeoJSON / CSV */}
      {allExportable.length > 0 && (
        <div className="mt-2.5 border-t border-slate-300/40 pt-2 dark:border-slate-800/80">
          {savedFeatures.length > 0 && (
            <div className="mb-2 max-h-24 space-y-1 overflow-y-auto text-[10px]">
              {savedFeatures.map((f) => (
                <div
                  key={f.id}
                  className="studio-subcard flex items-center justify-between gap-2 rounded px-2 py-1"
                >
                  <span className="truncate font-medium">{f.label}</span>
                  <button
                    type="button"
                    onClick={() => onDeleteFeature(f.id)}
                    className="shrink-0 text-rose-500 hover:text-rose-600"
                    title="Delete feature"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={handleExportGeoJson}
              className="font-mono-tabular flex items-center justify-center gap-1 rounded border border-blue-500/40 bg-blue-500/15 px-2 py-1 text-[10px] font-bold text-blue-800 transition hover:bg-blue-500/25 dark:text-sky-200"
            >
              <Download className="h-3 w-3" />
              Export GeoJSON
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="font-mono-tabular flex items-center justify-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-1 text-[10px] font-bold text-emerald-800 transition hover:bg-emerald-500/25 dark:text-emerald-200"
            >
              <FileSpreadsheet className="h-3 w-3" />
              Export CSV
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
