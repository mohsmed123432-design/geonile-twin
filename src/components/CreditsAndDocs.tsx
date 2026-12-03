import React from 'react';
import {
  ArrowRight,
  Award,
  BookOpen,
  Compass,
  Cpu,
  Globe,
  Layers,
  Satellite,
  X,
} from 'lucide-react';
import type { ThemeMode } from '../types/workspace';

export const CreditsFooterBar: React.FC<{
  theme: ThemeMode;
  onOpenDocs: () => void;
}> = ({ theme, onOpenDocs }) => {
  const isDay = theme === 'day';
  return (
    <footer
      className={`z-30 flex flex-wrap items-center justify-between gap-2 border-t px-4 py-1.5 text-[11px] backdrop-blur-md transition-colors ${
        isDay
          ? 'border-slate-300/80 bg-white/90 text-slate-700'
          : 'border-slate-800/90 bg-slate-950/92 text-slate-300'
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`font-mono-tabular flex items-center gap-1.5 text-[10px] font-bold tracking-wider ${
            isDay ? 'text-blue-700' : 'text-sky-400'
          }`}
        >
          <Award className="h-3.5 w-3.5" />
          ACADEMIC &amp; ENGINEERING CREDITS:
        </span>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
          <span
            className={`rounded border px-2 py-0.5 ${
              isDay
                ? 'border-blue-200 bg-blue-50 text-slate-900'
                : 'border-sky-500/30 bg-sky-500/10 text-slate-100'
            }`}
          >
            Eng. Mohamed Abbas <span className="font-arabic text-blue-600 dark:text-sky-300">(م. محمد عباس)</span>
          </span>
          <span className="text-slate-400">•</span>
          <span
            className={`rounded border px-2 py-0.5 ${
              isDay
                ? 'border-emerald-200 bg-emerald-50 text-slate-900'
                : 'border-emerald-500/30 bg-emerald-500/10 text-slate-100'
            }`}
          >
            Eng. Ibrahim Youssef <span className="font-arabic text-emerald-700 dark:text-emerald-300">(م. إبراهيم يوسف)</span>
          </span>
          <span className="text-slate-400">•</span>
          <span
            className={`rounded border px-2 py-0.5 ${
              isDay
                ? 'border-teal-200 bg-teal-50 text-slate-900'
                : 'border-teal-500/30 bg-teal-500/10 text-slate-100'
            }`}
          >
            Dr. Abeer Hegazy <span className="font-arabic text-teal-700 dark:text-teal-300">(د. عبير حجازي)</span>
          </span>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <span className="font-mono-tabular hidden text-[10px] text-slate-500 md:inline">
          CRS: WGS-84 (EPSG:4326) &amp; UTM 36N (EPSG:32636)
        </span>
        <button
          onClick={onOpenDocs}
          className={`font-mono-tabular flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold transition ${
            isDay
              ? 'bg-blue-600/10 text-blue-700 hover:bg-blue-600/20'
              : 'bg-sky-500/15 text-sky-300 hover:bg-sky-500/25'
          }`}
        >
          <BookOpen className="h-3 w-3" />
          GUIDE
        </button>
      </div>
    </footer>
  );
};

export const DocumentationModal: React.FC<{
  open: boolean;
  onClose: () => void;
  theme: ThemeMode;
}> = ({ open, onClose, theme }) => {
  if (!open) return null;
  const isDay = theme === 'day';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <div
        className={`relative max-h-[88vh] w-full max-w-4xl overflow-y-auto rounded-xl border p-6 shadow-2xl ${
          isDay
            ? 'border-slate-300 bg-white text-slate-900'
            : 'border-slate-700 bg-slate-950 text-slate-100'
        }`}
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-300/60 pb-4 dark:border-slate-800">
          <div>
            <div className="font-mono-tabular text-xs font-bold tracking-widest text-blue-600 dark:text-sky-400">
              GEONILE TWIN // TECHNICAL DOCUMENTATION &amp; ARCHITECTURE
            </div>
            <h2 className="mt-1 text-xl font-bold">
              Integrated Geomatics &amp; GeoAI Platform{' '}
              <span dir="rtl" className="font-arabic text-base font-bold text-emerald-600 dark:text-emerald-400">
                — التوثيق ودليل المشروع
              </span>
            </h2>
          </div>
          <button
            onClick={onClose}
            className={`rounded-lg border p-2 transition ${
              isDay
                ? 'border-slate-200 bg-slate-100 text-slate-600 hover:bg-slate-200'
                : 'border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Distinguished Academic & Engineering Credits */}
        <section className="mt-5">
          <div className="font-mono-tabular mb-2.5 flex items-center gap-2 text-xs font-bold tracking-wider text-blue-600 dark:text-sky-400">
            <Award className="h-4 w-4" />
            PROJECT LEADERSHIP &amp; ENGINEERING TEAM
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            {[
              {
                en: 'Eng. Mohamed Abbas',
                ar: 'م. محمد عباس',
                role: 'Geomatics Systems & GeoAI Lead',
                accent: 'border-blue-500/40 bg-blue-500/8',
              },
              {
                en: 'Eng. Ibrahim Youssef',
                ar: 'م. إبراهيم يوسف',
                role: '3D Digital Twin & LiDAR Engineering',
                accent: 'border-emerald-500/40 bg-emerald-500/8',
              },
              {
                en: 'Dr. Abeer Hegazy',
                ar: 'د. عبير حجازي',
                role: 'Academic Supervision & Remote Sensing Advisor',
                accent: 'border-teal-500/40 bg-teal-500/8',
              },
            ].map((person) => (
              <div
                key={person.en}
                className={`rounded-lg border p-3.5 ${person.accent}`}
              >
                <div className="text-sm font-bold">{person.en}</div>
                <div dir="rtl" className="font-arabic text-sm font-bold text-blue-600 dark:text-sky-300">
                  {person.ar}
                </div>
                <div className="mt-1 text-xs opacity-75">{person.role}</div>
              </div>
            ))}
          </div>
        </section>

        {/* 4-Stage Connected Geomatics Data Pipeline */}
        <section className="mt-6">
          <div className="font-mono-tabular mb-2.5 text-xs font-bold tracking-wider text-emerald-600 dark:text-emerald-400">
            4-STAGE CONNECTED GEOMATICS DATA PIPELINE (GIZA / NILE CORRIDOR)
          </div>
          <div className="grid gap-2.5 md:grid-cols-4">
            {[
              {
                step: '01',
                title: 'Orbital Acquisition',
                ar: 'الرصد الفضائي المداري',
                icon: <Satellite className="h-4 w-4 text-blue-600 dark:text-sky-400" />,
                desc: 'SGP4 propagation for Sentinel-1A SAR, Sentinel-2A MSI, Landsat 9, EgyptSat-A & Nilesat-301.',
              },
              {
                step: '02',
                title: 'Multi-Sensor & AI4EO',
                ar: 'الاستشعار والذكاء الاصطناعي',
                icon: <Cpu className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />,
                desc: '1024px multi-band spectral analytics (RGB, CIR, NDVI, NDWI, LST °C, SAR VV, InSAR & ViT LULC).',
              },
              {
                step: '03',
                title: 'Airborne 3D LiDAR',
                ar: 'المسح الليزري والسحابة النقطية',
                icon: <Layers className="h-4 w-4 text-teal-600 dark:text-teal-400" />,
                desc: '220,000+ multi-return points with ASPRS classification, Bare-Earth DTM extraction & 2D profile slicing.',
              },
              {
                step: '04',
                title: '3D Digital Twin & GIS',
                ar: 'التوأم الرقمي المتكامل',
                icon: <Globe className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />,
                desc: 'LoD2 buildings, flood surge simulation, dynamic solar shadows, 3D laser survey & 360° viewshed.',
              },
            ].map((stage) => (
              <div
                key={stage.step}
                className={`rounded-lg border p-3 ${
                  isDay ? 'border-slate-200 bg-slate-50' : 'border-slate-800 bg-slate-900/60'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono-tabular text-xs font-bold opacity-60">
                    STAGE {stage.step}
                  </span>
                  {stage.icon}
                </div>
                <div className="mt-1.5 text-xs font-bold">{stage.title}</div>
                <div dir="rtl" className="font-arabic text-[11px] font-bold text-blue-600 dark:text-sky-400">
                  {stage.ar}
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed opacity-80">{stage.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Coordinate Reference Systems & Sensor Specifications */}
        <section className="mt-6 grid gap-4 md:grid-cols-2">
          <div
            className={`rounded-lg border p-4 ${
              isDay ? 'border-slate-200 bg-slate-50' : 'border-slate-800 bg-slate-900/60'
            }`}
          >
            <div className="font-mono-tabular mb-2 flex items-center gap-1.5 text-xs font-bold text-blue-600 dark:text-sky-400">
              <Compass className="h-4 w-4" />
              COORDINATE REFERENCE SYSTEMS (CRS)
            </div>
            <ul className="font-mono-tabular space-y-1.5 text-xs">
              <li>• Primary Geographic CRS: <strong>WGS-84 (EPSG:4326)</strong></li>
              <li>• Projected Metric CRS: <strong>UTM Zone 36N (EPSG:32636)</strong></li>
              <li>• Study Site Origin: <strong>30.0131° N, 31.2089° E (Giza / Cairo)</strong></li>
              <li>• Vertical Datum: <strong>Nile Mean Datum (~18.0m ASL)</strong></li>
            </ul>
          </div>

          <div
            className={`rounded-lg border p-4 ${
              isDay ? 'border-slate-200 bg-slate-50' : 'border-slate-800 bg-slate-900/60'
            }`}
          >
            <div className="font-mono-tabular mb-2 flex items-center gap-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-400">
              <ArrowRight className="h-4 w-4" />
              SENSOR &amp; SURVEY SPECIFICATIONS
            </div>
            <ul className="font-mono-tabular space-y-1.5 text-xs">
              <li>• Sentinel-1A C-SAR: <strong>5.405 GHz • 250km Swath • 29° Off-Nadir</strong></li>
              <li>• Sentinel-2A MSI: <strong>13 Bands (0.49–2.19 µm) • 10m GSD</strong></li>
              <li>• UAV Airborne LiDAR: <strong>532/1064nm • Multi-Return ASPRS</strong></li>
              <li>• City Digital Twin: <strong>LoD2 Buildings • InSAR mm/yr • Solar MWh</strong></li>
            </ul>
          </div>
        </section>
      </div>
    </div>
  );
};
