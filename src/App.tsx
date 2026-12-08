import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CreditsFooterBar, DocumentationModal } from './components/CreditsAndDocs';
import { GlobalSearchBar } from './components/GlobalSearchBar';
import { PresentationStoryBar } from './components/PresentationStoryBar';
import { TopNavBar } from './components/TopNavBar';
import { orbitalAudio } from './lib/audio';
import { fetchRealTileGrid, type RealTerrainPatch } from './lib/demSampler';
import { formatLatLon, latLonToUtm } from './lib/geodesy';
import { fetchOsmFeaturesForTarget, type OsmFeatureCollection } from './lib/osmOverpass';
import {
  fetchSentinel2Multispectral,
  type Sentinel2CubePatch,
} from './lib/sentinel2Stac';
import {
  type ActiveTarget,
  DEFAULT_ACTIVE_TARGET,
  type ThemeMode,
  type WorkspaceId,
} from './types/workspace';
import { DigitalTwinWorkspace } from './workspaces/DigitalTwinWorkspace';
import { GlobalEOLabWorkspace } from './workspaces/GlobalEOLabWorkspace';
import { LidarLabWorkspace } from './workspaces/LidarLabWorkspace';
import { MultiSensorRSWorkspace } from './workspaces/MultiSensorRSWorkspace';
import { OrbitalCommandWorkspace } from './workspaces/OrbitalCommandWorkspace';

export const App: React.FC = () => {
  const [activeWorkspace, setActiveWorkspace] =
    useState<WorkspaceId>('ORBITAL_COMMAND');
  const [theme, setTheme] = useState<ThemeMode>('day');
  const [storyMode, setStoryMode] = useState<boolean>(true);
  const [docsOpen, setDocsOpen] = useState<boolean>(false);

  const [activeLocation, setActiveLocation] = useState<ActiveTarget>(
    DEFAULT_ACTIVE_TARGET
  );
  const [autoSyncFromGlobe, setAutoSyncFromGlobe] = useState<boolean>(true);
  const [autoApplyStage5, setAutoApplyStage5] = useState<boolean>(true);
  const [realPatch, setRealPatch] = useState<RealTerrainPatch | null>(null);
  const [s2Patch, setS2Patch] = useState<Sentinel2CubePatch | null>(null);
  const [osmData, setOsmData] = useState<OsmFeatureCollection | null>(null);
  const [patchLoading, setPatchLoading] = useState<boolean>(false);
  const [s2Loading, setS2Loading] = useState<boolean>(false);

  const [soundEnabled, setSoundEnabled] = useState<boolean>(false);
  const [soundVolume, setSoundVolume] = useState<number>(0.65);
  const [hudHidden, setHudHidden] = useState<boolean>(false);

  const domainExtentKm = activeLocation.extentKm;

  const matchedPatch = useMemo(() => {
    if (!realPatch) return null;
    const expectedKey = `${activeLocation.lat.toFixed(5)}_${activeLocation.lon.toFixed(5)}_${domainExtentKm.toFixed(2)}`;
    return realPatch.key === expectedKey ? realPatch : null;
  }, [realPatch, activeLocation.lat, activeLocation.lon, domainExtentKm]);

  const matchedS2Patch = useMemo(() => {
    if (!s2Patch) return null;
    const expectedKey = `${activeLocation.lat.toFixed(4)}_${activeLocation.lon.toFixed(4)}_${domainExtentKm.toFixed(2)}`;
    return s2Patch.key === expectedKey ? s2Patch : null;
  }, [s2Patch, activeLocation.lat, activeLocation.lon, domainExtentKm]);

  const matchedOsm = useMemo(() => {
    if (!osmData) return null;
    return Math.abs(osmData.originLat - activeLocation.lat) < 0.0002 &&
      Math.abs(osmData.originLon - activeLocation.lon) < 0.0002
      ? osmData
      : null;
  }, [osmData, activeLocation.lat, activeLocation.lon]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'night') root.classList.add('theme-night');
    else root.classList.remove('theme-night');
  }, [theme]);

  // Fetch real-world AWS Terrarium DEM + Esri World Imagery + OpenStreetMap Overpass footprints for ANY (lat, lon, extentKm)
  useEffect(() => {
    let cancelled = false;
    setPatchLoading(true);
    fetchRealTileGrid(
      activeLocation.lat,
      activeLocation.lon,
      domainExtentKm
    )
      .then((patch) => {
        if (!cancelled) {
          setRealPatch(patch);
          setPatchLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPatchLoading(false);
        }
      });

    fetchOsmFeaturesForTarget(
      activeLocation.lat,
      activeLocation.lon,
      domainExtentKm
    )
      .then((osm) => {
        if (!cancelled) {
          setOsmData(osm);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setOsmData(null);
        }
      });

    setS2Loading(true);
    fetchSentinel2Multispectral(
      activeLocation.lat,
      activeLocation.lon,
      domainExtentKm
    )
      .then((s2) => {
        if (!cancelled) {
          setS2Patch(s2);
          setS2Loading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setS2Patch(null);
          setS2Loading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeLocation.lat, activeLocation.lon, domainExtentKm]);

  const handleSwitchWorkspace = useCallback((id: WorkspaceId) => {
    orbitalAudio.playStageTransition();
    setActiveWorkspace(id);
  }, []);

  const handleSelectLocation = useCallback((loc: ActiveTarget) => {
    setActiveLocation((prev) => ({
      ...loc,
      revisionId: loc.revisionId <= prev.revisionId ? prev.revisionId + 1 : loc.revisionId,
    }));
  }, []);

  const handleChangeExtentKm = useCallback((km: number) => {
    setActiveLocation((prev) => ({
      ...prev,
      extentKm: km,
      revisionId: prev.revisionId + 1,
    }));
  }, []);

  const handleResetGroundStation = useCallback(() => {
    orbitalAudio.playClick(880);
    setActiveLocation((prev) => ({
      ...DEFAULT_ACTIVE_TARGET,
      revisionId: prev.revisionId + 1,
    }));
  }, []);

  const handleToggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      orbitalAudio.setEnabled(next);
      return next;
    });
  }, []);

  const handleChangeVolume = useCallback((vol: number) => {
    setSoundVolume(vol);
    orbitalAudio.setVolume(vol);
  }, []);

  const activeCoordsLabel = useMemo(() => {
    const utm = latLonToUtm(activeLocation.lat, activeLocation.lon);
    return `${activeLocation.name} (${formatLatLon(
      activeLocation.lat,
      activeLocation.lon
    )} • UTM ${utm.zone}${utm.hemisphere} • ${domainExtentKm} km)`;
  }, [activeLocation, domainExtentKm]);

  return (
    <div
      className={`flex h-screen w-screen flex-col overflow-hidden transition-colors ${
        theme === 'day' ? 'bg-[#f1f5f9] text-slate-900' : 'bg-[#030711] text-slate-100'
      }`}
    >
      <TopNavBar
        activeWorkspace={activeWorkspace}
        onSwitchWorkspace={handleSwitchWorkspace}
        theme={theme}
        onToggleTheme={() => {
          orbitalAudio.playClick(987.77);
          setTheme((t) => (t === 'day' ? 'night' : 'day'));
        }}
        storyMode={storyMode}
        onToggleStoryMode={() => {
          orbitalAudio.playClick(880);
          setStoryMode((s) => !s);
        }}
        onOpenDocs={() => {
          orbitalAudio.playClick(1046.5);
          setDocsOpen(true);
        }}
        soundEnabled={soundEnabled}
        onToggleSound={handleToggleSound}
        soundVolume={soundVolume}
        onChangeSoundVolume={handleChangeVolume}
        hudHidden={hudHidden}
        onToggleHud={() => setHudHidden((v) => !v)}
        activeCoordsLabel={activeCoordsLabel}
      />

      {!hudHidden && (
        <GlobalSearchBar
          activeLocation={activeLocation}
          onSelectLocation={handleSelectLocation}
          domainExtentKm={domainExtentKm}
          onChangeExtentKm={handleChangeExtentKm}
          theme={theme}
        />
      )}

      {storyMode && !hudHidden && (
        <PresentationStoryBar
          activeWorkspace={activeWorkspace}
          onSelectStage={handleSwitchWorkspace}
          onClose={() => setStoryMode(false)}
          theme={theme}
        />
      )}

      {activeWorkspace === 'ORBITAL_COMMAND' && (
        <OrbitalCommandWorkspace
          activeLocation={activeLocation}
          autoSyncAllStages={autoSyncFromGlobe}
          onToggleAutoSyncAllStages={() => {
            orbitalAudio.playClick(987.77);
            setAutoSyncFromGlobe((v) => !v);
          }}
          onSelectTarget={handleSelectLocation}
          onResetGroundStation={handleResetGroundStation}
          onEnterDigitalTwin={() => handleSwitchWorkspace('DIGITAL_TWIN')}
          hudHidden={hudHidden}
          theme={theme}
        />
      )}

      {activeWorkspace === 'MULTI_SENSOR_RS' && (
        <MultiSensorRSWorkspace
          activeLocation={activeLocation}
          domainExtentKm={domainExtentKm}
          realPatch={matchedPatch}
          s2Patch={matchedS2Patch}
          osmData={matchedOsm}
          patchLoading={patchLoading || !matchedPatch}
          s2Loading={s2Loading}
          hudHidden={hudHidden}
          theme={theme}
        />
      )}

      {activeWorkspace === 'LIDAR_LAB' && (
        <LidarLabWorkspace
          activeLocation={activeLocation}
          domainExtentKm={domainExtentKm}
          realPatch={matchedPatch}
          osmData={matchedOsm}
          patchLoading={patchLoading || !matchedPatch}
          hudHidden={hudHidden}
          theme={theme}
        />
      )}

      {activeWorkspace === 'DIGITAL_TWIN' && (
        <DigitalTwinWorkspace
          activeLocation={activeLocation}
          domainExtentKm={domainExtentKm}
          realPatch={matchedPatch}
          osmData={matchedOsm}
          patchLoading={patchLoading || !matchedPatch}
          hudHidden={hudHidden}
          theme={theme}
        />
      )}

      {activeWorkspace === 'GLOBAL_EO_LAB' && (
        <GlobalEOLabWorkspace
          activeLocation={activeLocation}
          onSelectLocation={handleSelectLocation}
          autoApplyOnClick={autoApplyStage5}
          onToggleAutoApplyOnClick={() => {
            orbitalAudio.playClick(987.77);
            setAutoApplyStage5((v) => !v);
          }}
          hudHidden={hudHidden}
          theme={theme}
        />
      )}

      {!hudHidden && (
        <CreditsFooterBar
          theme={theme}
          onOpenDocs={() => {
            orbitalAudio.playClick(1046.5);
            setDocsOpen(true);
          }}
        />
      )}

      <DocumentationModal
        open={docsOpen}
        onClose={() => setDocsOpen(false)}
        theme={theme}
      />
    </div>
  );
};

export default App;
