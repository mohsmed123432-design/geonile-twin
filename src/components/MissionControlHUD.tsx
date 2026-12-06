import React from 'react';
import {
  Activity,
  ArrowRight,
  Camera,
  CheckCircle2,
  Clock,
  Crosshair,
  Globe,
  Loader2,
  Radio,
  RotateCcw,
  Satellite,
  Target,
} from 'lucide-react';
import { SATELLITE_FLEET, type TleRecord } from '../data/satellites';
import type { VisionMode } from '../lib/earthShaders';
import type {
  GroundStation,
  PassPrediction,
  SatelliteState,
} from '../lib/orbital';
import type { ThemeMode } from '../types/workspace';

export interface MissionControlHUDProps {
  simTime: Date;
  satStates: Map<string, SatelliteState>;
  tleRecords: Map<string, TleRecord>;
  selectedSatId: string;
  onSelectSat: (id: string) => void;
  groundStation: GroundStation;
  domainExtentKm: number;
  targetUtmFormatted: string;
  targetElevationM: number | null;
  resolvingTargetName: boolean;
  autoSyncAllStages: boolean;
  onToggleAutoSyncAllStages: () => void;
  hasUncommittedTarget: boolean;
  onApplyTargetToAllStages: () => void;
  onResetGroundStation: () => void;
  onDiveToDigitalTwin: () => void;
  passPrediction: PassPrediction | null;
  timeMultiplier: number;
  onChangeTimeMultiplier: (mult: number) => void;
  chaseCamLocked: boolean;
  onToggleChaseCam: () => void;
  visionMode: VisionMode;
  onChangeVisionMode: (mode: VisionMode) => void;
  hudHidden: boolean;
  theme: ThemeMode;
}

const TIME_STEPS = [
  { label: 'REAL-TIME 1x', value: 1 },
  { label: '10x', value: 10 },
  { label: '60x', value: 60 },
  { label: '300x', value: 300 },
];

const VISION_MODES: Array<{ id: VisionMode; label: string }> = [
  { id: 'TRUE_COLOR', label: 'True Color' },
  { id: 'NIGHT_VISION', label: 'Night Vision' },
  { id: 'TACTICAL_SAR', label: 'Tactical SAR' },
];

function formatCountdown(sec: number | null): string {
  if (sec === null) return '> 08:00:00';
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function formatCoord(val: number, posChar: string, negChar: string): string {
  const dir = val >= 0 ? posChar : negChar;
  return `${Math.abs(val).toFixed(4)}° ${dir}`;
}

export const MissionControlHUD: React.FC<MissionControlHUDProps> = ({
  simTime,
  satStates,
  tleRecords,
  selectedSatId,
  onSelectSat,
  groundStation,
  domainExtentKm,
  targetUtmFormatted,
  targetElevationM,
  resolvingTargetName,
  autoSyncAllStages,
  onToggleAutoSyncAllStages,
  hasUncommittedTarget,
  onApplyTargetToAllStages,
  onResetGroundStation,
  onDiveToDigitalTwin,
  passPrediction,
  timeMultiplier,
  onChangeTimeMultiplier,
  chaseCamLocked,
  onToggleChaseCam,
  visionMode,
  onChangeVisionMode,
  hudHidden,
  theme,
}) => {
  if (hudHidden) return null;
  const isDay = theme === 'day';

  const selectedSat =
    SATELLITE_FLEET.find((s) => s.id === selectedSatId) ?? SATELLITE_FLEET[0];
  const selectedState = satStates.get(selectedSatId);
  const selectedTle = tleRecords.get(selectedSatId);

  const liveTleCount = Array.from(tleRecords.values()).filter(
    (r) => r.source === 'CELESTRAK-LIVE'
  ).length;

  const coverageKm2PerMin = selectedState
    ? selectedSat.swathWidthKm * selectedState.velocityKms * 60
    : 0;

  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between p-3 lg:p-4">
      {/* WORKSPACE 1 SUB-CONTROL STRIP */}
      <div className="pointer-events-auto studio-panel flex flex-wrap items-center justify-between gap-2 rounded-lg px-3.5 py-2">
        <div className="font-mono-tabular flex flex-wrap items-center gap-3 text-[11px]">
          <span className="flex items-center gap-1.5 font-semibold text-emerald-600 dark:text-emerald-400">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
            SGP4{' '}
            {liveTleCount > 0
              ? `CELESTRAK LIVE (${liveTleCount}/${SATELLITE_FLEET.length})`
              : 'ONBOARD EPHEMERIS'}
          </span>
          <span className="opacity-35">|</span>
          <span className="flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
            {simTime.toISOString().replace('T', ' ').slice(0, 19)} UTC
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Vision Mode Switcher */}
          <div className="studio-subcard flex items-center rounded-md p-0.5">
            {VISION_MODES.map((m) => {
              const active = visionMode === m.id;
              return (
                <button
                  key={m.id}
                  onClick={() => onChangeVisionMode(m.id)}
                  className={`rounded px-2.5 py-1 text-[11px] font-semibold tracking-wide transition ${
                    active
                      ? isDay
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'bg-sky-500/25 text-sky-200 border border-sky-400/50'
                      : isDay
                        ? 'text-slate-600 hover:text-slate-900'
                        : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>

          {/* Time-Warp Multiplier */}
          <div className="studio-subcard font-mono-tabular flex items-center rounded-md p-0.5">
            {TIME_STEPS.map((step) => {
              const active = timeMultiplier === step.value;
              return (
                <button
                  key={step.value}
                  onClick={() => onChangeTimeMultiplier(step.value)}
                  className={`rounded px-2 py-1 text-[11px] font-semibold transition ${
                    active
                      ? isDay
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                      : isDay
                        ? 'text-slate-600 hover:text-slate-900'
                        : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {step.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* LEFT & RIGHT RAILS (min-h-0 guarantees clean scrollable sidebars with zero clipping) */}
      <div className="my-2.5 flex min-h-0 flex-1 items-start justify-between gap-4 overflow-hidden">
        {/* LEFT PANEL: SPACECRAFT FLEET ROSTER */}
        <aside className="pointer-events-auto studio-panel flex max-h-full w-68 flex-col rounded-lg">
          <div className="flex shrink-0 items-center justify-between border-b border-slate-300/40 px-3.5 py-2.5 dark:border-slate-800/80">
            <span className="font-mono-tabular flex items-center gap-2 text-[11px] font-bold tracking-[0.12em]">
              <Satellite className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
              TRACKED FLEET ({SATELLITE_FLEET.length})
            </span>
            <span className="font-mono-tabular text-[10px] opacity-60">SGP4</span>
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto p-2.5">
            {SATELLITE_FLEET.map((sat) => {
              const st = satStates.get(sat.id);
              const isSelected = sat.id === selectedSatId;
              const isSar = sat.sensorType === 'SAR';

              return (
                <button
                  key={sat.id}
                  onClick={() => onSelectSat(sat.id)}
                  className={`flex flex-col gap-1 rounded-md border p-2.5 text-left transition ${
                    isSelected
                      ? isDay
                        ? 'border-blue-500 bg-blue-50/90 shadow-sm'
                        : 'border-sky-400/70 bg-sky-950/45 shadow-[0_0_20px_rgba(56,189,248,0.12)]'
                      : isDay
                        ? 'border-slate-200 bg-white/70 hover:border-slate-300 hover:bg-white'
                        : 'border-slate-800/70 bg-slate-900/40 hover:border-slate-700 hover:bg-slate-900/70'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{
                          backgroundColor: sat.accentHex,
                          boxShadow: `0 0 8px ${sat.accentHex}`,
                        }}
                      />
                      <span className="text-xs font-bold">{sat.name}</span>
                    </div>

                    {st?.isVisibleFromGround && (
                      <span className="font-mono-tabular rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700 dark:text-emerald-300">
                        LOS
                      </span>
                    )}
                  </div>

                  <div className="font-mono-tabular flex items-center justify-between text-[10px] opacity-80">
                    <span
                      className={
                        isSar
                          ? 'font-semibold text-rose-600 dark:text-rose-300'
                          : sat.sensorType === 'OPTICAL'
                            ? 'font-semibold text-emerald-700 dark:text-emerald-300'
                            : 'font-semibold text-blue-700 dark:text-sky-300'
                      }
                    >
                      {sat.code}
                    </span>
                    <span>{st ? `${st.altKm.toFixed(0)} km` : '--- km'}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* RIGHT PANEL: SELECTED SPACECRAFT + SWATH CALCULATOR + GROUND STATION */}
        <aside className="pointer-events-auto flex max-h-full w-84 flex-col gap-2.5 overflow-y-auto pr-0.5">
          {/* Selected Spacecraft & Swath Coverage Calculator */}
          <div className="studio-panel rounded-lg p-3.5">
            <div className="flex items-start justify-between gap-2 border-b border-slate-300/40 pb-2 dark:border-slate-800/80">
              <div>
                <div className="font-mono-tabular flex items-center gap-2 text-[10px] tracking-[0.12em] opacity-70">
                  <span>NORAD #{selectedSat.noradId}</span>
                  <span>•</span>
                  <span>{selectedTle?.source ?? 'EPHEMERIS'}</span>
                </div>
                <h2 className="mt-0.5 text-base font-bold">{selectedSat.name}</h2>
                <p className="text-[11px] opacity-75">{selectedSat.agency}</p>
              </div>
              <span
                className="font-mono-tabular rounded border px-2 py-0.5 text-[10px] font-bold"
                style={{
                  borderColor: `${selectedSat.accentHex}66`,
                  color: isDay ? '#0f172a' : selectedSat.accentHex,
                  backgroundColor: `${selectedSat.accentHex}28`,
                }}
              >
                {selectedSat.sensorType}
              </span>
            </div>

            <div className="font-mono-tabular mt-2.5 grid grid-cols-2 gap-2 text-xs">
              <div className="studio-subcard rounded-md p-2">
                <div className="text-[9px] opacity-65">LATITUDE</div>
                <div className="mt-0.5 font-bold">
                  {selectedState
                    ? formatCoord(selectedState.latDeg, 'N', 'S')
                    : '--.----'}
                </div>
              </div>
              <div className="studio-subcard rounded-md p-2">
                <div className="text-[9px] opacity-65">LONGITUDE</div>
                <div className="mt-0.5 font-bold">
                  {selectedState
                    ? formatCoord(selectedState.lonDeg, 'E', 'W')
                    : '--.----'}
                </div>
              </div>
              <div className="studio-subcard rounded-md p-2">
                <div className="text-[9px] opacity-65">ALTITUDE</div>
                <div className="mt-0.5 font-bold text-blue-600 dark:text-sky-300">
                  {selectedState ? `${selectedState.altKm.toFixed(2)} km` : '---'}
                </div>
              </div>
              <div className="studio-subcard rounded-md p-2">
                <div className="text-[9px] opacity-65">VELOCITY</div>
                <div className="mt-0.5 font-bold text-emerald-700 dark:text-amber-300">
                  {selectedState
                    ? `${selectedState.velocityKms.toFixed(3)} km/s`
                    : '---'}
                </div>
              </div>
            </div>

            {/* Sensor Swath Coverage & Revisit Calculator */}
            <div className="studio-subcard mt-2.5 rounded-md p-2.5">
              <div className="font-mono-tabular flex items-center justify-between text-[10px] font-bold tracking-wider text-blue-700 dark:text-sky-300">
                <span>SWATH COVERAGE &amp; REVISIT</span>
                <span>{selectedSat.swathWidthKm} KM</span>
              </div>
              <div className="font-mono-tabular mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
                <div className="flex justify-between">
                  <span className="opacity-65">RES:</span>
                  <span className="font-semibold">{selectedSat.spatialResLabel}</span>
                </div>
                <div className="flex justify-between">
                  <span className="opacity-65">REVISIT:</span>
                  <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                    {selectedSat.revisitDaysLabel}
                  </span>
                </div>
                <div className="col-span-2 flex justify-between border-t border-slate-300/40 pt-1 dark:border-slate-800/70">
                  <span className="opacity-65">BANDS:</span>
                  <span className="font-semibold">{selectedSat.spectralBandsLabel}</span>
                </div>
                <div className="col-span-2 flex justify-between">
                  <span className="opacity-65">ACQ RATE:</span>
                  <span className="font-semibold text-teal-700 dark:text-amber-300">
                    {selectedSat.sensorType === 'COMMS'
                      ? 'GEO FIXED BEAM'
                      : `${Math.round(coverageKm2PerMin).toLocaleString()} km²/min`}
                  </span>
                </div>
              </div>
            </div>

            <button
              onClick={onToggleChaseCam}
              className={`font-mono-tabular mt-2.5 flex w-full items-center justify-center gap-2 rounded-md border px-3 py-2 text-xs font-bold tracking-wider transition ${
                chaseCamLocked
                  ? 'border-amber-500 bg-amber-500 text-white shadow-sm'
                  : isDay
                    ? 'border-blue-600 bg-blue-600 text-white hover:bg-blue-700'
                    : 'border-sky-500/50 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25'
              }`}
            >
              {chaseCamLocked ? (
                <>
                  <Globe className="h-4 w-4" />
                  RETURN TO GLOBAL VIEW
                </>
              ) : (
                <>
                  <Camera className="h-4 w-4" />
                  LOCK CHASE-CAM (POV)
                </>
              )}
            </button>
          </div>

          {/* Ground Station Link, Pass Radar & Target Sync */}
          <div className="studio-panel rounded-lg p-3.5">
            <div className="flex items-center justify-between border-b border-slate-300/40 pb-2 dark:border-slate-800/80">
              <span className="font-mono-tabular flex items-center gap-1.5 text-[11px] font-bold tracking-[0.12em]">
                <Radio className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
                GROUND TARGET &amp; RADAR
              </span>
              <div className="flex items-center gap-1">
                <button
                  onClick={onToggleAutoSyncAllStages}
                  title="Automatically sync Globe clicks across Stages 02–05"
                  className={`font-mono-tabular rounded border px-1.5 py-0.5 text-[9px] font-bold transition ${
                    autoSyncAllStages
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'studio-subcard opacity-75'
                  }`}
                >
                  AUTO-SYNC {autoSyncAllStages ? 'ON' : 'OFF'}
                </button>
                <button
                  onClick={onResetGroundStation}
                  title="Reset Ground Target to BWCP Obour Campus"
                  className="studio-subcard flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold transition hover:border-blue-400"
                >
                  <RotateCcw className="h-2.5 w-2.5" />
                  OBOUR
                </button>
              </div>
            </div>

            <div className="mt-2 flex items-center justify-between gap-2 text-xs">
              <span className="flex max-w-[175px] items-center gap-1 truncate font-bold text-blue-700 dark:text-sky-300">
                {resolvingTargetName && <Loader2 className="h-3 w-3 shrink-0 animate-spin" />}
                <span className="truncate">{groundStation.name}</span>
              </span>
              <span className="font-mono-tabular text-[10px] opacity-75">
                {formatCoord(groundStation.latDeg, 'N', 'S')},{' '}
                {formatCoord(groundStation.lonDeg, 'E', 'W')}
              </span>
            </div>

            <div className="studio-subcard font-mono-tabular mt-1.5 flex items-center justify-between rounded px-2 py-1 text-[9.5px]">
              <span className="font-semibold text-blue-700 dark:text-sky-300">
                UTM {targetUtmFormatted}
              </span>
              <span className="font-bold text-emerald-700 dark:text-emerald-300">
                {targetElevationM !== null ? `${targetElevationM.toFixed(0)} m ASL` : `${domainExtentKm} km`}
              </span>
            </div>

            <div className="font-mono-tabular mt-1 flex items-center justify-between text-[10px] text-emerald-700 dark:text-emerald-300">
              <span>TARGET AOI BOX:</span>
              <span className="font-bold">
                {domainExtentKm} × {domainExtentKm} km ({(domainExtentKm * domainExtentKm).toLocaleString()} km²)
              </span>
            </div>

            <button
              onClick={onApplyTargetToAllStages}
              className={`font-mono-tabular mt-2 flex w-full items-center justify-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[10.5px] font-bold transition ${
                hasUncommittedTarget
                  ? 'border-blue-600 bg-blue-600 text-white shadow-sm hover:bg-blue-700 animate-pulse'
                  : isDay
                    ? 'border-blue-500/45 bg-blue-50 text-blue-800 hover:bg-blue-100'
                    : 'border-sky-400/50 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25'
              }`}
            >
              {hasUncommittedTarget ? (
                <>
                  <Target className="h-3.5 w-3.5" />
                  APPLY TARGET TO STAGES 02–05
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  SYNCED ACROSS STAGES 01–05
                </>
              )}
            </button>

            <div className="font-mono-tabular mt-2 grid grid-cols-3 gap-1.5 text-center text-xs">
              <div className="studio-subcard rounded p-1.5">
                <div className="text-[9px] opacity-65">AZIMUTH</div>
                <div className="mt-0.5 font-bold">
                  {selectedState ? `${selectedState.azimuthDeg.toFixed(1)}°` : '--'}
                </div>
              </div>
              <div className="studio-subcard rounded p-1.5">
                <div className="text-[9px] opacity-65">ELEVATION</div>
                <div
                  className={`mt-0.5 font-bold ${
                    selectedState && selectedState.elevationDeg > 0
                      ? 'text-emerald-600 dark:text-emerald-300'
                      : ''
                  }`}
                >
                  {selectedState ? `${selectedState.elevationDeg.toFixed(1)}°` : '--'}
                </div>
              </div>
              <div className="studio-subcard rounded p-1.5">
                <div className="text-[9px] opacity-65">SLANT RNG</div>
                <div className="mt-0.5 font-bold">
                  {selectedState
                    ? `${selectedState.slantRangeKm.toFixed(0)} km`
                    : '--'}
                </div>
              </div>
            </div>

            <div className="studio-subcard font-mono-tabular mt-2 flex items-center justify-between rounded px-2.5 py-1.5 text-[11px]">
              {selectedState?.isVisibleFromGround ? (
                <>
                  <span className="flex items-center gap-1.5 font-bold text-emerald-600 dark:text-emerald-400">
                    <Activity className="h-3.5 w-3.5 animate-pulse" />
                    LOS LINK ACTIVE
                  </span>
                  <span className="font-bold text-emerald-700 dark:text-emerald-300">
                    PEAK {passPrediction?.maxElevationDeg.toFixed(0) ?? '--'}°
                  </span>
                </>
              ) : (
                <>
                  <span className="opacity-70">NEXT PASS (AOS)</span>
                  <span className="font-bold text-blue-700 dark:text-amber-300">
                    {formatCountdown(passPrediction?.secondsUntilAOS ?? null)}
                  </span>
                </>
              )}
            </div>

            <button
              onClick={onDiveToDigitalTwin}
              className={`font-mono-tabular mt-2.5 flex w-full items-center justify-center gap-2 rounded-md border px-3 py-2 text-[11px] font-bold tracking-wider transition ${
                isDay
                  ? 'border-emerald-600 bg-emerald-600 text-white shadow-sm hover:bg-emerald-700'
                  : 'border-emerald-400/60 bg-emerald-500/18 text-emerald-200 hover:bg-emerald-500/30'
              }`}
            >
              DIVE TO LOCAL 3D DIGITAL TWIN
              <ArrowRight className="h-3.5 w-3.5" />
            </button>

            <div className="mt-2 flex items-center gap-1.5 text-[10px] opacity-70">
              <Crosshair className="h-3 w-3 text-blue-600 dark:text-sky-400" />
              Click globe to move site • Double-click beacon to dive
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
