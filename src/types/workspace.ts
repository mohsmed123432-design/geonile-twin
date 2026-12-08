import { latLonToUtm } from '../lib/geodesy';

export type ThemeMode = 'day' | 'night';

export type WorkspaceId =
  | 'ORBITAL_COMMAND'
  | 'MULTI_SENSOR_RS'
  | 'LIDAR_LAB'
  | 'DIGITAL_TWIN'
  | 'GLOBAL_EO_LAB';

export type TargetUpdateSource = WorkspaceId | 'SEARCH' | 'BOOKMARK' | 'DEFAULT';

export interface ActiveTarget {
  name: string;
  arabicName?: string;
  labelAr: string;
  labelEn: string;
  lat: number;
  lon: number;
  utmZone: number;
  utmHemisphere: 'N' | 'S';
  easting: number;
  northing: number;
  elevationM: number | null;
  extentKm: number;
  revisionId: number;
  updatedFromStage: TargetUpdateSource;
  zoom: number;
  pitch: number;
  bearing: number;
  altKm: number;
}

/** Alias kept for backward compatibility across modules */
export type ActiveLocation = ActiveTarget;

let globalRevisionSeq = 1;

export function createActiveTarget(input: {
  lat: number;
  lon: number;
  name: string;
  arabicName?: string;
  extentKm?: number;
  elevationM?: number | null;
  revisionId?: number;
  updatedFromStage?: TargetUpdateSource;
  zoom?: number;
  pitch?: number;
  bearing?: number;
  altKm?: number;
}): ActiveTarget {
  const utm = latLonToUtm(input.lat, input.lon);
  const labelEn = input.name;
  const labelAr = input.arabicName || input.name;
  const revisionId = input.revisionId ?? ++globalRevisionSeq;
  return {
    name: input.name,
    arabicName: input.arabicName,
    labelAr,
    labelEn,
    lat: input.lat,
    lon: input.lon,
    utmZone: utm.zone,
    utmHemisphere: utm.hemisphere,
    easting: Math.round(utm.easting),
    northing: Math.round(utm.northing),
    elevationM: input.elevationM ?? null,
    extentKm: input.extentKm ?? 2,
    revisionId,
    updatedFromStage: input.updatedFromStage ?? 'DEFAULT',
    zoom: input.zoom ?? 16,
    pitch: input.pitch ?? 52,
    bearing: input.bearing ?? 0,
    altKm:
      input.altKm ??
      (input.elevationM !== undefined && input.elevationM !== null
        ? Math.max(0.01, input.elevationM / 1000)
        : 0.08),
  };
}

export const DEFAULT_ACTIVE_LOCATION: ActiveTarget = createActiveTarget({
  name: 'BWCP Obour Campus',
  arabicName: 'كلية بنها-ووهان للدراسات العليا (فرع العبور)',
  lat: 30.243596,
  lon: 31.457825,
  extentKm: 0.5,
  elevationM: 88,
  updatedFromStage: 'DEFAULT',
  zoom: 18,
  pitch: 55,
  bearing: -15,
  altKm: 0.088,
});

export const DEFAULT_ACTIVE_TARGET = DEFAULT_ACTIVE_LOCATION;

export interface WorkspaceTab {
  id: WorkspaceId;
  stageNum: number;
  code: string;
  label: string;
  arabicLabel: string;
  shortTitle: string;
  pipelineInput: string;
  pipelineOutput: string;
  presenterSummaryEn: string;
  presenterSummaryAr: string;
}

export const WORKSPACE_TABS: WorkspaceTab[] = [
  {
    id: 'ORBITAL_COMMAND',
    stageNum: 1,
    code: '01',
    label: 'ORBITAL ACQUISITION',
    arabicLabel: 'الرصد الفضائي المداري',
    shortTitle: 'Stage 01: Orbital Data Acquisition',
    pipelineInput: 'Live SGP4 TLEs & Active Target AOI',
    pipelineOutput: 'Optical MSI & C-SAR Swaths over Active AOI',
    presenterSummaryEn:
      'Live SGP4 orbital mechanics track Sentinel-1A (SAR) and Sentinel-2A (Optical) capturing multi-sensor swaths centered on the active target AOI.',
    presenterSummaryAr:
      'تتبع مداري حي لقمري Sentinel-1A الراداري و Sentinel-2A البصري أثناء مسح نطاق الموقع المختار وتحديد أوقات المرور والاتصال.',
  },
  {
    id: 'MULTI_SENSOR_RS',
    stageNum: 2,
    code: '02',
    label: 'MULTI-SENSOR RS & AI4EO',
    arabicLabel: 'الاستشعار عن بُعد والذكاء الاصطناعي',
    shortTitle: 'Stage 02: Multi-Sensor RS & AI4EO',
    pipelineInput: 'Real DEM + Satellite Swaths from Stage 01',
    pipelineOutput: 'Optical, NDVI, LST °C, SAR & InSAR Analytics',
    presenterSummaryEn:
      'Real AWS Terrarium DEM and Esri imagery fuse into NDVI vegetation, Thermal LST, SAR backscatter, InSAR fringes & LULC over any chosen extent (2–200 km).',
    presenterSummaryAr:
      'دمج بيانات الارتفاعات والأقمار الصناعية لإنتاج خرائط الغطاء النباتي والحرارة السطحية والرادار و InSAR لأي موقع ومساحة يتم اختيارها.',
  },
  {
    id: 'LIDAR_LAB',
    stageNum: 3,
    code: '03',
    label: 'AIRBORNE LiDAR LAB',
    arabicLabel: 'المسح الليزري والسحابة النقطية',
    shortTitle: 'Stage 03: Airborne 3D LiDAR Survey',
    pipelineInput: 'Real Site Topography & Extent from Stage 02',
    pipelineOutput: '220K Classified Points, Bare-Earth DTM & DSM',
    presenterSummaryEn:
      'High-density 220,000+ point LiDAR cloud sampled over the real elevation surface of the selected target to classify structures, canopies & extract DTM/DSM.',
    presenterSummaryAr:
      'سحابة نقطية ليزرية (٢٢٠ ألف نقطة) مبنية على تضاريس الارتفاع الحقيقية للموقع المختار لتصنيف المباني والأشجار واستخراج DTM و DSM.',
  },
  {
    id: 'DIGITAL_TWIN',
    stageNum: 4,
    code: '04',
    label: '3D DIGITAL TWIN & GIS',
    arabicLabel: 'التوأم الرقمي المتكامل ونظم الـ GIS',
    shortTitle: 'Stage 04: 3D Digital Twin & GIS Fusion',
    pipelineInput: 'Satellite AI + Real LiDAR DEM from Stages 01–03',
    pipelineOutput: 'Interactive Flood, Solar, Viewshed & Survey Twin',
    presenterSummaryEn:
      'All orbital, GeoAI, real topography, and GIS layers fuse into a unified 3D Digital Twin for flood risk, real solar shadow analysis, and 3D geodetic surveying.',
    presenterSummaryAr:
      'دمج كافة مخرجات الرصد الفضائي والتضاريس الحقيقية في توأم رقمي ثلاثي الأبعاد لمحاكاة السيول والظلال والمساحة الجيوديسية.',
  },
  {
    id: 'GLOBAL_EO_LAB',
    stageNum: 5,
    code: '05',
    label: 'GLOBAL EO & GIS LAB',
    arabicLabel: 'مختبر الرصد الفضائي العالمي والـ GIS',
    shortTitle: 'Stage 05: Live Global EO, NASA GIBS & GEE Lab',
    pipelineInput: 'Global MapLibre 3D Terrain & Strategic Bookmarks',
    pipelineOutput: 'Live NASA GIBS, GEE XYZ & Open-Meteo Telemetry',
    presenterSummaryEn:
      'Live MapLibre 3D Terrain engine fusing Esri Optical, Sentinel-2, NASA GIBS daily imagery, Google Earth Engine XYZ layers & real-time Open-Meteo telemetry anywhere on Earth.',
    presenterSummaryAr:
      'منصة WebGIS ثلاثية الأبعاد تغطي كافة أنحاء مصر والعالم ببيانات NASA GIBS اليومية و Google Earth Engine ومؤشرات الطقس والتربة الحية.',
  },
];
