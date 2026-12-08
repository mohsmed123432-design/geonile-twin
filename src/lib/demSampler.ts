// Real-world AWS Terrarium DEM + Esri World Imagery Sampler for ANY global (lat, lon, extentKm)

export interface RealTerrainPatch {
  key: string;
  lat: number;
  lon: number;
  extentKm: number;
  gridSize: number;
  demZoom: number;
  rgbZoom: number;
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

function chooseZoomLevels(_lat: number, extentKm: number): { demZoom: number; rgbZoom: number } {
  // Exact zoom tiers for crisp campus (z=18), urban (z=16-17), city (z=14), regional (z=10-12)
  // Terrarium elevation tiles cap at z=15 globally.
  if (extentKm <= 0.7) return { rgbZoom: 18, demZoom: 15 };
  if (extentKm <= 1.3) return { rgbZoom: 17, demZoom: 15 };
  if (extentKm <= 3.0) return { rgbZoom: 16, demZoom: 15 };
  if (extentKm <= 8.5) return { rgbZoom: 14, demZoom: 14 };
  if (extentKm <= 28.0) return { rgbZoom: 12, demZoom: 12 };
  return { rgbZoom: 10, demZoom: 10 };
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
 * centered strictly at (lat, lon). Includes automatic zoom fallback for remote oceans/deserts.
 * Cached per location & extent.
 */
export async function fetchRealTileGrid(
  lat: number,
  lon: number,
  extentKm: number
): Promise<RealTerrainPatch> {
  const key = `${lat.toFixed(5)}_${lon.toFixed(5)}_${extentKm.toFixed(2)}`;
  const cached = patchCache.get(key);
  if (cached) return cached;

  const inflight = inflightCache.get(key);
  if (inflight) return inflight;

  const task = (async (): Promise<RealTerrainPatch> => {
    const gridSize = 512;
    const { demZoom: targetDemZ, rgbZoom: targetRgbZ } = chooseZoomLevels(lat, extentKm);
    let actualDemZ = targetDemZ;
    let actualRgbZ = targetRgbZ;

    const fetchDem = (z: number) =>
      fetchMosaicCanvas(
        lat,
        lon,
        extentKm,
        z,
        (zm, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${zm}/${x}/${y}.png`
      );
    const fetchRgb = (z: number) =>
      fetchMosaicCanvas(
        lat,
        lon,
        extentKm,
        z,
        (zm, x, y) =>
          `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zm}/${y}/${x}`
      );

    let [demMosaic, rgbMosaic] = await Promise.all([
      fetchDem(actualDemZ),
      fetchRgb(actualRgbZ),
    ]);

    // Progressive fallback if Esri high-zoom tile (z17/18) returns 404 in remote rural regions
    if (rgbMosaic.count === 0 && actualRgbZ > 15) {
      actualRgbZ = 15;
      rgbMosaic = await fetchRgb(15);
    }
    if (rgbMosaic.count === 0 && actualRgbZ > 12) {
      actualRgbZ = 12;
      rgbMosaic = await fetchRgb(12);
    }
    if (demMosaic.count === 0 && actualDemZ > 11) {
      actualDemZ = 11;
      demMosaic = await fetchDem(11);
    }

    const demSuccessCount = demMosaic.count;
    const rgbSuccessCount = rgbMosaic.count;

    // Resample AOI rectangle strictly centered at (lat, lon) into 512x512 buffers
    // Note: keep imageSmoothingEnabled=false on DEM so Terrarium R*256+G+B/256 bits are NOT color-blended!
    const cropDem = document.createElement('canvas');
    cropDem.width = gridSize;
    cropDem.height = gridSize;
    const cropDemCtx = cropDem.getContext('2d')!;
    cropDemCtx.imageSmoothingEnabled = false;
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

    // Gentle 3x3 box pass for campus micro-scales (<= 2km) where Terrarium pixels span multiple samples
    if (demSuccessCount > 0 && extentKm <= 2.5) {
      const smoothed = new Float32Array(gridSize * gridSize);
      for (let py = 0; py < gridSize; py++) {
        for (let px = 0; px < gridSize; px++) {
          let sum = 0;
          let cnt = 0;
          for (let dy = -2; dy <= 2; dy++) {
            const yy = py + dy;
            if (yy < 0 || yy >= gridSize) continue;
            for (let dx = -2; dx <= 2; dx++) {
              const xx = px + dx;
              if (xx < 0 || xx >= gridSize) continue;
              sum += elevationsM[yy * gridSize + xx];
              cnt++;
            }
          }
          smoothed[py * gridSize + px] = sum / cnt;
        }
      }
      elevationsM.set(smoothed);
      minElevM = Infinity;
      maxElevM = -Infinity;
      for (let i = 0; i < gridSize * gridSize; i++) {
        if (elevationsM[i] < minElevM) minElevM = elevationsM[i];
        if (elevationsM[i] > maxElevM) maxElevM = elevationsM[i];
      }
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
      demZoom: actualDemZ,
      rgbZoom: actualRgbZ,
      elevationsM,
      opticalRgb,
      minElevM,
      maxElevM,
      isLiveData: demSuccessCount > 0 || rgbSuccessCount > 0,
      sampleElevNorm,
      sampleRgbNorm,
    };

    if (patch.isLiveData) {
      patchCache.set(key, patch);
    }
    inflightCache.delete(key);
    return patch;
  })();

  inflightCache.set(key, task);
  return task;
}

export const fetchRealTerrainPatch = fetchRealTileGrid;
