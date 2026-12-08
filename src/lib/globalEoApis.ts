import { formatLatLon, latLonToUtm, type UtmCoord } from './geodesy';

export type BasemapId = 'ESRI_OPTICAL' | 'SENTINEL2_CLOUDLESS';

export type GibsLayerId =
  | 'NONE'
  | 'VIIRS_TRUE_COLOR'
  | 'MODIS_SWIR_721'
  | 'MODIS_LST_DAY';

export interface GibsLayerSpec {
  id: GibsLayerId;
  name: string;
  arabicName: string;
  layerCode: string;
  matrixSet: string;
  ext: 'jpg' | 'png';
  maxzoom: number;
  description: string;
}

export const GIBS_LAYERS: GibsLayerSpec[] = [
  {
    id: 'VIIRS_TRUE_COLOR',
    name: 'NASA VIIRS SNPP (Daily True Color)',
    arabicName: 'صورة فيرس الحقيقية اليومية',
    layerCode: 'VIIRS_SNPP_CorrectedReflectance_TrueColor',
    matrixSet: 'GoogleMapsCompatible_Level9',
    ext: 'jpg',
    maxzoom: 9,
    description: 'Suomi-NPP VIIRS 375m daily global true-color reflectance.',
  },
  {
    id: 'MODIS_SWIR_721',
    name: 'NASA MODIS Terra Bands 7-2-1 (SWIR)',
    arabicName: 'نطاقات MODIS الزراعية والمائية',
    layerCode: 'MODIS_Terra_CorrectedReflectance_Bands721',
    matrixSet: 'GoogleMapsCompatible_Level9',
    ext: 'jpg',
    maxzoom: 9,
    description:
      'False color SWIR (Bands 7-2-1): bright green crops, deep blue water, arid contrast.',
  },
  {
    id: 'MODIS_LST_DAY',
    name: 'NASA MODIS Land Surface Temp (LST)',
    arabicName: 'حرارة سطح الأرض الحرارية (LST)',
    layerCode: 'MODIS_Terra_Land_Surface_Temp_Day',
    matrixSet: 'GoogleMapsCompatible_Level7',
    ext: 'png',
    maxzoom: 7,
    description: 'Daytime Thermal Infrared Land Surface Temperature (°C / Kelvin).',
  },
];

export interface SpatialBookmark {
  id: string;
  titleAr: string;
  titleEn: string;
  lat: number;
  lon: number;
  zoom: number;
  pitch: number;
  bearing?: number;
  defaultExtentKm?: number;
  descriptionAr: string;
  descriptionEn: string;
}

export const STRATEGIC_BOOKMARKS: SpatialBookmark[] = [
  {
    id: 'bwcp-obour',
    titleAr: 'حرم جامعة بنها بالعبور — كلية بنها-ووهان للدراسات العليا',
    titleEn: 'BWCP Obour Campus (Benha × Wuhan)',
    lat: 30.243596,
    lon: 31.457825,
    zoom: 18,
    pitch: 55,
    bearing: -15,
    defaultExtentKm: 0.5,
    descriptionAr:
      'المقر الرئيسي لكلية بنها-ووهان للدراسات العليا وقسم الجيوماتكس بمدينة العبور — لقطة معمارية دقيقة للحرم الجامعي.',
    descriptionEn:
      'Benha-Wuhan College of Postgraduate Studies (Obour Campus) — Exact campus architecture & Geomatics Hub.',
  },
  {
    id: 'benha-qalyubia',
    titleAr: 'جامعة بنها ومحيط القليوبية الزراعي',
    titleEn: 'Benha & Qalyubia Agro-Zone',
    lat: 30.466,
    lon: 31.1848,
    zoom: 15,
    pitch: 52,
    bearing: 12,
    defaultExtentKm: 2,
    descriptionAr:
      'مراقبة الزحف العمراني على الأراضي الزراعية الخصبة ومؤشرات الرطوبة والنمو النباتي بمحافظة القليوبية.',
    descriptionEn:
      'Monitoring fertile agricultural corridor dynamics, crop health & peri-urban growth around Benha University.',
  },
  {
    id: 'nile-delta-barrage',
    titleAr: 'دلتا النيل والقناطر الخيرية',
    titleEn: 'Nile Delta Water & NDVI Security',
    lat: 30.1866,
    lon: 31.1364,
    zoom: 12,
    pitch: 45,
    bearing: 0,
    defaultExtentKm: 16,
    descriptionAr:
      'نقطة تفرع فرعي رشيد ودمياط — مؤشر الأمن المائي والغطاء النباتي وتغيرات حرارة السطح بالدلتا.',
    descriptionEn:
      'Delta Barrages bifurcation of Rosetta & Damietta branches — hydrological security & NDVI vegetation monitoring.',
  },
  {
    id: 'toshka-reclamation',
    titleAr: 'مشروعات التوسع الزراعي — توشكى والدلتا الجديدة',
    titleEn: 'Mega Reclamation (Toshka Pivot Farms)',
    lat: 22.866,
    lon: 31.55,
    zoom: 10.5,
    pitch: 40,
    bearing: -10,
    defaultExtentKm: 50,
    descriptionAr:
      'رصد دوائر الاستصلاح الزراعي المحوري في جنوب مصر ومراقبة كفاءة الري والتبخر النتحي بالاستشعار عن بُعد.',
    descriptionEn:
      'Southern Egypt desert reclamation center-pivot agriculture tracked via multi-temporal EO & evapotranspiration.',
  },
  {
    id: 'wuhan-partner',
    titleAr: 'جامعة ووهان الشريكة بالصين',
    titleEn: 'Wuhan University Partner Campus (LIESMARS)',
    lat: 30.5365,
    lon: 114.3643,
    zoom: 15.5,
    pitch: 55,
    bearing: 25,
    defaultExtentKm: 2,
    descriptionAr:
      'جامعة ووهان بالصين — الشريك الأكاديمي الدولي الرائد عالمياً في علوم الجيوماتكس والاستشعار عن بُعد.',
    descriptionEn:
      'Wuhan University, China — International academic partner in Geomatics, Photogrammetry & Remote Sensing.',
  },
];

export interface GeeLayerConfig {
  id: string;
  name: string;
  url: string;
}

const GEE_STORAGE_KEY = 'geonile_twin_gee_layers_v1';

export function loadSavedGeeLayers(): GeeLayerConfig[] {
  try {
    const raw = localStorage.getItem(GEE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveGeeLayers(list: GeeLayerConfig[]): void {
  try {
    localStorage.setItem(GEE_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Ignore quota errors
  }
}

export function computeExtentKmFromZoom(lat: number, zoom: number): number {
  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const metersPerPx = (156543.03392 * cosLat) / Math.pow(2, zoom);
  const rawKm = (metersPerPx * 460) / 1000;
  if (zoom >= 16.5 || rawKm <= 0.72) return 0.5;
  if (rawKm <= 1.45) return 1;
  if (rawKm <= 3.3) return 2;
  if (rawKm <= 9.0) return 5;
  if (rawKm <= 28.0) return 16;
  return 50;
}

export function buildGibsTileUrl(spec: GibsLayerSpec, dateStr: string): string {
  return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${spec.layerCode}/default/${dateStr}/${spec.matrixSet}/{z}/{y}/{x}.${spec.ext}`;
}

export function formatIsoDateOffset(daysAgo: number, baseMs = Date.now()): string {
  const d = new Date(baseMs - daysAgo * 86400_000);
  return d.toISOString().slice(0, 10);
}

export async function resolveAvailableGibsDate(
  spec: GibsLayerSpec,
  preferredDateStr: string
): Promise<{ dateStr: string; autoAdjusted: boolean }> {
  const baseMs = new Date(`${preferredDateStr}T12:00:00Z`).getTime();
  const offsets = [0, 2, 4, 7, 14, 28, 45];

  for (const off of offsets) {
    const candidate = formatIsoDateOffset(off, baseMs);
    const probeUrl = buildGibsTileUrl(spec, candidate)
      .replace('{z}', '4')
      .replace('{y}', '6')
      .replace('{x}', '9');
    try {
      const res = await fetch(probeUrl, { method: 'HEAD' });
      if (res.ok) {
        return { dateStr: candidate, autoAdjusted: off > 0 };
      }
    } catch {
      // Continue probing
    }
  }
  return { dateStr: preferredDateStr, autoAdjusted: false };
}

export interface PointTelemetryReport {
  lat: number;
  lon: number;
  wgs84Text: string;
  utm: UtmCoord;
  locationName: string;
  elevationM: number | null;
  elevationSource: string;
  temperatureC: number | null;
  windSpeedKmh: number | null;
  solarRadiationWm2: number | null;
  soilTempC: number | null;
  soilMoistureM3: number | null;
  et0Daily: Array<{ date: string; mm: number }>;
  fetchedAtIso: string;
}

export async function reverseGeocodeAndElev(
  lat: number,
  lon: number
): Promise<{
  locationName: string;
  elevationM: number | null;
  elevationSource: string;
}> {
  const elevPromise = fetch(
    `https://api.open-meteo.com/v1/elevation?latitude=${lat.toFixed(5)}&longitude=${lon.toFixed(5)}`
  )
    .then((r) => (r.ok ? r.json() : null))
    .then(async (data) => {
      if (data && Array.isArray(data.elevation) && typeof data.elevation[0] === 'number') {
        return { val: data.elevation[0] as number, src: 'Open-Meteo DEM' };
      }
      const fb = await fetch(
        `https://api.open-elevation.com/api/v1/lookup?locations=${lat.toFixed(5)},${lon.toFixed(5)}`
      );
      if (fb.ok) {
        const fbJson = await fb.json();
        const el = fbJson?.results?.[0]?.elevation;
        if (typeof el === 'number') return { val: el, src: 'Open-Elevation' };
      }
      return { val: null, src: 'Unavailable' };
    })
    .catch(() => ({ val: null, src: 'Unavailable' }));

  const geoPromise = fetch(
    `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat.toFixed(
      5
    )}&lon=${lon.toFixed(5)}&accept-language=en,ar`
  )
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);

  const [elevRes, geoRes] = await Promise.allSettled([elevPromise, geoPromise]);
  const eVal = elevRes.status === 'fulfilled' ? elevRes.value : { val: null, src: 'Unavailable' };
  const gJson = geoRes.status === 'fulfilled' ? geoRes.value : null;

  const addr = gJson?.address;
  const placeParts = [
    addr?.city || addr?.town || addr?.village || addr?.suburb || addr?.state_district,
    addr?.state || addr?.governorate,
    addr?.country,
  ].filter(Boolean);
  const locationName =
    placeParts.length > 0
      ? placeParts.join(' • ')
      : gJson?.display_name?.split(',').slice(0, 3).join(' • ') ||
        `${lat.toFixed(3)}°, ${lon.toFixed(3)}°`;

  return {
    locationName,
    elevationM: eVal.val,
    elevationSource: eVal.src,
  };
}

export async function fetchPointTelemetry(
  lat: number,
  lon: number
): Promise<PointTelemetryReport> {
  const utm = latLonToUtm(lat, lon);
  const wgs84Text = formatLatLon(lat, lon);

  const weatherPromise = fetch(
    `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(5)}&longitude=${lon.toFixed(
      5
    )}&current=temperature_2m,wind_speed_10m,shortwave_radiation,soil_temperature_0cm,soil_moisture_0_to_1cm&daily=et0_fao_evapotranspiration&timezone=auto`
  ).then((r) => (r.ok ? r.json() : null));

  const [weatherRes, geoElevRes] = await Promise.allSettled([
    weatherPromise,
    reverseGeocodeAndElev(lat, lon),
  ]);

  const wJson = weatherRes.status === 'fulfilled' ? weatherRes.value : null;
  const geoElev =
    geoElevRes.status === 'fulfilled'
      ? geoElevRes.value
      : { locationName: 'Global Location', elevationM: null, elevationSource: 'Unavailable' };

  const cur = wJson?.current;
  const dailyTimes: string[] = wJson?.daily?.time ?? [];
  const dailyEt0: number[] = wJson?.daily?.et0_fao_evapotranspiration ?? [];
  const et0Daily = dailyTimes.slice(0, 7).map((d, i) => ({
    date: d.slice(5),
    mm: typeof dailyEt0[i] === 'number' ? dailyEt0[i] : 0,
  }));

  return {
    lat,
    lon,
    wgs84Text,
    utm,
    locationName: geoElev.locationName,
    elevationM: geoElev.elevationM,
    elevationSource: geoElev.elevationSource,
    temperatureC: typeof cur?.temperature_2m === 'number' ? cur.temperature_2m : null,
    windSpeedKmh: typeof cur?.wind_speed_10m === 'number' ? cur.wind_speed_10m : null,
    solarRadiationWm2:
      typeof cur?.shortwave_radiation === 'number' ? cur.shortwave_radiation : null,
    soilTempC:
      typeof cur?.soil_temperature_0cm === 'number' ? cur.soil_temperature_0cm : null,
    soilMoistureM3:
      typeof cur?.soil_moisture_0_to_1cm === 'number' ? cur.soil_moisture_0_to_1cm : null,
    et0Daily,
    fetchedAtIso: new Date().toISOString().slice(11, 19),
  };
}

export interface SearchPlaceResult {
  name: string;
  subtitle: string;
  category: string;
  lat: number;
  lon: number;
  zoom?: number;
  defaultExtentKm?: number;
}

const LOCAL_LANDMARKS: SearchPlaceResult[] = [
  {
    name: 'كلية بنها-ووهان للدراسات العليا — فرع العبور (BWCP)',
    subtitle: 'جامعة بنها × جامعة ووهان • مدينة العبور، القليوبية، مصر',
    category: 'University Campus',
    lat: 30.243596,
    lon: 31.457825,
    zoom: 18,
    defaultExtentKm: 0.5,
  },
  {
    name: 'Benha University Main Campus (جامعة بنها)',
    subtitle: 'Benha, Qalyubia Governorate, Egypt',
    category: 'University',
    lat: 30.466,
    lon: 31.1848,
    zoom: 15,
    defaultExtentKm: 2,
  },
  {
    name: 'Wuhan University Partner Campus (جامعة ووهان)',
    subtitle: 'LIESMARS • Wuhan, Hubei, China',
    category: 'Partner University',
    lat: 30.5365,
    lon: 114.3643,
    zoom: 15.5,
    defaultExtentKm: 2,
  },
  {
    name: 'El-Qanater El-Khayreya / Nile Delta Barrages (القناطر الخيرية)',
    subtitle: 'Qalyubia • Rosetta & Damietta Bifurcation, Egypt',
    category: 'Hydrology',
    lat: 30.1866,
    lon: 31.1364,
    zoom: 13.5,
  },
  {
    name: 'New Administrative Capital (العاصمة الإدارية الجديدة)',
    subtitle: 'Cairo Governorate, Egypt',
    category: 'Urban Mega-Project',
    lat: 30.0074,
    lon: 31.7347,
    zoom: 13,
  },
  {
    name: 'Toshka Agricultural Reclamation (توشكى)',
    subtitle: 'Aswan Governorate, Southern Egypt',
    category: 'Agro-Reclamation',
    lat: 22.866,
    lon: 31.55,
    zoom: 11,
  },
  {
    name: 'New Delta Project (مشروع الدلتا الجديدة)',
    subtitle: 'Western Nile Delta, Beheira / Matrouh, Egypt',
    category: 'Agro-Reclamation',
    lat: 30.585,
    lon: 29.88,
    zoom: 11,
  },
  {
    name: 'Giza Pyramids Plateau (هضبة أهرامات الجيزة)',
    subtitle: 'Giza Governorate, Egypt',
    category: 'Heritage & Geodesy',
    lat: 29.9792,
    lon: 31.1342,
    zoom: 15,
  },
  {
    name: 'Aswan High Dam & Lake Nasser (السد العالي بأسوان)',
    subtitle: 'Aswan Governorate, Egypt',
    category: 'Hydrology',
    lat: 23.9707,
    lon: 32.8777,
    zoom: 13.5,
  },
  {
    name: 'Saint Catherine Mountains (جبال سانت كاترين - سيناء)',
    subtitle: 'South Sinai Governorate, Egypt',
    category: 'Mountain Terrain',
    lat: 28.5392,
    lon: 33.9494,
    zoom: 12.5,
  },
  {
    name: 'North Sinai / El-Arish (شمال سيناء - العريش)',
    subtitle: 'North Sinai Governorate, Egypt',
    category: 'Governorate',
    lat: 31.1321,
    lon: 33.8033,
    zoom: 12,
  },
  {
    name: 'Alexandria Coastal Corridor (الإسكندرية)',
    subtitle: 'Alexandria Governorate, Mediterranean Coast, Egypt',
    category: 'Coastal City',
    lat: 31.2001,
    lon: 29.9187,
    zoom: 13,
  },
  {
    name: 'Suez Canal & Ismailia (قناة السويس - الإسماعيلية)',
    subtitle: 'Ismailia Governorate, Egypt',
    category: 'Maritime Corridor',
    lat: 30.5965,
    lon: 32.2715,
    zoom: 13,
  },
  {
    name: '10th of Ramadan City (مدينة العاشر من رمضان)',
    subtitle: 'Sharqia Governorate, Egypt',
    category: 'Industrial City',
    lat: 30.2994,
    lon: 31.7418,
    zoom: 13,
  },
];

export function getSuggestedLandmarks(): SearchPlaceResult[] {
  return LOCAL_LANDMARKS.slice(0, 8);
}

/**
 * Google-Maps-style live autocomplete combining Local Landmarks, Photon Komoot & Nominatim OSM.
 */
export async function autocompleteGlobalPlaces(
  query: string
): Promise<SearchPlaceResult[]> {
  const q = query.trim();
  if (!q) return getSuggestedLandmarks();

  const qLower = q.toLowerCase();
  const localMatches = LOCAL_LANDMARKS.filter(
    (l) =>
      l.name.toLowerCase().includes(qLower) ||
      l.subtitle.toLowerCase().includes(qLower) ||
      l.category.toLowerCase().includes(qLower)
  );

  const photonPromise = fetch(
    `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=8`
  )
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);

  const nominatimPromise = fetch(
    `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&q=${encodeURIComponent(
      q
    )}&limit=8&accept-language=ar,en`
  )
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);

  const [photonRes, nomRes] = await Promise.allSettled([
    photonPromise,
    nominatimPromise,
  ]);

  const results: SearchPlaceResult[] = [...localMatches];

  const photonJson = photonRes.status === 'fulfilled' ? photonRes.value : null;
  if (photonJson && Array.isArray(photonJson.features)) {
    for (const f of photonJson.features) {
      const coords = f?.geometry?.coordinates;
      const p = f?.properties;
      if (!Array.isArray(coords) || coords.length < 2 || !p?.name) continue;
      const subtitle = [p.city, p.state, p.country].filter(Boolean).join(' • ') || 'Global Place';
      results.push({
        name: String(p.name),
        subtitle,
        category: String(p.osm_value || p.type || 'Place').toUpperCase(),
        lon: Number(coords[0]),
        lat: Number(coords[1]),
      });
    }
  }

  const nomJson = nomRes.status === 'fulfilled' ? nomRes.value : null;
  if (Array.isArray(nomJson)) {
    for (const item of nomJson) {
      const lat = Number(item.lat);
      const lon = Number(item.lon);
      if (Number.isNaN(lat) || Number.isNaN(lon)) continue;
      const parts = String(item.display_name || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      results.push({
        name: parts[0] || String(item.name || 'Location'),
        subtitle: parts.slice(1, 4).join(' • ') || 'OpenStreetMap',
        category: String(item.type || item.class || 'Location').toUpperCase(),
        lat,
        lon,
      });
    }
  }

  // Deduplicate by coordinate proximity (~250m) + name similarity
  const unique: SearchPlaceResult[] = [];
  for (const r of results) {
    const dup = unique.some(
      (u) =>
        Math.abs(u.lat - r.lat) < 0.0025 &&
        Math.abs(u.lon - r.lon) < 0.0025 &&
        u.name.toLowerCase() === r.name.toLowerCase()
    );
    if (!dup) unique.push(r);
    if (unique.length >= 12) break;
  }
  return unique;
}
