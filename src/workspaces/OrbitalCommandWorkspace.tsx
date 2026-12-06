import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { SatRec } from 'satellite.js';
import { EarthViewport } from '../components/EarthViewport';
import { MissionControlHUD } from '../components/MissionControlHUD';
import {
  fetchLiveTle,
  SATELLITE_FLEET,
  type TleRecord,
} from '../data/satellites';
import { orbitalAudio } from '../lib/audio';
import type { VisionMode } from '../lib/earthShaders';
import { latLonToUtm } from '../lib/geodesy';
import { reverseGeocodeAndElev } from '../lib/globalEoApis';
import {
  computeNextPassCountdown,
  createSatRec,
  type GroundStation,
  type PassPrediction,
  type SatelliteState,
} from '../lib/orbital';
import {
  type ActiveTarget,
  createActiveTarget,
  type ThemeMode,
} from '../types/workspace';

export interface OrbitalCommandWorkspaceProps {
  activeLocation: ActiveTarget;
  autoSyncAllStages: boolean;
  onToggleAutoSyncAllStages: () => void;
  onSelectTarget: (target: ActiveTarget) => void;
  onResetGroundStation: () => void;
  onEnterDigitalTwin: () => void;
  hudHidden: boolean;
  theme: ThemeMode;
}

export const OrbitalCommandWorkspace: React.FC<OrbitalCommandWorkspaceProps> = ({
  activeLocation,
  autoSyncAllStages,
  onToggleAutoSyncAllStages,
  onSelectTarget,
  onResetGroundStation,
  onEnterDigitalTwin,
  hudHidden,
  theme,
}) => {
  const satRecsRef = useRef<Map<string, SatRec>>(
    new Map(
      SATELLITE_FLEET.map((sat) => [
        sat.id,
        createSatRec(sat.fallbackTle1, sat.fallbackTle2),
      ])
    )
  );

  const [tleRecords, setTleRecords] = useState<Map<string, TleRecord>>(
    () =>
      new Map(
        SATELLITE_FLEET.map((sat) => [
          sat.id,
          {
            noradId: sat.noradId,
            line1: sat.fallbackTle1,
            line2: sat.fallbackTle2,
            source: 'ONBOARD-EPHEMERIS',
          },
        ])
      )
  );

  const [selectedSatId, setSelectedSatId] = useState<string>('sentinel-1a');
  const [timeMultiplier, setTimeMultiplier] = useState<number>(1);
  const [chaseCamLocked, setChaseCamLocked] = useState<boolean>(false);
  const [visionMode, setVisionMode] = useState<VisionMode>('TRUE_COLOR');
  const [diveRequest, setDiveRequest] = useState<number>(0);

  const [simTime, setSimTime] = useState<Date>(() => new Date());
  const [satStates, setSatStates] = useState<Map<string, SatelliteState>>(
    () => new Map()
  );
  const [passPrediction, setPassPrediction] = useState<PassPrediction | null>(null);

  const lastPassCalcMsRef = useRef<number>(0);
  const prevLosRef = useRef<boolean>(false);
  const pickSeqRef = useRef<number>(0);

  // Previewed Globe click point (immediately synced when autoSyncAllStages=true, or staged until Apply)
  const [candidateTarget, setCandidateTarget] = useState<ActiveTarget | null>(null);
  const [resolvingName, setResolvingName] = useState<boolean>(false);

  // Clear local preview whenever activeLocation updates from outside Stage 01
  useEffect(() => {
    if (activeLocation.updatedFromStage !== 'ORBITAL_COMMAND') {
      setCandidateTarget(null);
      setResolvingName(false);
    }
  }, [activeLocation]);

  const displayedTarget = candidateTarget ?? activeLocation;
  const groundStation: GroundStation = {
    name: displayedTarget.arabicName || displayedTarget.name,
    latDeg: displayedTarget.lat,
    lonDeg: displayedTarget.lon,
    altKm: displayedTarget.altKm,
  };
  const targetUtmFormatted = `${displayedTarget.utmZone}${displayedTarget.utmHemisphere} ${displayedTarget.easting}E ${displayedTarget.northing}N`;
  const hasUncommittedTarget =
    candidateTarget !== null &&
    (Math.abs(candidateTarget.lat - activeLocation.lat) > 0.0001 ||
      Math.abs(candidateTarget.lon - activeLocation.lon) > 0.0001);

  const externalFocusKey =
    activeLocation.updatedFromStage !== 'ORBITAL_COMMAND'
      ? `${activeLocation.lat.toFixed(5)},${activeLocation.lon.toFixed(5)},${activeLocation.updatedFromStage}`
      : undefined;

  const handlePickGlobePoint = useCallback(
    (latDeg: number, lonDeg: number) => {
      orbitalAudio.playClick(783.99);
      const seq = ++pickSeqRef.current;
      const utm = latLonToUtm(latDeg, lonDeg);
      const initialTarget = createActiveTarget({
        lat: latDeg,
        lon: lonDeg,
        name: `Globe Pick (${latDeg.toFixed(2)}°, ${lonDeg.toFixed(2)}°)`,
        extentKm: activeLocation.extentKm,
        elevationM: null,
        updatedFromStage: 'ORBITAL_COMMAND',
        zoom: activeLocation.extentKm <= 3 ? 16 : 13.5,
        pitch: 52,
        bearing: 0,
      });

      setCandidateTarget(initialTarget);
      setResolvingName(true);

      if (autoSyncAllStages) {
        onSelectTarget(initialTarget);
      }

      void reverseGeocodeAndElev(latDeg, lonDeg).then((geo) => {
        if (pickSeqRef.current !== seq) return;
        const resolved = createActiveTarget({
          lat: latDeg,
          lon: lonDeg,
          name: geo.locationName,
          extentKm: activeLocation.extentKm,
          elevationM: geo.elevationM,
          updatedFromStage: 'ORBITAL_COMMAND',
          zoom: activeLocation.extentKm <= 3 ? 16 : 13.5,
          pitch: 52,
          bearing: 0,
        });
        resolved.utmZone = utm.zone;
        setCandidateTarget(resolved);
        setResolvingName(false);
        if (autoSyncAllStages) {
          onSelectTarget(resolved);
        }
      });
    },
    [activeLocation.extentKm, autoSyncAllStages, onSelectTarget]
  );

  const handleApplyTargetToAllStages = useCallback(() => {
    orbitalAudio.playLockTone(523.25, 783.99);
    const toCommit = candidateTarget ?? activeLocation;
    onSelectTarget({
      ...toCommit,
      updatedFromStage: 'ORBITAL_COMMAND',
    });
  }, [candidateTarget, activeLocation, onSelectTarget]);

  useEffect(() => {
    let cancelled = false;
    Promise.all(
      SATELLITE_FLEET.map(async (sat) => {
        const rec = await fetchLiveTle(sat);
        return { satId: sat.id, rec };
      })
    ).then((results) => {
      if (cancelled) return;
      const nextMap = new Map<string, TleRecord>();
      results.forEach(({ satId, rec }) => {
        nextMap.set(satId, rec);
        if (rec.source === 'CELESTRAK-LIVE') {
          satRecsRef.current.set(satId, createSatRec(rec.line1, rec.line2));
        }
      });
      setTleRecords(nextMap);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const satrec = satRecsRef.current.get(selectedSatId);
    if (satrec) {
      setPassPrediction(
        computeNextPassCountdown(satrec, simTime, {
          name: displayedTarget.name,
          latDeg: displayedTarget.lat,
          lonDeg: displayedTarget.lon,
          altKm: displayedTarget.altKm,
        })
      );
      lastPassCalcMsRef.current = performance.now();
    }
  }, [selectedSatId, displayedTarget.lat, displayedTarget.lon, displayedTarget.altKm, displayedTarget.name]);

  const handleTelemetryTick = useCallback(
    (nextSimTime: Date, states: Map<string, SatelliteState>) => {
      setSimTime(nextSimTime);
      setSatStates(new Map(states));

      const sel = states.get(selectedSatId);
      if (sel) {
        if (sel.isVisibleFromGround && !prevLosRef.current) {
          orbitalAudio.playLockTone(523.25, 659.25);
        }
        prevLosRef.current = sel.isVisibleFromGround;
      }

      const nowPerf = performance.now();
      if (nowPerf - lastPassCalcMsRef.current > 1000) {
        lastPassCalcMsRef.current = nowPerf;
        const satrec = satRecsRef.current.get(selectedSatId);
        if (satrec) {
          setPassPrediction(
            computeNextPassCountdown(satrec, nextSimTime, groundStation)
          );
        }
      }
    },
    [selectedSatId, groundStation]
  );

  const handleSelectSat = useCallback((id: string) => {
    setSelectedSatId(id);
    const sat = SATELLITE_FLEET.find((s) => s.id === id);
    if (sat?.sensorType === 'SAR') {
      orbitalAudio.playRadarPing();
    } else {
      orbitalAudio.playClick(987.77);
    }
  }, []);

  const handleDiveTrigger = useCallback(() => {
    orbitalAudio.playStageTransition();
    setDiveRequest((n) => n + 1);
  }, []);

  return (
    <div className="relative min-h-0 flex-1 w-full overflow-hidden bg-[#02050d]">
      <EarthViewport
        satRecsRef={satRecsRef}
        selectedSatId={selectedSatId}
        onSelectSat={handleSelectSat}
        groundStation={groundStation}
        domainExtentKm={activeLocation.extentKm}
        externalFocusKey={externalFocusKey}
        onMoveGroundStation={handlePickGlobePoint}
        onDiveToDigitalTwin={onEnterDigitalTwin}
        diveRequest={diveRequest}
        timeMultiplier={timeMultiplier}
        chaseCamLocked={chaseCamLocked}
        visionMode={visionMode}
        onTelemetryTick={handleTelemetryTick}
      />

      <MissionControlHUD
        simTime={simTime}
        satStates={satStates}
        tleRecords={tleRecords}
        selectedSatId={selectedSatId}
        onSelectSat={handleSelectSat}
        groundStation={groundStation}
        domainExtentKm={activeLocation.extentKm}
        targetUtmFormatted={targetUtmFormatted}
        targetElevationM={displayedTarget.elevationM}
        resolvingTargetName={resolvingName}
        autoSyncAllStages={autoSyncAllStages}
        onToggleAutoSyncAllStages={onToggleAutoSyncAllStages}
        hasUncommittedTarget={hasUncommittedTarget}
        onApplyTargetToAllStages={handleApplyTargetToAllStages}
        onResetGroundStation={() => {
          setCandidateTarget(null);
          setResolvingName(false);
          onResetGroundStation();
        }}
        onDiveToDigitalTwin={handleDiveTrigger}
        passPrediction={passPrediction}
        timeMultiplier={timeMultiplier}
        onChangeTimeMultiplier={(mult) => {
          orbitalAudio.playClick(1046.5);
          setTimeMultiplier(mult);
        }}
        chaseCamLocked={chaseCamLocked}
        onToggleChaseCam={() =>
          setChaseCamLocked((prev) => {
            const next = !prev;
            if (next) orbitalAudio.playLockTone(523.25, 783.99);
            else orbitalAudio.playClick(659.25);
            return next;
          })
        }
        visionMode={visionMode}
        onChangeVisionMode={(mode) => {
          if (mode === 'TACTICAL_SAR') orbitalAudio.playRadarPing();
          else orbitalAudio.playClick(880);
          setVisionMode(mode);
        }}
        hudHidden={hudHidden}
        theme={theme}
      />
    </div>
  );
};
