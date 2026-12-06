import React from 'react';
import {
  BookOpen,
  Box,
  Cpu,
  Eye,
  EyeOff,
  Globe,
  Layers,
  Map as MapIcon,
  Moon,
  Presentation,
  Radar,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  type ThemeMode,
  WORKSPACE_TABS,
  type WorkspaceId,
} from '../types/workspace';

export interface TopNavBarProps {
  activeWorkspace: WorkspaceId;
  onSwitchWorkspace: (id: WorkspaceId) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  storyMode: boolean;
  onToggleStoryMode: () => void;
  onOpenDocs: () => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  soundVolume: number;
  onChangeSoundVolume: (vol: number) => void;
  hudHidden: boolean;
  onToggleHud: () => void;
  activeCoordsLabel: string;
}

const ICONS: Record<WorkspaceId, React.ReactNode> = {
  ORBITAL_COMMAND: <Globe className="h-3.5 w-3.5" />,
  MULTI_SENSOR_RS: <Cpu className="h-3.5 w-3.5" />,
  LIDAR_LAB: <Layers className="h-3.5 w-3.5" />,
  DIGITAL_TWIN: <Box className="h-3.5 w-3.5" />,
  GLOBAL_EO_LAB: <MapIcon className="h-3.5 w-3.5" />,
};

export const TopNavBar: React.FC<TopNavBarProps> = ({
  activeWorkspace,
  onSwitchWorkspace,
  theme,
  onToggleTheme,
  storyMode,
  onToggleStoryMode,
  onOpenDocs,
  soundEnabled,
  onToggleSound,
  soundVolume,
  onChangeSoundVolume,
  hudHidden,
  onToggleHud,
  activeCoordsLabel,
}) => {
  const isDay = theme === 'day';

  if (hudHidden) {
    return (
      <div className="pointer-events-none fixed top-3 right-4 z-40 flex items-center gap-2">
        <button
          onClick={onToggleHud}
          className={`pointer-events-auto flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-[11px] font-semibold tracking-wider shadow-lg backdrop-blur-md transition ${
            isDay
              ? 'border-slate-300 bg-white/90 text-slate-800 hover:border-blue-500 hover:text-blue-700'
              : 'border-slate-700/80 bg-slate-950/85 text-slate-200 hover:border-sky-400/70 hover:text-sky-300'
          }`}
        >
          <Eye className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
          SHOW HUD
        </button>
      </div>
    );
  }

  return (
    <nav
      className={`z-30 flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2 backdrop-blur-md transition-colors ${
        isDay
          ? 'border-slate-300/80 bg-white/92 text-slate-900 shadow-sm'
          : 'border-slate-800/90 bg-slate-950/92 text-slate-100'
      }`}
    >
      {/* Brand Title & Arabic Badge */}
      <div className="flex items-center gap-3">
        <div
          className={`flex h-8 w-8 items-center justify-center rounded-md border ${
            isDay
              ? 'border-blue-500/30 bg-blue-50 text-blue-600'
              : 'border-sky-500/45 bg-sky-500/12 text-sky-400'
          }`}
        >
          <Radar className="h-4 w-4" />
        </div>
        <div className="leading-tight">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono-tabular text-xs font-bold tracking-[0.12em]">
              GEONILE TWIN // Benha University × Wuhan University
            </span>
            <span
              dir="rtl"
              className={`font-arabic hidden rounded border px-2 py-0.5 text-[10px] font-bold xl:inline-block ${
                isDay
                  ? 'border-emerald-500/35 bg-emerald-50 text-emerald-800'
                  : 'border-sky-500/30 bg-sky-500/10 text-sky-300'
              }`}
            >
              كلية بنها-ووهان للدراسات العليا (فرع العبور) — قسم الجيوماتكس (نظم المعلومات الجغرافية والاستشعار عن بُعد)
            </span>
          </div>
          <div
            className={`font-mono-tabular mt-0.5 flex items-center gap-2 text-[10px] ${
              isDay ? 'text-slate-500' : 'text-slate-400'
            }`}
          >
            <span className="flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
              60 FPS WEBGL
            </span>
            <span className="opacity-40">|</span>
            <span className="truncate font-semibold text-blue-700 dark:text-sky-300 max-w-[440px]">
              {activeCoordsLabel}
            </span>
          </div>
        </div>
      </div>

      {/* 4-Stage Pipeline Workspace Switcher Tabs */}
      <div
        className={`flex flex-wrap items-center gap-1 rounded-lg border p-1 ${
          isDay
            ? 'border-slate-200 bg-slate-100/90'
            : 'border-slate-800 bg-slate-900/75'
        }`}
      >
        {WORKSPACE_TABS.map((tab) => {
          const active = activeWorkspace === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => onSwitchWorkspace(tab.id)}
              title={`${tab.shortTitle} — ${tab.arabicLabel}`}
              className={`font-mono-tabular flex items-center gap-1 rounded-md px-2 py-1 text-[10.5px] font-semibold tracking-wide transition ${
                active
                  ? isDay
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'border border-sky-400/60 bg-sky-500/20 text-sky-200 shadow-[0_0_16px_rgba(56,189,248,0.2)]'
                  : isDay
                    ? 'text-slate-600 hover:bg-white hover:text-slate-900'
                    : 'border border-transparent text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
              }`}
            >
              <span className={active ? (isDay ? 'text-blue-100' : 'text-sky-300') : 'opacity-65'}>
                {ICONS[tab.id]}
              </span>
              <span className="opacity-65">{tab.code} //</span>
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Right Utility Bar: Story Mode, Docs Modal, Theme Toggle, Audio & Hide HUD */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          onClick={onToggleStoryMode}
          className={`font-mono-tabular flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px] font-semibold transition ${
            storyMode
              ? isDay
                ? 'border-emerald-500 bg-emerald-600 text-white shadow-sm'
                : 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
              : isDay
                ? 'border-slate-300 bg-white text-slate-700 hover:border-blue-400 hover:text-blue-700'
                : 'border-slate-800 bg-slate-900/80 text-slate-300 hover:text-white'
          }`}
        >
          <Presentation className="h-3.5 w-3.5" />
          <span className="hidden md:inline">STORY MODE</span>
        </button>

        <button
          onClick={onOpenDocs}
          title="Documentation & Project Guide (التوثيق ودليل المشروع)"
          className={`font-mono-tabular flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px] font-semibold transition ${
            isDay
              ? 'border-slate-300 bg-white text-slate-700 hover:border-blue-400 hover:text-blue-700'
              : 'border-slate-800 bg-slate-900/80 text-slate-300 hover:border-sky-500/50 hover:text-sky-200'
          }`}
        >
          <BookOpen className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
          <span className="hidden lg:inline">SYSTEM GUIDE</span>
        </button>

        <button
          onClick={onToggleTheme}
          title="Switch Daylight / Night Studio Theme"
          className={`font-mono-tabular flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-[11px] font-semibold transition ${
            isDay
              ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
              : 'border-slate-700 bg-slate-900 text-sky-300 hover:bg-slate-800'
          }`}
        >
          {isDay ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          <span className="hidden sm:inline">{isDay ? 'DAY' : 'NIGHT'}</span>
        </button>

        {/* Audio Toggle + Volume */}
        <div
          className={`flex items-center gap-1.5 rounded-md border px-2 py-1 ${
            isDay
              ? 'border-slate-300 bg-white text-slate-700'
              : 'border-slate-800 bg-slate-900/80 text-slate-300'
          }`}
        >
          <button
            onClick={onToggleSound}
            title="Toggle Studio Harmonic Audio"
            className={`flex items-center gap-1 text-[11px] font-medium ${
              soundEnabled ? 'text-blue-600 dark:text-sky-300' : 'opacity-65'
            }`}
          >
            {soundEnabled ? (
              <Volume2 className="h-3.5 w-3.5" />
            ) : (
              <VolumeX className="h-3.5 w-3.5" />
            )}
          </button>
          {soundEnabled && (
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={soundVolume}
              onChange={(e) => onChangeSoundVolume(Number(e.target.value))}
              className="h-1 w-12 cursor-pointer accent-blue-600"
            />
          )}
        </div>

        <button
          onClick={onToggleHud}
          className={`font-mono-tabular flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition ${
            isDay
              ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
              : 'border-slate-800 bg-slate-900/80 text-slate-300 hover:text-white'
          }`}
        >
          <EyeOff className="h-3.5 w-3.5 opacity-70" />
          <span className="hidden xl:inline">HIDE HUD</span>
        </button>
      </div>
    </nav>
  );
};
