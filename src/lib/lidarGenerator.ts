import * as THREE from 'three';
import { fbm2D, ridgedFbm2D, seededRandom } from './noise';

export const LIDAR_TOTAL_POINTS = 220000;
export const LIDAR_DOMAIN_M = 240; // 240m x 240m
export const LIDAR_WORLD_SCALE = 0.5; // 1 world unit = 2 meters -> -60..60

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
}

function canalCenterX(zM: number): number {
  return 18 + Math.sin(zM * 0.025) * 14;
}

function terrainHeightM(xM: number, zM: number): number {
  const cx = canalCenterX(zM);
  const dCanal = Math.abs(xM - cx);
  if (dCanal < 14) {
    const t = dCanal / 14;
    return 4.0 + 4.5 * t * t;
  }
  const ridge = xM < -38 ? ridgedFbm2D((xM + 120) * 0.015, (zM + 120) * 0.015, 3) * 28 : 0;
  const rolling = fbm2D((xM + 120) * 0.012, (zM + 120) * 0.012, 4, 2.0, 0.5, 313) * 14;
  return 8.5 + rolling + ridge;
}

/**
 * Generates 220,000 realistic multi-return airborne LiDAR points across terrain,
 * buildings, suspension bridge, powerlines & tree canopies.
 */
export function generateLidarPointCloud(): LidarCloudData {
  const N = LIDAR_TOTAL_POINTS;
  const positions = new Float32Array(N * 3);
  const elevationsM = new Float32Array(N);
  const elevNorm = new Float32Array(N);
  const classes = new Float32Array(N);
  const intensities = new Float32Array(N);

  const rand = seededRandom(7788);
  let idx = 0;

  const pushPoint = (
    xM: number,
    yM: number,
    zM: number,
    cls: AsprsClassId,
    intensity: number
  ) => {
    if (idx >= N) return;
    positions[idx * 3] = xM * LIDAR_WORLD_SCALE;
    positions[idx * 3 + 1] = yM * LIDAR_WORLD_SCALE;
    positions[idx * 3 + 2] = zM * LIDAR_WORLD_SCALE;
    elevationsM[idx] = yM;
    classes[idx] = cls;
    intensities[idx] = Math.max(0.05, Math.min(1.0, intensity));
    idx++;
  };

  // 1. Bare-Earth Ground (78,000 pts) + Water Surface (14,000 pts)
  for (let i = 0; i < 92000; i++) {
    const xM = (rand() - 0.5) * LIDAR_DOMAIN_M;
    const zM = (rand() - 0.5) * LIDAR_DOMAIN_M;
    const cx = canalCenterX(zM);
    const dCanal = Math.abs(xM - cx);
    const yM = terrainHeightM(xM, zM) + (rand() - 0.5) * 0.25;

    if (dCanal < 12.5) {
      // Water specular returns (sparser / lower intensity)
      if (rand() > 0.35) {
        pushPoint(xM, 4.2 + (rand() - 0.5) * 0.12, zM, 9, 0.12 + rand() * 0.15);
      } else {
        pushPoint(xM, yM, zM, 2, 0.35 + rand() * 0.2);
      }
    } else {
      const roadLine = Math.abs(zM) < 6.5 || Math.abs(xM + 26) < 4.5;
      pushPoint(xM, yM, zM, 2, roadLine ? 0.26 + rand() * 0.12 : 0.45 + rand() * 0.25);
    }
  }

  // 2. Multi-Story Urban Buildings (42,000 pts across 14 structured buildings)
  const bSpecs = [
    { x: -34, z: -48, w: 22, d: 18, h: 32 },
    { x: -36, z: -18, w: 20, d: 22, h: 46 },
    { x: -34, z: 24, w: 24, d: 18, h: 28 },
    { x: -66, z: -32, w: 18, d: 24, h: 24 },
    { x: -64, z: 32, w: 20, d: 20, h: 36 },
    { x: -10, z: -56, w: 16, d: 18, h: 22 },
    { x: -12, z: 48, w: 18, d: 16, h: 26 },
    { x: 58, z: -52, w: 22, d: 20, h: 38 },
    { x: 62, z: -18, w: 20, d: 22, h: 52 },
    { x: 58, z: 26, w: 24, d: 20, h: 30 },
    { x: 92, z: -28, w: 18, d: 22, h: 24 },
    { x: 90, z: 36, w: 20, d: 18, h: 28 },
  ];
  const ptsPerBuilding = 3400;
  bSpecs.forEach((b) => {
    const base = terrainHeightM(b.x, b.z);
    for (let i = 0; i < ptsPerBuilding; i++) {
      const face = rand();
      let px = b.x;
      let py = base;
      let pz = b.z;
      let inten = 0.72;

      if (face < 0.56) {
        // Roof & rooftop mechanical penthouse
        px += (rand() - 0.5) * b.w;
        pz += (rand() - 0.5) * b.d;
        const onPenthouse = Math.abs(px - b.x) < b.w * 0.25 && Math.abs(pz - b.z) < b.d * 0.25;
        py = base + b.h + (onPenthouse ? 4.2 : 0) + (rand() - 0.5) * 0.2;
        inten = 0.78 + rand() * 0.18;
      } else {
        // Facades (laser oblique side hits)
        const side = Math.floor(rand() * 4);
        py = base + rand() * b.h;
        if (side === 0) {
          px = b.x - b.w / 2;
          pz += (rand() - 0.5) * b.d;
        } else if (side === 1) {
          px = b.x + b.w / 2;
          pz += (rand() - 0.5) * b.d;
        } else if (side === 2) {
          pz = b.z - b.d / 2;
          px += (rand() - 0.5) * b.w;
        } else {
          pz = b.z + b.d / 2;
          px += (rand() - 0.5) * b.w;
        }
        inten = 0.55 + rand() * 0.25;
      }
      pushPoint(px, py, pz, 6, inten);
    }
  });

  // 3. Suspension Bridge spanning the canal at z = 0 (16,000 pts)
  const bridgeCx = canalCenterX(0);
  for (let i = 0; i < 16000; i++) {
    const r = rand();
    if (r < 0.55) {
      // Deck span (-40 to +70 across canal)
      const xM = bridgeCx - 38 + rand() * 76;
      const zM = (rand() - 0.5) * 11;
      const arch = Math.cos(((xM - bridgeCx) / 38) * (Math.PI / 2)) * 3.0;
      pushPoint(xM, 17.5 + arch + (rand() - 0.5) * 0.2, zM, 6, 0.68);
    } else if (r < 0.78) {
      // Dual suspension towers at bridgeCx +/- 16
      const side = rand() > 0.5 ? 16 : -16;
      const zLeg = rand() > 0.5 ? 5.2 : -5.2;
      const h = rand() * 34;
      pushPoint(bridgeCx + side + (rand() - 0.5) * 1.4, 10 + h, zLeg + (rand() - 0.5) * 1.4, 6, 0.85);
    } else {
      // Main parabolic suspension cables
      const t = rand() * 2 - 1; // -1..1
      const xM = bridgeCx + t * 36;
      const zCable = rand() > 0.5 ? 5.2 : -5.2;
      const sag = Math.abs(t) < 0.44
        ? 44 - 19 * Math.cos((t / 0.44) * (Math.PI / 2))
        : 44 - (Math.abs(t) - 0.44) * 44;
      pushPoint(xM, sag + (rand() - 0.5) * 0.25, zCable + (rand() - 0.5) * 0.3, 6, 0.9);
    }
  }

  // 4. High-Voltage Lattice Towers & Catenary Powerlines (14,000 pts)
  const pylonZ = [-96, -32, 32, 96];
  const pylonX = 82;
  // Lattice towers
  pylonZ.forEach((pz) => {
    const base = terrainHeightM(pylonX, pz);
    for (let i = 0; i < 1200; i++) {
      const hFrac = rand();
      const yM = base + hFrac * 34;
      const taper = 1 - hFrac * 0.65;
      const legX = (rand() > 0.5 ? 1 : -1) * 3.2 * taper;
      const legZ = (rand() > 0.5 ? 1 : -1) * 3.2 * taper;
      const onCrossArm = hFrac > 0.78 && rand() > 0.5;
      if (onCrossArm) {
        pushPoint(pylonX + (rand() - 0.5) * 14, base + 28 + (rand() > 0.5 ? 4 : 0), pz + (rand() - 0.5) * 0.8, 14, 0.94);
      } else {
        pushPoint(pylonX + legX + (rand() - 0.5) * 0.5, yM, pz + legZ + (rand() - 0.5) * 0.5, 14, 0.9);
      }
    }
  });
  // Catenary sagging wires between towers
  for (let s = 0; s < pylonZ.length - 1; s++) {
    const z0 = pylonZ[s];
    const z1 = pylonZ[s + 1];
    const b0 = terrainHeightM(pylonX, z0) + 30;
    const b1 = terrainHeightM(pylonX, z1) + 30;
    [-5.5, 0, 5.5].forEach((xOff) => {
      for (let i = 0; i < 950; i++) {
        const u = rand();
        const zM = z0 + (z1 - z0) * u;
        const sag = Math.sin(u * Math.PI) * 5.2;
        const yM = b0 + (b1 - b0) * u - sag + (rand() - 0.5) * 0.15;
        pushPoint(pylonX + xOff + (rand() - 0.5) * 0.12, yM, zM, 14, 0.98);
      }
    });
  }

  // 5. Lush Multi-Return Tree Canopies & Riparian Groves (remaining pts up to 220,000)
  const treeCenters: Array<{ x: number; z: number; r: number; h: number }> = [];
  for (let i = 0; i < 165; i++) {
    const zM = (rand() - 0.5) * 224;
    const cx = canalCenterX(zM);
    const alongBank = i < 75;
    const xM = alongBank
      ? cx + (rand() > 0.5 ? 1 : -1) * (15 + rand() * 9)
      : (rand() - 0.5) * 215;
    // Skip bridge & building footprints
    if (Math.abs(zM) < 9) continue;
    if (Math.abs(xM - cx) < 13.5) continue;
    const insideBld = bSpecs.some(
      (b) => Math.abs(xM - b.x) < b.w * 0.68 && Math.abs(zM - b.z) < b.d * 0.68
    );
    if (insideBld) continue;

    treeCenters.push({
      x: xM,
      z: zM,
      r: 3.2 + rand() * 4.4,
      h: 7.5 + rand() * 11.5,
    });
  }

  while (idx < N) {
    const tr = treeCenters[idx % treeCenters.length];
    const base = terrainHeightM(tr.x, tr.z);
    // Volumetric spherical/ellipsoidal foliage point distribution
    const th = rand() * Math.PI * 2;
    const ph = Math.acos(2 * rand() - 1);
    const rad = Math.cbrt(rand()) * tr.r;
    const px = tr.x + rad * Math.sin(ph) * Math.cos(th);
    const pz = tr.z + rad * Math.sin(ph) * Math.sin(th);
    const py = base + tr.h * 0.58 + rad * Math.cos(ph) * 0.72;
    pushPoint(px, py, pz, 5, 0.42 + rand() * 0.45);
  }

  // Shuffle points slightly via deterministic stride permutation so Point Budget slider thins uniformly!
  // (Swap chunks deterministically so reducing drawRange from 220k -> 50k thins density evenly across the whole scene)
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

  return {
    geometry,
    positions: outPos,
    elevationsM: outElevM,
    classes: outCls,
    intensities: outInten,
    minElevM,
    maxElevM,
  };
}
