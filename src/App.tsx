import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CreditsFooterBar, DocumentationModal } from './components/CreditsAndDocs';
import { PresentationStoryBar } from './components/PresentationStoryBar';
import { TopNavBar } from './components/TopNavBar';
import { orbitalAudio } from './lib/audio';
import { formatLatLon, latLonToUtm } from './lib/geodesy';
import { DEFAULT_GROUND_STATION, type GroundStation } from './lib/orbital';
import type { ThemeMode, WorkspaceId } from './types/workspace';
import { DigitalTwinWorkspace } from './workspaces/DigitalTwinWorkspace';
import { LidarLabWorkspace } from './workspaces/LidarLabWorkspace';
import { MultiSensorRSWorkspace } from './workspaces/MultiSensorRSWorkspace';
import { OrbitalCommandWorkspace } from './workspaces/OrbitalCommandWorkspace';

export const App: React.FC = () => {
  const [activeWorkspace, setActiveWorkspace] =
    useState<WorkspaceId>('ORBITAL_COMMAND');
  const [theme, setTheme] = useState<ThemeMode>('day');
  const [storyMode, setStoryMode] = useState<boolean>(true);
  const [docsOpen, setDocsOpen] = useState<boolean>(false);

  const [groundStation, setGroundStation] = useState<GroundStation>(
    DEFAULT_GROUND_STATION
  );
  const [soundEnabled, setSoundEnabled] = useState<boolean>(false);
  const [soundVolume, setSoundVolume] = useState<number>(0.65);
  const [hudHidden, setHudHidden] = useState<boolean>(false);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'night') root.classList.add('theme-night');
    else root.classList.remove('theme-night');
  }, [theme]);

  const handleSwitchWorkspace = useCallback((id: WorkspaceId) => {
    orbitalAudio.playStageTransition();
    setActiveWorkspace(id);
  }, []);

  const handleMoveGroundStation = useCallback(
    (latDeg: number, lonDeg: number) => {
      orbitalAudio.playClick(783.99);
      setGroundStation({
        name: 'CUSTOM GROUND SITE',
        latDeg,
        lonDeg,
        altKm: 0.05,
      });
    },
    []
  );

  const handleResetGroundStation = useCallback(() => {
    orbitalAudio.playClick(880);
    setGroundStation(DEFAULT_GROUND_STATION);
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
    const utm = latLonToUtm(groundStation.latDeg, groundStation.lonDeg);
    return `${groundStation.name} (${formatLatLon(
      groundStation.latDeg,
      groundStation.lonDeg
    )} • UTM ${utm.zone}${utm.hemisphere})`;
  }, [groundStation]);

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
          onMoveGroundStation={handleMoveGroundStation}
          onResetGroundStation={handleResetGroundStation}
          onEnterDigitalTwin={() => handleSwitchWorkspace('DIGITAL_TWIN')}
          hudHidden={hudHidden}
          theme={theme}
        />
      )}

      {activeWorkspace === 'MULTI_SENSOR_RS' && (
        <MultiSensorRSWorkspace
          groundStation={groundStation}
          hudHidden={hudHidden}
          theme={theme}
        />
      )}

      {activeWorkspace === 'LIDAR_LAB' && (
        <LidarLabWorkspace hudHidden={hudHidden} theme={theme} />
      )}

      {activeWorkspace === 'DIGITAL_TWIN' && (
        <DigitalTwinWorkspace
          groundStation={groundStation}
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
