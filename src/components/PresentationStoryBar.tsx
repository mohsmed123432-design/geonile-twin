import React from 'react';
import { ArrowLeft, ArrowRight, Presentation, X } from 'lucide-react';
import {
  type ThemeMode,
  WORKSPACE_TABS,
  type WorkspaceId,
} from '../types/workspace';

export interface PresentationStoryBarProps {
  activeWorkspace: WorkspaceId;
  onSelectStage: (id: WorkspaceId) => void;
  onClose: () => void;
  theme: ThemeMode;
}

export const PresentationStoryBar: React.FC<PresentationStoryBarProps> = ({
  activeWorkspace,
  onSelectStage,
  onClose,
  theme,
}) => {
  const isDay = theme === 'day';
  const currentIdx = WORKSPACE_TABS.findIndex((t) => t.id === activeWorkspace);
  const current = WORKSPACE_TABS[currentIdx] ?? WORKSPACE_TABS[0];
  const prevTab = currentIdx > 0 ? WORKSPACE_TABS[currentIdx - 1] : null;
  const nextTab =
    currentIdx < WORKSPACE_TABS.length - 1 ? WORKSPACE_TABS[currentIdx + 1] : null;

  return (
    <div
      className={`z-30 border-b px-4 py-2 backdrop-blur-md transition-colors ${
        isDay
          ? 'border-blue-200/80 bg-gradient-to-r from-blue-50/95 via-white/95 to-emerald-50/95 text-slate-900'
          : 'border-sky-900/60 bg-gradient-to-r from-slate-950/95 via-slate-900/95 to-slate-950/95 text-slate-100'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Left: Step Progress Pipeline (1 -> 2 -> 3 -> 4) */}
        <div className="flex items-center gap-2">
          <span
            className={`font-mono-tabular flex items-center gap-1.5 rounded px-2 py-1 text-[10px] font-bold tracking-wider ${
              isDay
                ? 'bg-blue-600 text-white'
                : 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
            }`}
          >
            <Presentation className="h-3 w-3" />
            STORY MODE
          </span>

          <div className="flex items-center gap-1">
            {WORKSPACE_TABS.map((tab, idx) => {
              const active = tab.id === activeWorkspace;
              const done = idx < currentIdx;
              return (
                <React.Fragment key={tab.id}>
                  <button
                    onClick={() => onSelectStage(tab.id)}
                    className={`font-mono-tabular flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold transition ${
                      active
                        ? isDay
                          ? 'bg-blue-600 text-white shadow-sm'
                          : 'bg-sky-500 text-slate-950'
                        : done
                          ? isDay
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                            : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : isDay
                            ? 'bg-slate-200/80 text-slate-600 hover:bg-slate-300/70'
                            : 'bg-slate-800/80 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <span>{tab.stageNum}</span>
                    <span className="hidden lg:inline">{tab.label.split(' ')[0]}</span>
                  </button>
                  {idx < WORKSPACE_TABS.length - 1 && (
                    <span
                      className={`font-mono-tabular text-[10px] ${
                        done
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-400'
                      }`}
                    >
                      ──►
                    </span>
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </div>

        {/* Center: Bilingual Presenter Summary + Data Flow */}
        <div className="flex flex-1 flex-col gap-0.5 px-2 min-w-[260px]">
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="font-bold text-blue-700 dark:text-sky-300">
              {current.shortTitle}
            </span>
            <span className="font-mono-tabular rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.2 text-[9px] font-semibold text-emerald-700 dark:text-emerald-300">
              IN: {current.pipelineInput} → OUT: {current.pipelineOutput}
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-4 text-[11px] opacity-85">
            <span>{current.presenterSummaryEn}</span>
            <span dir="rtl" className="font-arabic font-semibold text-teal-700 dark:text-teal-300">
              {current.presenterSummaryAr}
            </span>
          </div>
        </div>

        {/* Right: Prev / Next Stage Navigation + Close */}
        <div className="flex items-center gap-1.5">
          <button
            disabled={!prevTab}
            onClick={() => prevTab && onSelectStage(prevTab.id)}
            className={`font-arabic flex items-center gap-1 rounded border px-2.5 py-1 text-[11px] font-bold transition disabled:opacity-35 ${
              isDay
                ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                : 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800'
            }`}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            السابق
          </button>

          <button
            disabled={!nextTab}
            onClick={() => nextTab && onSelectStage(nextTab.id)}
            className={`font-arabic flex items-center gap-1 rounded px-3 py-1 text-[11px] font-bold transition disabled:opacity-35 ${
              isDay
                ? 'bg-blue-600 text-white hover:bg-blue-700 shadow-sm'
                : 'bg-sky-500 text-slate-950 hover:bg-sky-400'
            }`}
          >
            المرحلة التالية
            <ArrowRight className="h-3.5 w-3.5" />
          </button>

          <button
            onClick={onClose}
            title="Exit Story Mode"
            className={`rounded border p-1 transition ${
              isDay
                ? 'border-slate-300 text-slate-500 hover:bg-slate-100'
                : 'border-slate-700 text-slate-400 hover:bg-slate-800'
            }`}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
