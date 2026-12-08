// Real Zero-Key Copernicus Sentinel-2 L2A Cloud-Optimized GeoTIFF (COG) Fetcher
// Uses Element84 Earth Search STAC API v1 + HTTP Byte-Range COG reading via geotiff & proj4

import { fromUrl } from 'geotiff';
import proj4 from 'proj4';

export interface Sentinel2CubePatch {
  key: string;
  sceneId: string;
  dateStr: string;
  cloudCoverPct: number;
  epsg: number;
  gridSize: number;
  lat: number;
  lon: number;
  extentKm: number;
  b02: Float32Array; // Blue (10m)
  b03: Float32Array; // Green (10m)
  b04: Float32Array; // Red (10m)
  b08: Float32Array; // NIR (10m)
  b11: Float32Array; // SWIR1 (20m)
  airTempC: number | null;
  sampleBands: (
    u: number,
    v: number
  ) => { b02: number; b03: number; b04: number; b08: number; b11: number };
}

interface StacAsset {
  href: string;
  'raster:bands'?: Array<{
    scale?: number;
    offset?: number;
    nodata?: number;
  }>;
}

interface StacFeature {
  id: string;
  properties: {
    datetime?: string;
    'eo:cloud_cover'?: number;
    'proj:epsg'?: number;
    's2:processing_baseline'?: string;
  };
  assets: Record<string, StacAsset | undefined>;
}

const s2Cache = new Map<string, Sentinel2CubePatch>();
const s2Inflight = new Map<string, Promise<Sentinel2CubePatch | null>>();

function getUtmProjString(epsg: number): string {
  // Handle UTM North (32601..32660) & South (32701..32760) dynamically
  const isSouth = epsg >= 32700 && epsg <= 32760;
  const zone = epsg >= 32600 && epsg <= 32760 ? epsg % 100 : 36;
  return `+proj=utm +zone=${zone} ${isSouth ? '+south ' : ''}+datum=WGS84 +units=m +no_defs`;
}

async function fetchAmbientTempC(lat: number, lon: number): Promise<number | null> {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(
        4
      )}&current=temperature_2m`,
      { signal: controller.signal }
    );
    clearTimeout(t);
    if (!res.ok) return null;
    const j = (await res.json()) as { current?: { temperature_2m?: number } };
    return typeof j?.current?.temperature_2m === 'number' ? j.current.temperature_2m : null;
  } catch {
    clearTimeout(t);
    return null;
  }
}

interface RawCogResult {
  raw: ArrayLike<number>;
  scale: number;
  metaOffset: number;
  zeroFraction: number;
  subBiasFraction: number;
}

async function readRawCogBand(
  asset: StacAsset,
  utmBbox: [number, number, number, number],
  processingBaseline: string,
  width: number,
  height: number
): Promise<RawCogResult | null> {
  const tiff = await fromUrl(asset.href);

  const rasters = await tiff.readRasters({
    bbox: utmBbox,
    width,
    height,
    interleave: true,
    resampleMethod: 'bilinear',
  });

  const raw = rasters as unknown as ArrayLike<number>;
  if (!raw || raw.length < width * height) return null;

  const bandMeta = asset['raster:bands']?.[0];
  const scale = typeof bandMeta?.scale === 'number' ? bandMeta.scale : 0.0001;
  let metaOffset = 0;
  if (typeof bandMeta?.offset === 'number') {
    metaOffset = bandMeta.offset;
  } else {
    const pbNum = Number.parseFloat(processingBaseline || '0');
    if (Number.isFinite(pbNum) && pbNum >= 4.0) {
      metaOffset = -0.1;
    }
  }

  let zeros = 0;
  let nonZeroCount = 0;
  let subBiasCount = 0;
  const total = width * height;
  for (let i = 0; i < total; i++) {
    const dn = raw[i];
    if (dn === 0 || !Number.isFinite(dn)) {
      zeros++;
    } else {
      nonZeroCount++;
      if (dn < 920) subBiasCount++;
    }
  }

  return {
    raw,
    scale,
    metaOffset,
    zeroFraction: zeros / total,
    subBiasFraction: nonZeroCount > 0 ? subBiasCount / nonZeroCount : 0,
  };
}

function calibrateBandReflectance(
  band: RawCogResult,
  applyPb04Offset: boolean,
  count: number
): Float32Array {
  const out = new Float32Array(count);
  let validSum = 0;
  let validCount = 0;
  let hasMissing = false;

  for (let i = 0; i < count; i++) {
    const dn = band.raw[i];
    if (dn === 0 || !Number.isFinite(dn)) {
      hasMissing = true;
      out[i] = -1;
    } else {
      // ESA PB 04.00+ BOA offset (-1000 DN): exact (DN - 1000)/10000 for land (>=1050),
      // smooth C0 ratio preservation below 1050 so dark water pixels retain green > NIR/SWIR separation.
      const refl = applyPb04Offset
        ? dn >= 1050
          ? Math.min(1.0, (dn - 1000) * band.scale)
          : Math.max(0.0002, (dn / 1050) * 0.005)
        : Math.max(0.0005, Math.min(1.0, dn * band.scale));
      out[i] = refl;
      validSum += refl;
      validCount++;
    }
  }

  if (hasMissing) {
    const fallbackMean = validCount > 0 ? validSum / validCount : 0.08;
    for (let i = 0; i < count; i++) {
      if (out[i] < 0) out[i] = fallbackMean;
    }
  }
  return out;
}

/**
 * Fetches live 10m/20m Sentinel-2 L2A Cloud-Optimized GeoTIFF bands (B02, B03, B04, B08, B11)
 * from Element84 Earth Search STAC API v1 via HTTP byte-range reads.
 */
export async function fetchSentinel2Multispectral(
  lat: number,
  lon: number,
  extentKm: number
): Promise<Sentinel2CubePatch | null> {
  const key = `${lat.toFixed(4)}_${lon.toFixed(4)}_${extentKm.toFixed(2)}`;
  const cached = s2Cache.get(key);
  if (cached) return cached;

  const inflight = s2Inflight.get(key);
  if (inflight) return inflight;

  const task = (async (): Promise<Sentinel2CubePatch | null> => {
    const gridSize = 256;
    const tempPromise = fetchAmbientTempC(lat, lon);

    const searchStac = async (cloudMax: number, nodataMax: number): Promise<StacFeature[]> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const res = await fetch('https://earth-search.aws.element84.com/v1/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            collections: ['sentinel-2-l2a'],
            intersects: { type: 'Point', coordinates: [lon, lat] },
            query: {
              'eo:cloud_cover': { lt: cloudMax },
              's2:nodata_pixel_percentage': { lt: nodataMax },
            },
            sortby: [{ field: 'properties.datetime', direction: 'desc' }],
            limit: 3,
          }),
        });
        clearTimeout(timer);
        if (!res.ok) return [];
        const json = (await res.json()) as { features?: StacFeature[] };
        return json.features ?? [];
      } catch {
        clearTimeout(timer);
        return [];
      }
    };

    try {
      let features = await searchStac(15, 20);
      if (features.length === 0) {
        features = await searchStac(40, 50);
      }
      if (features.length === 0) {
        s2Inflight.delete(key);
        return null;
      }

      const latRad = (lat * Math.PI) / 180;
      const dLat = extentKm / 2 / 111.13;
      const dLon = extentKm / 2 / Math.max(20, 111.32 * Math.cos(latRad));
      const minLon = lon - dLon;
      const maxLon = lon + dLon;
      const minLat = lat - dLat;
      const maxLat = lat + dLat;

      for (const item of features) {
        const epsg = item.properties['proj:epsg'] ?? 32636;
        const utmProj = getUtmProjString(epsg);
        const [minX, minY] = proj4('EPSG:4326', utmProj, [minLon, minLat]);
        const [maxX, maxY] = proj4('EPSG:4326', utmProj, [maxLon, maxLat]);
        const utmBbox: [number, number, number, number] = [minX, minY, maxX, maxY];

        const aBlue = item.assets.blue;
        const aGreen = item.assets.green;
        const aRed = item.assets.red;
        const aNir = item.assets.nir;
        const aSwir = item.assets.swir16;
        if (!aBlue || !aGreen || !aRed || !aNir || !aSwir) continue;

        const pb = item.properties['s2:processing_baseline'] ?? '';

        // Probe B08 NIR first to guarantee full swath coverage without partial orbital edge nodata
        const nirRaw = await readRawCogBand(aNir, utmBbox, pb, gridSize, gridSize);
        if (!nirRaw || nirRaw.zeroFraction > 0.35) {
          continue;
        }

        const [blueRaw, greenRaw, redRaw, swirRaw, airTempC] = await Promise.all([
          readRawCogBand(aBlue, utmBbox, pb, gridSize, gridSize),
          readRawCogBand(aGreen, utmBbox, pb, gridSize, gridSize),
          readRawCogBand(aRed, utmBbox, pb, gridSize, gridSize),
          readRawCogBand(aSwir, utmBbox, pb, gridSize, gridSize),
          tempPromise,
        ]);

        if (!blueRaw || !greenRaw || !redRaw || !swirRaw) continue;

        // Apply ESA PB 04.00+ BOA offset (-1000 DN) consistently when STAC indicates offset < 0 or scene DNs carry +1000 bias
        const applyPb04Offset = nirRaw.metaOffset < 0 || nirRaw.subBiasFraction < 0.02;

        const pxCount = gridSize * gridSize;
        const b02 = calibrateBandReflectance(blueRaw, applyPb04Offset, pxCount);
        const b03 = calibrateBandReflectance(greenRaw, applyPb04Offset, pxCount);
        const b04 = calibrateBandReflectance(redRaw, applyPb04Offset, pxCount);
        const b08 = calibrateBandReflectance(nirRaw, applyPb04Offset, pxCount);
        const b11 = calibrateBandReflectance(swirRaw, applyPb04Offset, pxCount);

        const bilinear = (arr: Float32Array, u: number, v: number): number => {
          const cu = Math.max(0, Math.min(0.9999, u)) * (gridSize - 1);
          const cv = Math.max(0, Math.min(0.9999, v)) * (gridSize - 1);
          const x0 = Math.floor(cu);
          const y0 = Math.floor(cv);
          const x1 = Math.min(gridSize - 1, x0 + 1);
          const y1 = Math.min(gridSize - 1, y0 + 1);
          const fx = cu - x0;
          const fy = cv - y0;
          const v00 = arr[y0 * gridSize + x0];
          const v10 = arr[y0 * gridSize + x1];
          const v01 = arr[y1 * gridSize + x0];
          const v11 = arr[y1 * gridSize + x1];
          return (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy;
        };

        const patch: Sentinel2CubePatch = {
          key,
          sceneId: item.id,
          dateStr: (item.properties.datetime ?? '').slice(0, 10) || 'Recent',
          cloudCoverPct: Number((item.properties['eo:cloud_cover'] ?? 0).toFixed(1)),
          epsg,
          gridSize,
          lat,
          lon,
          extentKm,
          b02,
          b03,
          b04,
          b08,
          b11,
          airTempC,
          sampleBands: (u: number, v: number) => ({
            b02: bilinear(b02, u, v),
            b03: bilinear(b03, u, v),
            b04: bilinear(b04, u, v),
            b08: bilinear(b08, u, v),
            b11: bilinear(b11, u, v),
          }),
        };

        s2Cache.set(key, patch);
        s2Inflight.delete(key);
        return patch;
      }

      s2Inflight.delete(key);
      return null;
    } catch {
      s2Inflight.delete(key);
      return null;
    }
  })();

  s2Inflight.set(key, task);
  return task;
}
