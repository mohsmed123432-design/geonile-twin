import React from 'react';
import {
  ArrowRight,
  BookOpen,
  Building2,
  Compass,
  Cpu,
  Globe,
  Layers,
  Map as MapIcon,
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
          ? 'border-slate-300/80 bg-white/92 text-slate-700'
          : 'border-slate-800/90 bg-slate-950/92 text-slate-300'
      }`}
    >
      <div className="flex flex-wrap items-center gap-2.5">
        <span
          className={`font-mono-tabular flex items-center gap-1.5 text-[10px] font-bold tracking-wider ${
            isDay ? 'text-blue-700' : 'text-sky-400'
          }`}
        >
          <Building2 className="h-3.5 w-3.5" />
          GEONILE TWIN // Benha University × Wuhan University
        </span>
        <span className="opacity-35">|</span>
        <span
          dir="rtl"
          className="font-arabic text-[11px] font-bold text-emerald-700 dark:text-emerald-300"
        >
          كلية بنها-ووهان للدراسات العليا (فرع العبور) — قسم الجيوماتكس (نظم المعلومات الجغرافية والاستشعار عن بُعد)
        </span>
      </div>

      <div className="flex items-center gap-3">
        <span className="font-mono-tabular hidden text-[10px] opacity-70 md:inline">
          CRS: WGS-84 (EPSG:4326) &amp; Dynamic UTM Zones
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
          SYSTEM GUIDE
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
    <div className="fixed inset-0 z-[100000] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <div
        className={`relative max-h-[88vh] w-full max-w-5xl overflow-y-auto rounded-xl border p-6 shadow-2xl ${
          isDay
            ? 'border-slate-300 bg-white text-slate-900'
            : 'border-slate-700 bg-slate-950 text-slate-100'
        }`}
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-300/60 pb-4 dark:border-slate-800">
          <div>
            <div className="font-mono-tabular text-xs font-bold tracking-widest text-blue-600 dark:text-sky-400">
              GEONILE TWIN // BENHA UNIVERSITY × WUHAN UNIVERSITY
            </div>
            <h2 className="mt-1 text-xl font-bold">
              Integrated Geomatics &amp; GeoAI Platform{' '}
              <span
                dir="rtl"
                className="font-arabic text-base font-bold text-emerald-600 dark:text-emerald-400"
              >
                — التوثيق ودليل المنصة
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

        {/* Institutional Partnership Banner */}
        <div
          className={`mt-5 rounded-lg border p-4 ${
            isDay
              ? 'border-blue-200 bg-blue-50/75 text-slate-800'
              : 'border-sky-500/30 bg-sky-500/10 text-slate-100'
          }`}
        >
          <div
            dir="rtl"
            className="font-arabic text-base font-extrabold text-blue-700 dark:text-sky-300"
          >
            كلية بنها-ووهان للدراسات العليا (فرع العبور) — قسم الجيوماتكس (نظم المعلومات الجغرافية والاستشعار عن بُعد)
          </div>
          <div className="mt-1.5 text-xs leading-relaxed opacity-85">
            Joint Scientific WebGIS &amp; Digital Twin Architecture •{' '}
            <strong>Benha University (Obour Campus)</strong> ×{' '}
            <strong>Wuhan University</strong> — unifying live orbital tracking, real-world AWS
            Terrarium DEM &amp; Esri/NASA/GEE satellite imagery, 220K+ 3D LiDAR analysis, and
            urban Digital Twin simulations for any target site worldwide.
          </div>
        </div>

        {/* 5-Stage Connected Geomatics Data Pipeline */}
        <section className="mt-6">
          <div className="font-mono-tabular mb-2.5 text-xs font-bold tracking-wider text-emerald-600 dark:text-emerald-400">
            5-STAGE UNIFIED GEOMATICS &amp; GLOBAL EO DATA PIPELINE
          </div>
          <div className="grid gap-2.5 md:grid-cols-5">
            {[
              {
                step: '01',
                title: 'Orbital Acquisition',
                ar: 'الرصد الفضائي المداري',
                icon: <Satellite className="h-4 w-4 text-blue-600 dark:text-sky-400" />,
                desc: 'SGP4 propagation for Sentinel-1A SAR, Sentinel-2A MSI, Landsat 9, EgyptSat-A & Nilesat-301 over any AOI.',
              },
              {
                step: '02',
                title: 'Multi-Sensor & AI4EO',
                ar: 'الاستشعار والذكاء الاصطناعي',
                icon: <Cpu className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />,
                desc: 'Real-world DEM + Esri imagery fusion (RGB, CIR, NDVI, NDWI, LST °C, SAR VV, InSAR & LULC) at 2–200 km.',
              },
              {
                step: '03',
                title: 'Airborne 3D LiDAR',
                ar: 'المسح الليزري والسحابة النقطية',
                icon: <Layers className="h-4 w-4 text-teal-600 dark:text-teal-400" />,
                desc: '220,000+ multi-return points anchored to real site elevation, ASPRS filtering, Bare DTM & 2D profile slicer.',
              },
              {
                step: '04',
                title: '3D Digital Twin & GIS',
                ar: 'التوأم الرقمي المتكامل',
                icon: <Globe className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />,
                desc: 'Real topography LoD2 twin, flood surge simulator, dynamic solar shadows, 3D laser survey & 360° viewshed.',
              },
              {
                step: '05',
                title: 'Global EO & GIS Lab',
                ar: 'مختبر الرصد العالمي الحي',
                icon: <MapIcon className="h-4 w-4 text-amber-600 dark:text-amber-400" />,
                desc: 'MapLibre 3D DEM, Esri/Sentinel-2, NASA GIBS daily layers, Google Earth Engine XYZ & Open-Meteo telemetry.',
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
                <div
                  dir="rtl"
                  className="font-arabic text-[11px] font-bold text-blue-600 dark:text-sky-400"
                >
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
              <li>
                • Primary Geographic CRS: <strong>WGS-84 (EPSG:4326)</strong>
              </li>
              <li>
                • Projected Metric CRS: <strong>Dynamic UTM Zone (EPSG:32636 for Egypt)</strong>
              </li>
              <li>
                • Default Hub Origin: <strong>30.243596° N, 31.457825° E (BWCP Obour Campus)</strong>
              </li>
              <li>
                • Global Elevation Source: <strong>AWS Terrarium DEM + Open-Meteo</strong>
              </li>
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
              <li>
                • Sentinel-1A C-SAR: <strong>5.405 GHz • 250km Swath • 29° Off-Nadir</strong>
              </li>
              <li>
                • Sentinel-2A MSI &amp; GEE: <strong>13 Bands (0.49–2.19 µm) • 10m GSD</strong>
              </li>
              <li>
                • UAV Airborne LiDAR: <strong>532/1064nm • Multi-Return ASPRS</strong>
              </li>
              <li>
                • Configurable AOI Extent: <strong>2 km – 200 km Dynamic Analysis Window</strong>
              </li>
            </ul>
          </div>
        </section>
      </div>
    </div>
  );
};
