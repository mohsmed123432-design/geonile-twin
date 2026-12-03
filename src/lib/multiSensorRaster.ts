import * as THREE from 'three';
import { fbm2D, ridgedFbm2D, seededRandom } from './noise';

export const RS_SIZE = 1024;
export const RS_DOMAIN_KM = 4.0; // 4 km x 4 km scene (~3.9m supersampled Sentinel-2/Pansharpened GSD)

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
}

export interface MultiSensorDataCube {
  texBands1: THREE.DataTexture; // B2, B3, B4, B6
  texBands2: THREE.DataTexture; // B8, B11, B12, LST_norm
  texRadarAi: THREE.DataTexture; // SAR_raw, SAR_clean, InSAR_phase, LULC_cls
  texDem: THREE.DataTexture; // Relief heightmap
  lulcStats: LulcStatsItem[];
  samplePixel: (u: number, v: number) => PixelSample;
}

export const LULC_META: Array<{ id: LulcClassId; name: string; color: string }> = [
  { id: 0, name: 'River Water', color: '#0284c7' },
  { id: 1, name: 'Irrigated Agriculture', color: '#16a34a' },
  { id: 2, name: 'Dense Urban Fabric', color: '#ea580c' },
  { id: 3, name: 'Industrial Heat Zone', color: '#dc2626' },
  { id: 4, name: 'Highway & Bridges', color: '#ca8a04' },
  { id: 5, name: 'Arid Desert & Wadis', color: '#a8a29e' },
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
  0: [0.072, 0.066, 0.04, 0.022, 0.013, 0.006, 0.004], // River Water
  1: [0.042, 0.079, 0.044, 0.25, 0.445, 0.19, 0.092], // Irrigated Crops
  2: [0.118, 0.134, 0.15, 0.176, 0.208, 0.238, 0.196], // Dense Urban
  3: [0.146, 0.166, 0.194, 0.222, 0.25, 0.312, 0.286], // Industrial Roofs
  4: [0.088, 0.095, 0.102, 0.112, 0.125, 0.145, 0.128], // Asphalt Highway & Bridges
  5: [0.17, 0.24, 0.32, 0.358, 0.398, 0.478, 0.418], // Arid Desert & Wadis
};

function riverCenterU(v: number): number {
  return 0.49 + Math.sin(v * Math.PI * 2.15) * 0.075 + Math.cos(v * 5.2) * 0.022;
}

/**
 * Generates a 1024x1024 multi-band satellite raster over a realistic Nile/Giza corridor
 * with alluvial island, irrigation canals, crop parcels, street grid, bridges & desert wadis.
 */
export function buildMultiSensorDataCube(): MultiSensorDataCube {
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
  const lulcArr = new Uint8Array(total);

  const counts = [0, 0, 0, 0, 0, 0];

  for (let y = 0; y < S; y++) {
    const v = y / S;
    const rx = riverCenterU(v);

    for (let x = 0; x < S; x++) {
      const u = x / S;
      const idx = y * S + x;

      const dRiv = Math.abs(u - rx);
      const nFine = fbm2D(u * 48, v * 48, 4, 2.05, 0.5, 41);
      const nMed = fbm2D(u * 14, v * 14, 4, 2.0, 0.5, 83);
      const wadi = ridgedFbm2D(u * 11 + 2.1, v * 11 + 0.7, 4, 2.1, 0.52, 919);

      // Central Gezira-style vegetated river island
      const islandDist = Math.hypot((u - (rx + 0.004)) * 2.6, v - 0.52);
      const isIsland = islandDist < 0.068 + (nFine - 0.5) * 0.012;

      // Secondary irrigation canals branching into agricultural valley
      const canal1 = Math.abs(v - (0.62 + Math.sin(u * 9) * 0.025)) < 0.0045 && u > 0.22 && u < rx - 0.03;
      const canal2 = Math.abs(u - (0.31 + Math.cos(v * 7) * 0.015)) < 0.004 && v > 0.14 && v < 0.88;

      // Bridges & Arterial Highways
      const onBridge1 = Math.abs(v - 0.34) < 0.0085 && u > 0.12 && u < 0.94;
      const onBridge2 = Math.abs(v - 0.71) < 0.0085 && u > 0.18 && u < 0.92;
      const onRingRoad = Math.abs(u - (0.74 + Math.sin(v * 3.1) * 0.02)) < 0.009;
      const isHighway = onBridge1 || onBridge2 || onRingRoad;

      // Industrial Heat Zone (east-south corridor)
      const inIndustrial = u > 0.76 && u < 0.91 && v > 0.52 && v < 0.68;

      // Dense Urban Fabric (East bank + West Giza urban belt)
      const inEastUrban = !inIndustrial && u > rx + 0.045 && u < 0.94 && v > 0.08 && v < 0.92;
      const inWestUrban = u > 0.35 && u < rx - 0.045 && v > 0.26 && v < 0.56;
      const inUrban = inEastUrban || inWestUrban;

      // Western Arid Desert Outcrops & Dendritic Wadis
      const inDesert = u < 0.23 + (nMed - 0.5) * 0.075;

      let cls: LulcClassId = 1;
      if ((dRiv < 0.038 + (nFine - 0.5) * 0.007 && !isIsland && !onBridge1 && !onBridge2) || canal1 || canal2) {
        cls = 0; // River / Canal Water
      } else if (isHighway) {
        cls = 4; // Highway & Bridges
      } else if (inIndustrial) {
        cls = 3; // Industrial Heat Zone
      } else if (inUrban) {
        cls = 2; // Dense Urban Fabric
      } else if (inDesert) {
        cls = 5; // Arid Desert & Wadis
      } else {
        cls = 1; // Irrigated Agriculture (including Gezira Island parkland)
      }

      counts[cls]++;
      lulcArr[idx] = cls;

      // Detailed rotated crop parcels for agriculture
      const rotU = u * 0.96 - v * 0.28;
      const rotV = u * 0.28 + v * 0.96;
      const parcelX = Math.floor(rotU * 34);
      const parcelY = Math.floor(rotV * 34);
      const hedge =
        cls === 1 &&
        (Math.abs((rotU * 34) % 1 - 0.5) > 0.45 || Math.abs((rotV * 34) % 1 - 0.5) > 0.45);
      const parcelHash = ((parcelX * 37 + parcelY * 73) & 255) / 255;
      const cropVigor = cls === 1 ? (hedge ? 0.55 : 0.62 + parcelHash * 0.55) : 1.0;

      // Fine urban street grid & rooftops
      const streetGrid =
        cls === 2 &&
        (Math.abs((u * 78) % 1 - 0.5) < 0.14 || Math.abs((v * 78) % 1 - 0.5) < 0.14);
      const roofTone = cls === 2 && !streetGrid ? 0.85 + (((Math.floor(u * 78) * 19 + Math.floor(v * 78) * 41) % 9) / 8) * 0.32 : 1.0;

      // Desert wadi drainage channels (darker gravel channels + bright limestone ridges)
      const wadiChannel = cls === 5 ? Math.pow(wadi, 1.4) : 0;

      const ref = REFERENCE_CURVES[cls];
      const mod = (0.86 + nFine * 0.26) * roofTone;

      const bands: [number, number, number, number, number, number, number] = [
        ref[0] * mod,
        ref[1] * mod * (cls === 1 ? 0.86 + 0.18 * cropVigor : 1),
        ref[2] * mod * (cls === 1 ? 1.18 - 0.28 * cropVigor : 1),
        ref[3] * mod * cropVigor,
        ref[4] * mod * cropVigor,
        ref[5] * mod,
        ref[6] * mod,
      ];

      if (streetGrid) {
        for (let k = 0; k < 7; k++) bands[k] *= 0.62;
      }
      if (cls === 5) {
        const wadiMod = 0.75 + wadiChannel * 0.45;
        for (let k = 0; k < 7; k++) bands[k] *= wadiMod;
      }

      for (let k = 0; k < 7; k++) {
        bands[k] = Math.max(0.002, Math.min(0.58, bands[k]));
        bandsFloat[idx * 7 + k] = bands[k];
      }

      // Land Surface Temperature (LST °C)
      let lst = 28.0;
      if (cls === 0) lst = 21.0 + nFine * 1.4;
      else if (cls === 1) lst = 24.8 + (1 - cropVigor) * 5.8 + nFine * 1.8;
      else if (cls === 2) lst = 37.8 + nMed * 5.4 - (streetGrid ? 1.9 : 0);
      else if (cls === 3) lst = 49.0 + nFine * 6.2;
      else if (cls === 4) lst = 43.2 + nFine * 2.2;
      else lst = 39.5 + wadiChannel * 5.2;
      lstFloat[idx] = lst;

      // SAR C-Band Backscatter (VV dB)
      let sarCleanDb = -12.0;
      if (cls === 0) sarCleanDb = -21.8 + nFine * 2.0;
      else if (cls === 1) sarCleanDb = -11.5 + cropVigor * 3.4 + nFine * 1.8;
      else if (cls === 2) sarCleanDb = streetGrid ? -14.2 : -3.2 + roofTone * 2.4 + nFine * 3.5;
      else if (cls === 3) sarCleanDb = -0.8 + nFine * 3.8;
      else if (cls === 4) sarCleanDb = onBridge1 || onBridge2 ? -4.5 : -15.5 + nFine * 1.6;
      else sarCleanDb = -11.2 + wadiChannel * 6.5;

      const speckleDb = (rand() - 0.5) * 6.4;
      const sarRawDb = Math.max(-24, Math.min(4, sarCleanDb + speckleDb));
      sarFloat[idx] = sarCleanDb;

      // InSAR Millimeter Subsidence Bowls
      const distSub1 = Math.hypot(u - 0.72, v - 0.48);
      const distSub2 = Math.hypot(u - 0.62, v - 0.25);
      const subBowl =
        Math.exp(-Math.pow(distSub1 / 0.15, 2)) * -19.2 +
        Math.exp(-Math.pow(distSub2 / 0.11, 2)) * -10.5;
      const insarMmYr = cls === 0 ? 0 : subBowl + (nMed - 0.5) * 1.2;
      insarFloat[idx] = insarMmYr;

      const scaleRefl = (r: number) => Math.max(0, Math.min(255, Math.round((r / 0.6) * 255)));
      b1[idx * 4] = scaleRefl(bands[0]);
      b1[idx * 4 + 1] = scaleRefl(bands[1]);
      b1[idx * 4 + 2] = scaleRefl(bands[2]);
      b1[idx * 4 + 3] = scaleRefl(bands[3]);

      b2[idx * 4] = scaleRefl(bands[4]);
      b2[idx * 4 + 1] = scaleRefl(bands[5]);
      b2[idx * 4 + 2] = scaleRefl(bands[6]);
      b2[idx * 4 + 3] = Math.max(0, Math.min(255, Math.round(((lst - 18) / 40) * 255)));

      const normDb = (db: number) => Math.max(0, Math.min(255, Math.round(((db + 24) / 28) * 255)));
      rad[idx * 4] = normDb(sarRawDb);
      rad[idx * 4 + 1] = normDb(sarCleanDb);
      rad[idx * 4 + 2] = Math.round(((Math.abs(insarMmYr) * 0.24) % 1.0) * 255);
      rad[idx * 4 + 3] = Math.round((cls / 5) * 255);

      const elev =
        cls === 0
          ? 8
          : cls === 5
            ? 145 + wadiChannel * 100
            : cls === 2 && !streetGrid
              ? 78 + roofTone * 35
              : 38 + nMed * 25;
      dem[idx * 4] = dem[idx * 4 + 1] = dem[idx * 4 + 2] = Math.min(255, Math.round(elev));
      dem[idx * 4 + 3] = 255;
    }
  }

  const mkTex = (data: Uint8Array) => {
    const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  };

  const totalKm2 = RS_DOMAIN_KM * RS_DOMAIN_KM;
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
    const ndvi = (nir - red) / (nir + red + 1e-5);
    const ndwi = (green - nir) / (green + nir + 1e-5);

    return {
      u: cu,
      v: cv,
      lulcId: cls,
      lulcName: LULC_META[cls].name,
      bands7,
      ndvi,
      ndwi,
      lstC: lstFloat[idx],
      sarDb: sarFloat[idx],
      insarMmYr: insarFloat[idx],
    };
  };

  return {
    texBands1: mkTex(b1),
    texBands2: mkTex(b2),
    texRadarAi: mkTex(rad),
    texDem: mkTex(dem),
    lulcStats,
    samplePixel,
  };
}
