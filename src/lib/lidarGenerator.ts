import * as THREE from 'three';
import type { RealTerrainPatch } from './demSampler';
import { fbm2D, ridgedFbm2D, seededRandom } from './noise';
import type { OsmFeatureCollection } from './osmOverpass';

export const LIDAR_TOTAL_POINTS = 220000;
export const LIDAR_WORLD_SPAN = 120; // -60..+60 world units

export type AsprsClassId = 2 | 5 | 6 | 9 | 14;

export interface AsprsClassInfo {
  id: AsprsClassId;
  code: string;
  label: string;
  color: string;
}

export const ASPRS_CLASSES: AsprsClassInfo[] = [
  { id: 2, code: 'CLS 2', label: 'Ground / Bare Earth', color: '#a16207' },
  { id: 5, code: 'CLS 3-5', label: 'Low / High Vegetation', color: '#22c55e' },
  { id: 6, code: 'CLS 6', label: 'Buildings & Bridge', color: '#38bdf8' },
  { id: 9, code: 'CLS 9', label: 'Water Surface', color: '#2563eb' },
  { id: 14, code: 'CLS 14', label: 'Wire / Powerlines', color: '#f59e0b' },
];

export interface LidarCloudData {
  geometry: THREE.BufferGeometry;
  positions: Float32Array;
  elevationsM: Float32Array;
  classes: Float32Array;
  intensities: Float32Array;
  minElevM: number;
  maxElevM: number;
  centerWorldY: number;
  osmBuildingsCount: number;
  extentKm: number;
  isLiveDem: boolean;
}

/**
 * Generates 220,000 multi-return LiDAR points anchored to real AWS Terrarium DEM,
 * Esri satellite surface classes, and real OpenStreetMap building footprints for any (lat, lon, extentKm).
 */
export function generateLidarPointCloud(
  extentKm: number,
  realPatch: RealTerrainPatch | null,
  osmData: OsmFeatureCollection | null = null
): LidarCloudData {
  const N = LIDAR_TOTAL_POINTS;
  const positions = new Float32Array(N * 3);
  const elevationsM = new Float32Array(N);
  const elevNorm = new Float32Array(N);
  const classes = new Float32Array(N);
  const intensities = new Float32Array(N);

  const rand = seededRandom(7788);
  const useLive = Boolean(realPatch && realPatch.isLiveData);
  const metersPerWorld = (extentKm * 1000) / LIDAR_WORLD_SPAN;

  const minGroundM = realPatch?.minElevM ?? 8;
  const maxGroundM = realPatch?.maxElevM ?? 54;
  // Realistic vertical scale without exaggerating gentle urban deltas into spiky mountains
  const groundSpanM = Math.max(25, maxGroundM - minGroundM);
  const verticalVisualScale = Math.min(0.42, 22 / groundSpanM);

  const sampleGroundM = (wx: number, wz: number): { elevM: number; isWater: boolean; isVeg: boolean; isUrban: boolean } => {
    const u = Math.max(0, Math.min(1, wx / LIDAR_WORLD_SPAN + 0.5));
    const v = Math.max(0, Math.min(1, wz / LIDAR_WORLD_SPAN + 0.5));

    if (useLive && realPatch) {
      const elevM = realPatch.sampleElevNorm(u, v);
      const [r, g, b] = realPatch.sampleRgbNorm(u, v);
      const lum = (r + g + b) / 3;
      const isWater = lum < 70 && b >= r - 2 && (b > r + 4 || lum < 42);
      const isVeg = !isWater && g > r + 6 && g >= b - 4 && lum < 175;
      const isUrban = !isWater && !isVeg && Math.abs(r - b) < 28 && lum > 82;
      return { elevM, isWater, isVeg, isUrban };
    }

    const cx = 10 + Math.sin(wz * 0.05) * 7;
    const dCanal = Math.abs(wx - cx);
    const ridge = wx < -20 ? ridgedFbm2D((wx + 60) * 0.03, (wz + 60) * 0.03, 3) * 24 : 0;
    const rolling = fbm2D((wx + 60) * 0.024, (wz + 60) * 0.024, 4, 2.0, 0.5, 313) * 14;
    const elevM = dCanal < 6.5 ? 6.0 : 12 + rolling + ridge;
    return {
      elevM,
      isWater: dCanal < 6.0,
      isVeg: dCanal >= 6.0 && dCanal < 12.0,
      isUrban: dCanal >= 12.0 && wx > -25,
    };
  };

  let idx = 0;
  const pushPoint = (
    wx: number,
    realYM: number,
    wz: number,
    cls: AsprsClassId,
    intensity: number,
    extraWorldY = 0
  ) => {
    if (idx >= N) return;
    positions[idx * 3] = wx;
    positions[idx * 3 + 1] = 2.0 + (realYM - minGroundM) * verticalVisualScale + extraWorldY;
    positions[idx * 3 + 2] = wz;
    elevationsM[idx] = realYM;
    classes[idx] = cls;
    intensities[idx] = Math.max(0.05, Math.min(1.0, intensity));
    idx++;
  };

  // Scale feature world footprint relative to extentKm so buildings/trees look realistic
  const featureScale = Math.max(0.42, Math.min(1.15, 16 / Math.max(4, extentKm)));

  // 1. Bare-Earth Ground & Water Surface (105,000 pts)
  const urbanSeeds: Array<{ x: number; z: number; baseM: number }> = [];
  const vegSeeds: Array<{ x: number; z: number; baseM: number }> = [];

  for (let i = 0; i < 105000; i++) {
    const wx = (rand() - 0.5) * LIDAR_WORLD_SPAN;
    const wz = (rand() - 0.5) * LIDAR_WORLD_SPAN;
    const g = sampleGroundM(wx, wz);

    if (g.isWater) {
      pushPoint(wx, g.elevM + (rand() - 0.5) * 0.15, wz, 9, 0.14 + rand() * 0.14);
    } else {
      pushPoint(wx, g.elevM + (rand() - 0.5) * 0.3, wz, 2, 0.42 + rand() * 0.28);
      if (g.isUrban && urbanSeeds.length < 36 && rand() < 0.008) {
        urbanSeeds.push({ x: wx, z: wz, baseM: g.elevM });
      }
      if (g.isVeg && vegSeeds.length < 180 && rand() < 0.025) {
        vegSeeds.push({ x: wx, z: wz, baseM: g.elevM });
      }
    }
  }

  // Ensure vegetation populates even in sparse arid areas; only invent fallback urban seeds if NO OSM buildings exist
  const osmBlds = (osmData?.buildings ?? []).filter((b) => {
    const wx = b.centroidEastM / metersPerWorld;
    const wz = -b.centroidNorthM / metersPerWorld;
    return Math.abs(wx) <= 56 && Math.abs(wz) <= 56;
  });

  if (osmBlds.length === 0) {
    while (urbanSeeds.length < 18) {
      const wx = (rand() - 0.5) * 85;
      const wz = (rand() - 0.5) * 85;
      const g = sampleGroundM(wx, wz);
      if (!g.isWater) urbanSeeds.push({ x: wx, z: wz, baseM: g.elevM });
    }
  }
  while (vegSeeds.length < 110) {
    const wx = (rand() - 0.5) * 106;
    const wz = (rand() - 0.5) * 106;
    const g = sampleGroundM(wx, wz);
    if (!g.isWater) vegSeeds.push({ x: wx, z: wz, baseM: g.elevM });
  }

  // 2. Real OSM Buildings (CLS 6) OR Satellite-Seeded Structures (50,000 pts)
  const totalBuildingPts = 50000;
  if (osmBlds.length > 0) {
    const selectedBlds = osmBlds.slice(0, 140);
    const ptsEach = Math.max(60, Math.floor(totalBuildingPts / selectedBlds.length));
    selectedBlds.forEach((b) => {
      const polyW = b.polygonMeters.map(
        ([e, n]) => [e / metersPerWorld, -n / metersPerWorld] as [number, number]
      );
      if (polyW.length < 3) return;
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      polyW.forEach(([px, pz]) => {
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (pz < minZ) minZ = pz;
        if (pz > maxZ) maxZ = pz;
      });
      const cx = (minX + maxX) / 2;
      const cz = (minZ + maxZ) / 2;
      const baseM = sampleGroundM(cx, cz).elevM;
      const bhWorld = Math.max(1.2, Math.min(18, b.heightM / Math.max(2.8, metersPerWorld * 0.45)));

      for (let i = 0; i < ptsEach; i++) {
        const edgeIdx = Math.floor(rand() * polyW.length);
        const [x0, z0] = polyW[edgeIdx];
        const [x1, z1] = polyW[(edgeIdx + 1) % polyW.length];
        const s = rand();
        if (rand() < 0.62) {
          // Roof return inside triangle fan (centroid -> edge)
          const rSqrt = Math.sqrt(rand());
          const rx = cx + rSqrt * (x0 + (x1 - x0) * s - cx);
          const rz = cz + rSqrt * (z0 + (z1 - z0) * s - cz);
          pushPoint(rx, baseM + b.heightM, rz, 6, 0.78 + rand() * 0.16, bhWorld);
        } else {
          // Vertical wall return along true building edge
          const hFrac = rand();
          const wx = x0 + (x1 - x0) * s;
          const wz = z0 + (z1 - z0) * s;
          pushPoint(wx, baseM + hFrac * b.heightM, wz, 6, 0.56 + rand() * 0.24, hFrac * bhWorld);
        }
      }
    });
  } else if (urbanSeeds.length > 0) {
    const bPointsEach = Math.floor(totalBuildingPts / urbanSeeds.length);
    urbanSeeds.forEach((b) => {
      const bw = (4.5 + rand() * 6.0) * featureScale;
      const bd = (4.5 + rand() * 6.0) * featureScale;
      const bhM = 12 + rand() * 24;
      const bhWorld = Math.max(2.2, Math.min(14, bhM * 0.32 * featureScale));

      for (let i = 0; i < bPointsEach; i++) {
        const face = rand();
        let px = b.x;
        let pz = b.z;
        let hFrac = 1.0;
        let inten = 0.78;

        if (face < 0.58) {
          px += (rand() - 0.5) * bw;
          pz += (rand() - 0.5) * bd;
          hFrac = 1.0;
        } else {
          const side = Math.floor(rand() * 4);
          hFrac = rand();
          if (side === 0) {
            px = b.x - bw / 2;
            pz += (rand() - 0.5) * bd;
          } else if (side === 1) {
            px = b.x + bw / 2;
            pz += (rand() - 0.5) * bd;
          } else if (side === 2) {
            pz = b.z - bd / 2;
            px += (rand() - 0.5) * bw;
          } else {
            pz = b.z + bd / 2;
            px += (rand() - 0.5) * bw;
          }
          inten = 0.56 + rand() * 0.24;
        }
        pushPoint(px, b.baseM + hFrac * bhM, pz, 6, inten, hFrac * bhWorld);
      }
    });
  }

  // 3. Corridor Powerlines (CLS 14) ONLY at local urban corridor scale (<= 8 km) without OSM clutter
  if (extentKm <= 8) {
    const pylonZs = [-46, -15, 15, 46];
    const pylonX = 40;
    pylonZs.forEach((pz) => {
      const baseM = sampleGroundM(pylonX, pz).elevM;
      for (let i = 0; i < 900; i++) {
        const hf = rand();
        const taper = 1 - hf * 0.65;
        const lx = (rand() > 0.5 ? 1 : -1) * 1.4 * taper;
        const lz = (rand() > 0.5 ? 1 : -1) * 1.4 * taper;
        pushPoint(
          pylonX + lx + (rand() - 0.5) * 0.2,
          baseM + hf * 24,
          pz + lz + (rand() - 0.5) * 0.2,
          14,
          0.92,
          hf * 8.2
        );
      }
    });
    for (let s = 0; s < pylonZs.length - 1; s++) {
      const z0 = pylonZs[s];
      const z1 = pylonZs[s + 1];
      const b0 = sampleGroundM(pylonX, z0).elevM + 21;
      const b1 = sampleGroundM(pylonX, z1).elevM + 21;
      [-2.2, 0, 2.2].forEach((xOff) => {
        for (let i = 0; i < 850; i++) {
          const u = rand();
          const wz = z0 + (z1 - z0) * u;
          const sagM = Math.sin(u * Math.PI) * 3.5;
          const sagW = Math.sin(u * Math.PI) * 1.2;
          pushPoint(
            pylonX + xOff + (rand() - 0.5) * 0.08,
            b0 + (b1 - b0) * u - sagM,
            wz,
            14,
            0.98,
            7.4 - sagW
          );
        }
      });
    }
  }

  // 4. Multi-Return Vegetation Canopies (fill remaining up to 220,000 pts)
  while (idx < N) {
    const tr = vegSeeds[idx % vegSeeds.length];
    const th = rand() * Math.PI * 2;
    const ph = Math.acos(2 * rand() - 1);
    const rad = Math.cbrt(rand()) * (2.2 * featureScale + 0.8);
    const px = tr.x + rad * Math.sin(ph) * Math.cos(th);
    const pz = tr.z + rad * Math.sin(ph) * Math.sin(th);
    const hM = 5.5 + (rad * Math.cos(ph) + 2) * 2.1;
    pushPoint(px, tr.baseM + Math.max(1, hM), pz, 5, 0.42 + rand() * 0.45, 2.8 + rad * Math.cos(ph) * 0.7);
  }

  // Deterministic stride permutation so Point Budget slider thins uniformly
  const stride = 7919;
  const outPos = new Float32Array(N * 3);
  const outElevM = new Float32Array(N);
  const outCls = new Float32Array(N);
  const outInten = new Float32Array(N);

  let minElevM = Infinity;
  let maxElevM = -Infinity;
  for (let i = 0; i < N; i++) {
    if (elevationsM[i] < minElevM) minElevM = elevationsM[i];
    if (elevationsM[i] > maxElevM) maxElevM = elevationsM[i];
  }
  const elevSpan = Math.max(1, maxElevM - minElevM);

  for (let i = 0; i < N; i++) {
    const src = (i * stride) % N;
    outPos[i * 3] = positions[src * 3];
    outPos[i * 3 + 1] = positions[src * 3 + 1];
    outPos[i * 3 + 2] = positions[src * 3 + 2];
    outElevM[i] = elevationsM[src];
    elevNorm[i] = (elevationsM[src] - minElevM) / elevSpan;
    outCls[i] = classes[src];
    outInten[i] = intensities[src];
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  geometry.setAttribute('aElevNorm', new THREE.BufferAttribute(elevNorm, 1));
  geometry.setAttribute('aClass', new THREE.BufferAttribute(outCls, 1));
  geometry.setAttribute('aIntensity', new THREE.BufferAttribute(outInten, 1));

  const centerElevM = sampleGroundM(0, 0).elevM;
  const centerWorldY = 2.0 + (centerElevM - minGroundM) * verticalVisualScale;

  return {
    geometry,
    positions: outPos,
    elevationsM: outElevM,
    classes: outCls,
    intensities: outInten,
    minElevM,
    maxElevM,
    centerWorldY,
    osmBuildingsCount: osmBlds.length,
    extentKm,
    isLiveDem: useLive,
  };
}
