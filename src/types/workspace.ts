export type ThemeMode = 'day' | 'night';

export type WorkspaceId =
  | 'ORBITAL_COMMAND'
  | 'MULTI_SENSOR_RS'
  | 'LIDAR_LAB'
  | 'DIGITAL_TWIN';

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
    pipelineInput: 'Live SGP4 TLEs & WGS-84 Ephemeris',
    pipelineOutput: 'Optical MSI & C-SAR Swaths over Giza/Nile',
    presenterSummaryEn:
      'Live SGP4 orbital mechanics track Sentinel-1A (SAR) and Sentinel-2A (Optical) capturing multi-sensor swaths over the Giza/Nile corridor.',
    presenterSummaryAr:
      'تتبع مداري حي لقمري Sentinel-1A الراداري و Sentinel-2A البصري أثناء مسح نطاق الجيزة والنيل وتحديد أوقات المرور والاتصال.',
  },
  {
    id: 'MULTI_SENSOR_RS',
    stageNum: 2,
    code: '02',
    label: 'MULTI-SENSOR RS & AI4EO',
    arabicLabel: 'الاستشعار عن بُعد والذكاء الاصطناعي',
    shortTitle: 'Stage 02: Multi-Sensor RS & AI4EO',
    pipelineInput: 'Raw Optical + SAR Swaths from Stage 01',
    pipelineOutput: 'NDVI, LST °C, InSAR Subsidence & AI LULC Maps',
    presenterSummaryEn:
      'Raw orbital swaths are fused into NDVI vegetation, Thermal Heat Island LST, InSAR subsidence fringes, and Vision Transformer LULC segmentation.',
    presenterSummaryAr:
      'معالجة بيانات الأقمار الصناعية لإنتاج خرائط الغطاء النباتي والحرارة السطحية وهبوط التربة بـ InSAR والتصنيف الذكي لاستخدامات الأراضي.',
  },
  {
    id: 'LIDAR_LAB',
    stageNum: 3,
    code: '03',
    label: 'AIRBORNE LiDAR LAB',
    arabicLabel: 'المسح الليزري والسحابة النقطية',
    shortTitle: 'Stage 03: Airborne 3D LiDAR Survey',
    pipelineInput: 'Corridor AOI Mask from Stage 02',
    pipelineOutput: '220K Classified Points, Bare-Earth DTM & DSM',
    presenterSummaryEn:
      'High-density UAV LiDAR scans 220,000+ multi-return points across the same corridor to classify buildings, vegetation, wires, and extract DTM/DSM.',
    presenterSummaryAr:
      'مسح جوي بالليزر عالي الكثافة (٢٢٠ ألف نقطة) لتصنيف المباني والأشجار وخطوط الجهد العالي واستخراج نماذج الارتفاعات DTM و DSM.',
  },
  {
    id: 'DIGITAL_TWIN',
    stageNum: 4,
    code: '04',
    label: '3D DIGITAL TWIN & GIS',
    arabicLabel: 'التوأم الرقمي المتكامل ونظم الـ GIS',
    shortTitle: 'Stage 04: 3D Digital Twin & GIS Fusion',
    pipelineInput: 'Satellite AI + LiDAR DEM/LoD2 from Stages 01–03',
    pipelineOutput: 'Interactive Flood, Solar, Viewshed & Survey Twin',
    presenterSummaryEn:
      'All orbital, GeoAI, LiDAR, and GIS layers fuse into a unified 3D Smart City Digital Twin for flood risk, shadow analysis, and 3D geodetic surveying.',
    presenterSummaryAr:
      'دمج كافة مخرجات الرصد الفضائي والذكاء الاصطناعي والليزر في توأم رقمي ثلاثي الأبعاد لمحاكاة السيول والظلال والمساحة الجيوديسية.',
  },
];
