// Real-world AWS Terrarium DEM + Esri World Imagery Sampler for ANY global (lat, lon, extentKm)

export interface RealTerrainPatch {
  key: string;
  lat: number;
  lon: number;
  extentKm: number;
  gridSize: number;
  elevationsM: Float32Array;
  opticalRgb: Uint8Array; // RGB 3 bytes per pixel (gridSize * gridSize * 3)
  minElevM: number;
  maxElevM: number;
  isLiveData: boolean;
  sampleElevNorm: (u: number, v: number) => number;
  sampleRgbNorm: (u: number, v: number) => [number, number, number];
}

const patchCache = new Map<string, RealTerrainPatch>();
const inflightCache = new Map<string, Promise<RealTerrainPatch>>();

function latLonToWorldMercator(lat: number, lon: number, zoom: number): { px: number; py: number } {
  const n = Math.pow(2, zoom) * 256;
  const x = ((lon + 180) / 360) * n;
  const latRad = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  const y =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return { px: x, py: y };
}

function loadCorsImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function chooseZoomLevels(lat: number, extentKm: number): { demZoom: number; rgbZoom: number } {
  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const metersPerTileAtZ0 = 40075016.686 * cosLat;
  const targetMeters = extentKm * 1000;
  // Aim for crisp multi-tile coverage (~2-3 tiles across AOI), higher zoom for optical imagery at 1-2 km
  const zFloat = Math.log2((metersPerTileAtZ0 * 2.1) / Math.max(400, targetMeters));
  const demZoom = Math.max(7, Math.min(15, Math.round(zFloat)));
  const rgbZoom = Math.max(7, Math.min(17, Math.round(zFloat) + (extentKm <= 5 ? 1 : 0)));
  return { demZoom, rgbZoom };
}

function makeSampler(
  gridSize: number,
  elevationsM: Float32Array,
  opticalRgb: Uint8Array
) {
  const sampleElevNorm = (u: number, v: number): number => {
    const cu = Math.max(0, Math.min(0.9999, u)) * (gridSize - 1);
    const cv = Math.max(0, Math.min(0.9999, v)) * (gridSize - 1);
    const x0 = Math.floor(cu);
    const y0 = Math.floor(cv);
    const x1 = Math.min(gridSize - 1, x0 + 1);
    const y1 = Math.min(gridSize - 1, y0 + 1);
    const fx = cu - x0;
    const fy = cv - y0;
    const e00 = elevationsM[y0 * gridSize + x0];
    const e10 = elevationsM[y0 * gridSize + x1];
    const e01 = elevationsM[y1 * gridSize + x0];
    const e11 = elevationsM[y1 * gridSize + x1];
    return (e00 * (1 - fx) + e10 * fx) * (1 - fy) + (e01 * (1 - fx) + e11 * fx) * fy;
  };

  const sampleRgbNorm = (u: number, v: number): [number, number, number] => {
    const cu = Math.max(0, Math.min(0.9999, u));
    const cv = Math.max(0, Math.min(0.9999, v));
    const ix = Math.floor(cu * (gridSize - 1));
    const iy = Math.floor(cv * (gridSize - 1));
    const idx = (iy * gridSize + ix) * 3;
    return [opticalRgb[idx], opticalRgb[idx + 1], opticalRgb[idx + 2]];
  };

  return { sampleElevNorm, sampleRgbNorm };
}

async function fetchMosaicCanvas(
  lat: number,
  lon: number,
  extentKm: number,
  zoom: number,
  urlBuilder: (z: number, x: number, y: number) => string
): Promise<{ canvas: HTMLCanvasElement; sx: number; sy: number; sw: number; sh: number; count: number }> {
  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const metersPerPixel = (40075016.686 * cosLat) / (Math.pow(2, zoom) * 256);
  const halfPx = (extentKm * 1000) / 2 / metersPerPixel;

  const center = latLonToWorldMercator(lat, lon, zoom);
  const minPx = center.px - halfPx;
  const maxPx = center.px + halfPx;
  const minPy = center.py - halfPx;
  const maxPy = center.py + halfPx;

  const minTileX = Math.floor(minPx / 256);
  const maxTileX = Math.floor(maxPx / 256);
  const minTileY = Math.floor(minPy / 256);
  const maxTileY = Math.floor(maxPy / 256);
  const maxTileIdx = Math.pow(2, zoom);

  const tilesX = Math.max(1, maxTileX - minTileX + 1);
  const tilesY = Math.max(1, maxTileY - minTileY + 1);

  const canvas = document.createElement('canvas');
  canvas.width = tilesX * 256;
  canvas.height = tilesY * 256;
  const ctx = canvas.getContext('2d')!;

  const jobs: Array<Promise<void>> = [];
  let count = 0;

  for (let ty = minTileY; ty <= maxTileY; ty++) {
    if (ty < 0 || ty >= maxTileIdx) continue;
    for (let tx = minTileX; tx <= maxTileX; tx++) {
      const wrappedX = ((tx % maxTileIdx) + maxTileIdx) % maxTileIdx;
      const dx = (tx - minTileX) * 256;
      const dy = (ty - minTileY) * 256;

      jobs.push(
        loadCorsImage(urlBuilder(zoom, wrappedX, ty)).then((img) => {
          if (img) {
            ctx.drawImage(img, dx, dy);
            count++;
          }
        })
      );
    }
  }

  await Promise.all(jobs);

  return {
    canvas,
    sx: minPx - minTileX * 256,
    sy: minPy - minTileY * 256,
    sw: Math.max(4, maxPx - minPx),
    sh: Math.max(4, maxPy - minPy),
    count,
  };
}

/**
 * Fetches real AWS Terrarium DEM tiles + Esri World Imagery tiles covering extentKm x extentKm
 * centered strictly at (lat, lon). Cached per location & extent.
 */
export async function fetchRealTerrainPatch(
  lat: number,
  lon: number,
  extentKm: number
): Promise<RealTerrainPatch> {
  const key = `${lat.toFixed(5)}_${lon.toFixed(5)}_${extentKm.toFixed(1)}`;
  const cached = patchCache.get(key);
  if (cached) return cached;

  const inflight = inflightCache.get(key);
  if (inflight) return inflight;

  const task = (async (): Promise<RealTerrainPatch> => {
    const gridSize = 512;
    const { demZoom, rgbZoom } = chooseZoomLevels(lat, extentKm);

    const [demMosaic, rgbMosaic] = await Promise.all([
      fetchMosaicCanvas(
        lat,
        lon,
        extentKm,
        demZoom,
        (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`
      ),
      fetchMosaicCanvas(
        lat,
        lon,
        extentKm,
        rgbZoom,
        (z, x, y) =>
          `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`
      ),
    ]);

    const demSuccessCount = demMosaic.count;
    const rgbSuccessCount = rgbMosaic.count;

    // Resample AOI rectangle strictly centered at (lat, lon) into 512x512 buffers
    const cropDem = document.createElement('canvas');
    cropDem.width = gridSize;
    cropDem.height = gridSize;
    const cropDemCtx = cropDem.getContext('2d')!;
    cropDemCtx.drawImage(
      demMosaic.canvas,
      demMosaic.sx,
      demMosaic.sy,
      demMosaic.sw,
      demMosaic.sh,
      0,
      0,
      gridSize,
      gridSize
    );

    const cropRgb = document.createElement('canvas');
    cropRgb.width = gridSize;
    cropRgb.height = gridSize;
    const cropRgbCtx = cropRgb.getContext('2d')!;
    cropRgbCtx.drawImage(
      rgbMosaic.canvas,
      rgbMosaic.sx,
      rgbMosaic.sy,
      rgbMosaic.sw,
      rgbMosaic.sh,
      0,
      0,
      gridSize,
      gridSize
    );

    const demData = cropDemCtx.getImageData(0, 0, gridSize, gridSize).data;
    const rgbData = cropRgbCtx.getImageData(0, 0, gridSize, gridSize).data;

    const elevationsM = new Float32Array(gridSize * gridSize);
    const opticalRgb = new Uint8Array(gridSize * gridSize * 3);

    let minElevM = Infinity;
    let maxElevM = -Infinity;

    for (let i = 0; i < gridSize * gridSize; i++) {
      const r = demData[i * 4];
      const g = demData[i * 4 + 1];
      const b = demData[i * 4 + 2];
      const elev = demSuccessCount > 0 ? r * 256 + g + b / 256 - 32768 : 24.0;
      const clampedElev = Math.max(-450, Math.min(8850, elev));
      elevationsM[i] = clampedElev;
      if (clampedElev < minElevM) minElevM = clampedElev;
      if (clampedElev > maxElevM) maxElevM = clampedElev;

      opticalRgb[i * 3] = rgbData[i * 4];
      opticalRgb[i * 3 + 1] = rgbData[i * 4 + 1];
      opticalRgb[i * 3 + 2] = rgbData[i * 4 + 2];
    }

    if (!Number.isFinite(minElevM)) minElevM = 0;
    if (!Number.isFinite(maxElevM)) maxElevM = 60;

    const { sampleElevNorm, sampleRgbNorm } = makeSampler(
      gridSize,
      elevationsM,
      opticalRgb
    );

    const patch: RealTerrainPatch = {
      key,
      lat,
      lon,
      extentKm,
      gridSize,
      elevationsM,
      opticalRgb,
      minElevM,
      maxElevM,
      isLiveData: demSuccessCount > 0 && rgbSuccessCount > 0,
      sampleElevNorm,
      sampleRgbNorm,
    };

    patchCache.set(key, patch);
    inflightCache.delete(key);
    return patch;
  })();

  inflightCache.set(key, task);
  return task;
}
