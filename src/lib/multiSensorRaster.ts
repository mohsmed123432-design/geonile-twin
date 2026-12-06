import * as THREE from 'three';
import type { RealTerrainPatch } from './demSampler';
import { fbm2D, ridgedFbm2D, seededRandom } from './noise';

export const RS_SIZE = 512;

export type LulcClassId = 0 | 1 | 2 | 3 | 4 | 5;

export interface LulcStatsItem {
  id: LulcClassId;
  name: string;
  color: string;
  km2: number;
  pct: number;
}

export interface PixelSample {
  u: number;
  v: number;
  lulcId: LulcClassId;
  lulcName: string;
  bands7: [number, number, number, number, number, number, number];
  ndvi: number;
  ndwi: number;
  lstC: number;
  sarDb: number;
  insarMmYr: number;
  elevM: number;
}

export interface MultiSensorDataCube {
  extentKm: number;
  isRealSatellite: boolean;
  texBands1: THREE.DataTexture; // B2, B3, B4, B6
  texBands2: THREE.DataTexture; // B8, B11, B12, LST_norm
  texRadarAi: THREE.DataTexture; // SAR_raw, SAR_clean, InSAR_phase, LULC_cls
  texDem: THREE.DataTexture; // Relief heightmap
  lulcStats: LulcStatsItem[];
  samplePixel: (u: number, v: number) => PixelSample;
}

export const LULC_META: Array<{ id: LulcClassId; name: string; color: string }> = [
  { id: 0, name: 'Water Bodies', color: '#0284c7' },
  { id: 1, name: 'Vegetation & Crops', color: '#16a34a' },
  { id: 2, name: 'Urban Fabric', color: '#ea580c' },
  { id: 3, name: 'Industrial / High-Heat', color: '#dc2626' },
  { id: 4, name: 'Roads & Infrastructure', color: '#ca8a04' },
  { id: 5, name: 'Bare Soil / Arid / Rock', color: '#a8a29e' },
];

export const SPECTRAL_WAVELENGTHS = [
  { band: 'B2', nm: '0.49', label: 'Blue' },
  { band: 'B3', nm: '0.56', label: 'Green' },
  { band: 'B4', nm: '0.66', label: 'Red' },
  { band: 'B6', nm: '0.74', label: 'RedEdge' },
  { band: 'B8', nm: '0.84', label: 'NIR' },
  { band: 'B11', nm: '1.61', label: 'SWIR1' },
  { band: 'B12', nm: '2.19', label: 'SWIR2' },
];

export const REFERENCE_CURVES: Record<
  LulcClassId,
  [number, number, number, number, number, number, number]
> = {
  0: [0.072, 0.066, 0.04, 0.022, 0.013, 0.006, 0.004],
  1: [0.042, 0.079, 0.044, 0.25, 0.445, 0.19, 0.092],
  2: [0.118, 0.134, 0.15, 0.176, 0.208, 0.238, 0.196],
  3: [0.146, 0.166, 0.194, 0.222, 0.25, 0.312, 0.286],
  4: [0.088, 0.095, 0.102, 0.112, 0.125, 0.145, 0.128],
  5: [0.17, 0.24, 0.32, 0.358, 0.398, 0.478, 0.418],
};

function classifyRealPixel(r: number, g: number, b: number): LulcClassId {
  const lum = (r + g + b) / 3;
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  const sat = maxC > 0 ? (maxC - minC) / maxC : 0;

  // Water: dark or cool blue/teal dominance
  if (lum < 72 && b >= r - 2 && (b > r + 4 || lum < 45)) {
    return 0;
  }
  // Vegetation / Crops: clear green excess over red & blue
  if (g > r + 6 && g >= b - 4 && lum > 30 && lum < 175) {
    return 1;
  }
  // Bright neutral industrial rooftops / concrete slabs
  if (lum > 188 && sat < 0.22) {
    return 3;
  }
  // Asphalt / road dark neutral strips
  if (lum >= 46 && lum <= 88 && sat < 0.16) {
    return 4;
  }
  // Arid sand / desert rock (warm tan: R noticeably higher than B)
  if (r > b + 28 && lum > 115 && sat > 0.18) {
    return 5;
  }
  // Dense Urban / Mixed Built-up
  if (sat < 0.28 && lum > 82) {
    return 2;
  }
  return r > g + 14 ? 5 : 1;
}

/**
 * Builds a multi-band RS cube directly from real Esri satellite imagery + AWS Terrarium DEM
 * for the active target location & extentKm (falling back cleanly to procedural while loading).
 */
export function buildMultiSensorDataCube(
  extentKm: number,
  realPatch: RealTerrainPatch | null
): MultiSensorDataCube {
  const S = RS_SIZE;
  const total = S * S;
  const rand = seededRandom(8484);

  const b1 = new Uint8Array(total * 4);
  const b2 = new Uint8Array(total * 4);
  const rad = new Uint8Array(total * 4);
  const dem = new Uint8Array(total * 4);

  const bandsFloat = new Float32Array(total * 7);
  const lstFloat = new Float32Array(total);
  const sarFloat = new Float32Array(total);
  const insarFloat = new Float32Array(total);
  const elevFloat = new Float32Array(total);
  const lulcArr = new Uint8Array(total);

  const counts = [0, 0, 0, 0, 0, 0];
  const useLive = Boolean(realPatch && realPatch.isLiveData);
  const minE = realPatch?.minElevM ?? 15;
  const elevRange = Math.max(8, (realPatch?.maxElevM ?? 95) - minE);
  const pixelSpacingM = (extentKm * 1000) / S;

  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const idx = y * S + x;

      let red = 0.12;
      let green = 0.14;
      let blue = 0.1;
      let cls: LulcClassId = 1;
      let elevM = 25;
      let slope = 0;

      if (useLive && realPatch) {
        const [r8, g8, b8] = realPatch.sampleRgbNorm(u, v);
        elevM = realPatch.sampleElevNorm(u, v);
        const eRight = realPatch.sampleElevNorm(Math.min(1, u + 1 / S), v);
        const eDown = realPatch.sampleElevNorm(u, Math.min(1, v + 1 / S));
        slope =
          Math.hypot(eRight - elevM, eDown - elevM) / Math.max(5, pixelSpacingM);

        cls = classifyRealPixel(r8, g8, b8);

        // Convert sRGB 0..255 to physical reflectance (approx 0.01..0.52)
        blue = Math.max(0.008, Math.min(0.55, (b8 / 255) * 0.44));
        green = Math.max(0.008, Math.min(0.55, (g8 / 255) * 0.44));
        red = Math.max(0.008, Math.min(0.55, (r8 / 255) * 0.44));
      } else {
        // Instant procedural fallback before live tiles finish downloading
        const nFine = fbm2D(u * 26, v * 26, 3, 2.0, 0.5, 41);
        const wadi = ridgedFbm2D(u * 9, v * 9, 3, 2.1, 0.5, 919);
        const rx = 0.48 + Math.sin(v * Math.PI * 2.1) * 0.08;
        const dRiv = Math.abs(u - rx);
        if (dRiv < 0.04) cls = 0;
        else if (u < 0.22) cls = 5;
        else if (u > 0.62 && v > 0.3 && v < 0.75) cls = 2;
        else cls = 1;
        const ref = REFERENCE_CURVES[cls];
        blue = ref[0] * (0.9 + nFine * 0.2);
        green = ref[1] * (0.9 + nFine * 0.2);
        red = ref[2] * (0.9 + nFine * 0.2);
        elevM = 20 + wadi * 45;
        slope = wadi * 0.15;
      }

      counts[cls]++;
      lulcArr[idx] = cls;
      elevFloat[idx] = elevM;

      // Physically consistent RedEdge, NIR, SWIR1, SWIR2 from real class + RGB reflectance
      const lumRefl = (red + green + blue) / 3;
      const greenExcess = Math.max(0, green - red);
      let redEdge = lumRefl * 1.15;
      let nir = lumRefl * 1.25;
      let swir1 = lumRefl * 1.35;
      let swir2 = lumRefl * 1.1;

      if (cls === 0) {
        redEdge = blue * 0.32;
        nir = blue * 0.18;
        swir1 = 0.008;
        swir2 = 0.005;
      } else if (cls === 1) {
        const vigor = Math.min(1.3, 0.65 + greenExcess * 8.5);
        redEdge = green * 2.4 * vigor;
        nir = Math.min(0.56, green * 4.2 * vigor + 0.14);
        swir1 = Math.min(0.45, lumRefl * 1.85);
        swir2 = Math.min(0.35, lumRefl * 0.95);
      } else if (cls === 5) {
        redEdge = red * 1.12;
        nir = Math.min(0.54, red * 1.26);
        swir1 = Math.min(0.56, red * 1.48);
        swir2 = Math.min(0.52, red * 1.3);
      }

      const bands: [number, number, number, number, number, number, number] = [
        blue,
        green,
        red,
        Math.min(0.56, redEdge),
        Math.min(0.56, nir),
        Math.min(0.56, swir1),
        Math.min(0.56, swir2),
      ];
      for (let k = 0; k < 7; k++) bandsFloat[idx * 7 + k] = bands[k];

      // Thermal LST (°C): vegetation/water cool, urban/industrial warm, lapse rate w/ elevation
      const ndviVal = (bands[4] - bands[2]) / (bands[4] + bands[2] + 1e-4);
      const lapseC = ((elevM - minE) / 1000) * -6.5;
      let lst = 31.0 + lumRefl * 34 - Math.max(0, ndviVal) * 11 + lapseC;
      if (cls === 0) lst = 20.5 + lapseC;
      if (cls === 3) lst = 46.5 + lumRefl * 12 + lapseC;
      lst = Math.max(12, Math.min(58, lst));
      lstFloat[idx] = lst;

      // SAR C-Band Backscatter (VV dB) from real slope foreshortening + urban corner reflectors
      const slopeBoostDb = Math.min(8, slope * 32);
      let sarCleanDb = -13.0 + slopeBoostDb;
      if (cls === 0) sarCleanDb = -21.5;
      else if (cls === 1) sarCleanDb = -11.0 + Math.max(0, ndviVal) * 3.5 + slopeBoostDb * 0.5;
      else if (cls === 2 || cls === 3) sarCleanDb = -4.2 + lumRefl * 10 + slopeBoostDb * 0.4;
      else if (cls === 4) sarCleanDb = -15.5;
      sarCleanDb = Math.max(-24, Math.min(4, sarCleanDb));

      const speckleDb = (rand() - 0.5) * 6.2;
      const sarRawDb = Math.max(-24, Math.min(4, sarCleanDb + speckleDb));
      sarFloat[idx] = sarCleanDb;

      // InSAR Deformation / Topographic Phase Fringes
      const distCenter = Math.hypot(u - 0.52, v - 0.48);
      const urbanSub = cls === 2 || cls === 3 ? -8.5 : -2.5;
      const insarMmYr =
        cls === 0
          ? 0
          : Math.exp(-Math.pow(distCenter / 0.24, 2)) * urbanSub -
            ((elevM - minE) / elevRange) * 6.0;
      insarFloat[idx] = insarMmYr;

      // Pack GPU textures
      const toByte = (val: number) =>
        Math.max(0, Math.min(255, Math.round((val / 0.56) * 255)));
      b1[idx * 4] = toByte(bands[0]);
      b1[idx * 4 + 1] = toByte(bands[1]);
      b1[idx * 4 + 2] = toByte(bands[2]);
      b1[idx * 4 + 3] = toByte(bands[3]);

      b2[idx * 4] = toByte(bands[4]);
      b2[idx * 4 + 1] = toByte(bands[5]);
      b2[idx * 4 + 2] = toByte(bands[6]);
      b2[idx * 4 + 3] = Math.max(0, Math.min(255, Math.round(((lst - 14) / 44) * 255)));

      const normDb = (db: number) =>
        Math.max(0, Math.min(255, Math.round(((db + 24) / 28) * 255)));
      rad[idx * 4] = normDb(sarRawDb);
      rad[idx * 4 + 1] = normDb(sarCleanDb);
      rad[idx * 4 + 2] = Math.round(((Math.abs(insarMmYr) * 0.28) % 1.0) * 255);
      rad[idx * 4 + 3] = Math.round((cls / 5) * 255);

      const elevByte = Math.max(
        0,
        Math.min(255, Math.round(((elevM - minE) / elevRange) * 255))
      );
      dem[idx * 4] = dem[idx * 4 + 1] = dem[idx * 4 + 2] = elevByte;
      dem[idx * 4 + 3] = 255;
    }
  }

  const mkTex = (data: Uint8Array) => {
    const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
    tex.flipY = true;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  };

  const totalKm2 = extentKm * extentKm;
  const lulcStats: LulcStatsItem[] = LULC_META.map((m) => {
    const pct = (counts[m.id] / total) * 100;
    return {
      id: m.id,
      name: m.name,
      color: m.color,
      pct,
      km2: (pct / 100) * totalKm2,
    };
  });

  const samplePixel = (u: number, v: number): PixelSample => {
    const cu = Math.max(0, Math.min(0.999, u));
    const cv = Math.max(0, Math.min(0.999, v));
    const px = Math.floor(cu * S);
    const py = Math.floor(cv * S);
    const idx = py * S + px;
    const cls = lulcArr[idx] as LulcClassId;

    const bands7: [number, number, number, number, number, number, number] = [
      bandsFloat[idx * 7],
      bandsFloat[idx * 7 + 1],
      bandsFloat[idx * 7 + 2],
      bandsFloat[idx * 7 + 3],
      bandsFloat[idx * 7 + 4],
      bandsFloat[idx * 7 + 5],
      bandsFloat[idx * 7 + 6],
    ];
    const green = bands7[1];
    const red = bands7[2];
    const nir = bands7[4];
    return {
      u: cu,
      v: cv,
      lulcId: cls,
      lulcName: LULC_META[cls].name,
      bands7,
      ndvi: (nir - red) / (nir + red + 1e-5),
      ndwi: (green - nir) / (green + nir + 1e-5),
      lstC: lstFloat[idx],
      sarDb: sarFloat[idx],
      insarMmYr: insarFloat[idx],
      elevM: elevFloat[idx],
    };
  };

  return {
    extentKm,
    isRealSatellite: useLive,
    texBands1: mkTex(b1),
    texBands2: mkTex(b2),
    texRadarAi: mkTex(rad),
    texDem: mkTex(dem),
    lulcStats,
    samplePixel,
  };
}
