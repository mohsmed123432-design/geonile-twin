import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CreditsFooterBar, DocumentationModal } from './components/CreditsAndDocs';
import { GlobalSearchBar } from './components/GlobalSearchBar';
import { PresentationStoryBar } from './components/PresentationStoryBar';
import { TopNavBar } from './components/TopNavBar';
import { orbitalAudio } from './lib/audio';
import { fetchRealTerrainPatch, type RealTerrainPatch } from './lib/demSampler';
import { formatLatLon, latLonToUtm } from './lib/geodesy';
import type { GroundStation } from './lib/orbital';
import {
  type ActiveLocation,
  DEFAULT_ACTIVE_LOCATION,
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

  const [activeLocation, setActiveLocation] = useState<ActiveLocation>(
    DEFAULT_ACTIVE_LOCATION
  );
  const [domainExtentKm, setDomainExtentKm] = useState<number>(16);
  const [realPatch, setRealPatch] = useState<RealTerrainPatch | null>(null);
  const [patchLoading, setPatchLoading] = useState<boolean>(false);

  const [soundEnabled, setSoundEnabled] = useState<boolean>(false);
  const [soundVolume, setSoundVolume] = useState<number>(0.65);
  const [hudHidden, setHudHidden] = useState<boolean>(false);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'night') root.classList.add('theme-night');
    else root.classList.remove('theme-night');
  }, [theme]);

  // Fetch real-world AWS Terrarium DEM + Esri World Imagery patch for ANY selected AOI & extentKm
  useEffect(() => {
    let cancelled = false;
    setPatchLoading(true);
    fetchRealTerrainPatch(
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

    return () => {
      cancelled = true;
    };
  }, [activeLocation.lat, activeLocation.lon, domainExtentKm]);

  const groundStation = useMemo<GroundStation>(
    () => ({
      name: activeLocation.arabicName || activeLocation.name,
      latDeg: activeLocation.lat,
      lonDeg: activeLocation.lon,
      altKm: activeLocation.altKm ?? 0.08,
    }),
    [activeLocation]
  );

  const handleSwitchWorkspace = useCallback((id: WorkspaceId) => {
    orbitalAudio.playStageTransition();
    setActiveWorkspace(id);
  }, []);

  const handleSelectLocation = useCallback((loc: ActiveLocation) => {
    setActiveLocation(loc);
  }, []);

  const handleMoveGroundStation = useCallback(
    (latDeg: number, lonDeg: number) => {
      orbitalAudio.playClick(783.99);
      setActiveLocation({
        name: 'CUSTOM GROUND SITE',
        lat: latDeg,
        lon: lonDeg,
        altKm: 0.05,
        zoom: 14,
        pitch: 50,
        bearing: 0,
      });
    },
    []
  );

  const handleResetGroundStation = useCallback(() => {
    orbitalAudio.playClick(880);
    setActiveLocation(DEFAULT_ACTIVE_LOCATION);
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
          onChangeExtentKm={setDomainExtentKm}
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
          groundStation={groundStation}
          domainExtentKm={domainExtentKm}
          onMoveGroundStation={handleMoveGroundStation}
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
          realPatch={realPatch}
          patchLoading={patchLoading}
          hudHidden={hudHidden}
          theme={theme}
        />
      )}

      {activeWorkspace === 'LIDAR_LAB' && (
        <LidarLabWorkspace
          activeLocation={activeLocation}
          domainExtentKm={domainExtentKm}
          realPatch={realPatch}
          patchLoading={patchLoading}
          hudHidden={hudHidden}
          theme={theme}
        />
      )}

      {activeWorkspace === 'DIGITAL_TWIN' && (
        <DigitalTwinWorkspace
          activeLocation={activeLocation}
          domainExtentKm={domainExtentKm}
          realPatch={realPatch}
          patchLoading={patchLoading}
          hudHidden={hudHidden}
          theme={theme}
        />
      )}

      {activeWorkspace === 'GLOBAL_EO_LAB' && (
        <GlobalEOLabWorkspace
          activeLocation={activeLocation}
          onSelectLocation={handleSelectLocation}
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
