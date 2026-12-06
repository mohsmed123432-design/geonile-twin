import * as THREE from 'three';
import type { RealTerrainPatch } from './demSampler';
import { latLonToUtm, localMetersToLatLon } from './geodesy';
import { fbm2D, seededRandom } from './noise';

export const TWIN_WORLD_SIZE = 140;

export type LandUseClass =
  | 'Mixed-Use Commercial'
  | 'Residential High-Rise'
  | 'Civic / Smart Hub'
  | 'Solar Utility'
  | 'Campus / Institutional';

export interface TwinBuilding {
  id: string;
  name: string;
  landUse: LandUseClass;
  x: number;
  z: number;
  w: number;
  d: number;
  heightUnits: number;
  baseElevUnits: number;
  heightM: number;
  baseElevM: number;
  roofElevM: number;
  footprintAreaM2: number;
  insarSubsidenceMmYr: number;
  solarPotentialMWhYr: number;
  populationEst: number;
  hasSolarRoof: boolean;
  hasCrown: boolean;
  colorHex: string;
  latDeg: number;
  lonDeg: number;
  utmFormatted: string;
}

export interface TwinSensor {
  id: string;
  name: string;
  sensorKind:
    | 'Air Quality PM2.5'
    | 'Hydro Gauge'
    | 'InSAR Reflector'
    | 'Solar Pyranometer';
  x: number;
  y: number;
  z: number;
  reading: string;
  status: 'NOMINAL' | 'ELEVATED';
  latDeg: number;
  lonDeg: number;
  utmFormatted: string;
}

export interface TwinParcel {
  id: string;
  name: string;
  landUse: LandUseClass | 'Green Parkland';
  x: number;
  z: number;
  w: number;
  d: number;
  y: number;
  colorHex: string;
  areaM2: number;
  latDeg: number;
  lonDeg: number;
  utmFormatted: string;
}

export type SelectedTwinFeature =
  | { kind: 'BUILDING'; data: TwinBuilding }
  | { kind: 'SENSOR'; data: TwinSensor }
  | { kind: 'PARCEL'; data: TwinParcel };

export interface DigitalTwinSceneData {
  originLat: number;
  originLon: number;
  extentKm: number;
  metersPerUnit: number;
  baseDatumM: number;
  isLiveDem: boolean;
  terrainTexture: THREE.DataTexture | null;
  sampleDemMeters: (x: number, z: number) => number;
  metersToUnits: (m: number) => number;
  buildings: TwinBuilding[];
  parcels: TwinParcel[];
  sensors: TwinSensor[];
  contourVertices: number[];
}

export function nileCenterX(z: number): number {
  return 16 + Math.sin(z * 0.032) * 8.5 + Math.cos(z * 0.015) * 3.0;
}

export function generateDigitalTwinSceneData(
  originLat: number,
  originLon: number,
  extentKm: number,
  realPatch: RealTerrainPatch | null
): DigitalTwinSceneData {
  const rand = seededRandom(3636);
  const metersPerUnit = (extentKm * 1000) / TWIN_WORLD_SIZE;
  const useLive = Boolean(realPatch && realPatch.isLiveData);

  const baseDatumM = useLive && realPatch ? realPatch.minElevM : 18.0;
  const reliefSpanM = useLive && realPatch ? Math.max(18, realPatch.maxElevM - realPatch.minElevM) : 24;
  // Adaptive vertical exaggeration so mountains & flat deltas both read clearly
  const unitsPerMeter = Math.min(0.28, 22 / reliefSpanM);

  const metersToUnits = (m: number): number => (m - baseDatumM) * unitsPerMeter;

  const sampleDemMeters = (x: number, z: number): number => {
    if (useLive && realPatch) {
      const u = Math.max(0, Math.min(1, x / TWIN_WORLD_SIZE + 0.5));
      const v = Math.max(0, Math.min(1, z / TWIN_WORLD_SIZE + 0.5));
      return realPatch.sampleElevNorm(u, v);
    }
    const rx = nileCenterX(z);
    const distRiver = Math.abs(x - rx);
    if (distRiver < 8.5) {
      const t = distRiver / 8.5;
      return 18.0 - 3.2 * (1 - t * t);
    }
    const bankDist = distRiver - 8.5;
    const floodplain = Math.min(7.5, bankDist * 0.16);
    const plateau = x < -26 ? Math.pow((-26 - x) / 44, 1.45) * 18.0 : 0;
    const micro = fbm2D(x * 0.035 + 4.1, z * 0.035 + 2.3, 4, 2.0, 0.5, 222) * 3.8;
    return 19.2 + floodplain + plateau + micro;
  };

  const isWaterCell = (x: number, z: number): boolean => {
    if (useLive && realPatch) {
      const u = Math.max(0, Math.min(1, x / TWIN_WORLD_SIZE + 0.5));
      const v = Math.max(0, Math.min(1, z / TWIN_WORLD_SIZE + 0.5));
      const [r, g, b] = realPatch.sampleRgbNorm(u, v);
      const lum = (r + g + b) / 3;
      return lum < 70 && b >= r - 2 && (b > r + 4 || lum < 40);
    }
    return Math.abs(x - nileCenterX(z)) < 11.5;
  };

  // Build crisp 256x256 RGB DataTexture from real Esri satellite imagery
  let terrainTexture: THREE.DataTexture | null = null;
  if (useLive && realPatch) {
    const S = realPatch.gridSize;
    const rgba = new Uint8Array(S * S * 4);
    for (let i = 0; i < S * S; i++) {
      rgba[i * 4] = realPatch.opticalRgb[i * 3];
      rgba[i * 4 + 1] = realPatch.opticalRgb[i * 3 + 1];
      rgba[i * 4 + 2] = realPatch.opticalRgb[i * 3 + 2];
      rgba[i * 4 + 3] = 255;
    }
    terrainTexture = new THREE.DataTexture(rgba, S, S, THREE.RGBAFormat);
    terrainTexture.colorSpace = THREE.SRGBColorSpace;
    terrainTexture.magFilter = THREE.LinearFilter;
    terrainTexture.minFilter = THREE.LinearFilter;
    terrainTexture.needsUpdate = true;
  }

  // 1. Buildings (up to 165 LoD2 procedural buildings scaled cleanly to extent)
  const buildings: TwinBuilding[] = [];
  const scaleFactor = Math.max(0.45, Math.min(1.15, 16 / Math.max(4, extentKm)));
  let bIdx = 1;

  for (let gx = -56; gx <= 56; gx += 8.0) {
    for (let gz = -56; gz <= 56; gz += 8.0) {
      const x = gx + (rand() - 0.5) * 2.0;
      const z = gz + (rand() - 0.5) * 2.0;

      if (isWaterCell(x, z)) continue;
      if (Math.abs(z + 18) < 4.2 || Math.abs(z - 22) < 4.2) continue;
      if (rand() < 0.28) continue;
      if (buildings.length >= 165) break;

      const baseElevM = sampleDemMeters(x, z);
      const baseElevUnits = metersToUnits(baseElevM);

      const nearCenter = Math.hypot(x, z) < 22;
      const landUse: LandUseClass = nearCenter
        ? rand() > 0.4
          ? 'Campus / Institutional'
          : 'Civic / Smart Hub'
        : rand() > 0.65
          ? 'Mixed-Use Commercial'
          : rand() > 0.85
            ? 'Solar Utility'
            : 'Residential High-Rise';

      const w = (2.4 + rand() * 2.4) * scaleFactor;
      const d = (2.4 + rand() * 2.4) * scaleFactor;
      const heightM =
        landUse === 'Mixed-Use Commercial'
          ? 28 + rand() * 58
          : landUse === 'Campus / Institutional'
            ? 18 + rand() * 26
            : landUse === 'Civic / Smart Hub'
              ? 20 + rand() * 30
              : landUse === 'Solar Utility'
                ? 10 + rand() * 10
                : 16 + rand() * 32;

      const heightUnits = Math.max(1.2, (heightM / 18) * 2.2 * scaleFactor);
      const footprintAreaM2 = Math.round(w * metersPerUnit * (d * metersPerUnit));
      const hasSolarRoof = landUse === 'Solar Utility' || rand() > 0.48;
      const solarPotentialMWhYr = Math.round(footprintAreaM2 * (hasSolarRoof ? 0.31 : 0.22));
      const insarSubsidenceMmYr = Number((-0.4 - rand() * 5.2).toFixed(2));

      const { latDeg, lonDeg } = localMetersToLatLon(
        originLat,
        originLon,
        x * metersPerUnit,
        -z * metersPerUnit
      );
      const utm = latLonToUtm(latDeg, lonDeg);

      buildings.push({
        id: `BLD-${utm.zone}${utm.hemisphere}-${String(bIdx++).padStart(4, '0')}`,
        name: `${landUse.split(' ')[0]} Block #${bIdx - 1}`,
        landUse,
        x,
        z,
        w,
        d,
        heightUnits,
        baseElevUnits,
        heightM: Number(heightM.toFixed(1)),
        baseElevM: Number(baseElevM.toFixed(1)),
        roofElevM: Number((baseElevM + heightM).toFixed(1)),
        footprintAreaM2,
        insarSubsidenceMmYr,
        solarPotentialMWhYr,
        populationEst: Math.round((footprintAreaM2 * (heightM / 3.4)) / 48),
        hasSolarRoof,
        hasCrown: heightM > 46,
        colorHex: '#f1f5f9',
        latDeg,
        lonDeg,
        utmFormatted: utm.formatted,
      });
    }
  }

  // 2. Zoning Parcels
  const parcelSpecs = [
    { id: 'PCL-Z01', name: 'Central Smart Campus Sector', landUse: 'Campus / Institutional', x: 0, z: 0, w: 22, d: 22, colorHex: '#059669' },
    { id: 'PCL-Z02', name: 'Commercial Geo-Tech Corridor', landUse: 'Mixed-Use Commercial', x: -26, z: -8, w: 24, d: 30, colorHex: '#2563eb' },
    { id: 'PCL-Z03', name: 'Urban Green Buffer', landUse: 'Green Parkland', x: 26, z: 10, w: 20, d: 34, colorHex: '#10b981' },
    { id: 'PCL-Z04', name: 'Solar Microgrid Reserve', landUse: 'Solar Utility', x: -44, z: 26, w: 20, d: 24, colorHex: '#d97706' },
  ];
  const parcels: TwinParcel[] = parcelSpecs.map((p) => {
    const { latDeg, lonDeg } = localMetersToLatLon(
      originLat,
      originLon,
      p.x * metersPerUnit,
      -p.z * metersPerUnit
    );
    const utm = latLonToUtm(latDeg, lonDeg);
    return {
      ...p,
      landUse: p.landUse as LandUseClass | 'Green Parkland',
      y: metersToUnits(sampleDemMeters(p.x, p.z)) + 0.09,
      areaM2: Math.round(p.w * metersPerUnit * (p.d * metersPerUnit)),
      latDeg,
      lonDeg,
      utmFormatted: utm.formatted,
    };
  });

  // 3. 18 Live IoT Environmental Sensors
  const sensorKinds: TwinSensor['sensorKind'][] = [
    'Air Quality PM2.5',
    'Hydro Gauge',
    'InSAR Reflector',
    'Solar Pyranometer',
  ];
  const sensors: TwinSensor[] = Array.from({ length: 18 }).map((_, idx) => {
    const z = -50 + idx * 5.8;
    const x = -42 + ((idx * 23) % 84);
    const elevM = sampleDemMeters(x, z);
    const { latDeg, lonDeg } = localMetersToLatLon(
      originLat,
      originLon,
      x * metersPerUnit,
      -z * metersPerUnit
    );
    const utm = latLonToUtm(latDeg, lonDeg);
    const kind = sensorKinds[idx % 4];
    const reading =
      kind === 'Air Quality PM2.5'
        ? `${(18 + rand() * 22).toFixed(1)} µg/m³`
        : kind === 'Hydro Gauge'
          ? `${elevM.toFixed(1)} m ASL`
          : kind === 'InSAR Reflector'
            ? `${(-1.1 - rand() * 3.1).toFixed(2)} mm/yr`
            : `${Math.round(790 + rand() * 180)} W/m²`;

    return {
      id: `SNS-${String(idx + 1).padStart(2, '0')}`,
      name: `${kind} Node #${idx + 1}`,
      sensorKind: kind,
      x,
      y: metersToUnits(elevM) + 0.35,
      z,
      reading,
      status: rand() > 0.85 ? 'ELEVATED' : 'NOMINAL',
      latDeg,
      lonDeg,
      utmFormatted: utm.formatted,
    };
  });

  // 4. Elevation Contours
  const contourVertices: number[] = [];
  const step = 2.0;
  const half = TWIN_WORLD_SIZE / 2;
  const elevInterval = Math.max(2.0, reliefSpanM / 12);
  for (let gz = -half; gz < half - step; gz += step) {
    for (let gx = -half; gx < half - step; gx += step) {
      const h00 = sampleDemMeters(gx, gz);
      const h10 = sampleDemMeters(gx + step, gz);
      const h01 = sampleDemMeters(gx, gz + step);
      const level = Math.ceil(Math.min(h00, h10, h01) / elevInterval) * elevInterval;
      if ((h00 < level && h10 >= level) || (h10 < level && h00 >= level)) {
        const t = (level - h00) / (h10 - h00 || 0.001);
        const cx = gx + t * step;
        const cy = metersToUnits(level) + 0.06;
        contourVertices.push(cx, cy, gz, cx + 0.55, cy, gz + 0.55);
      }
      if ((h00 < level && h01 >= level) || (h01 < level && h00 >= level)) {
        const t = (level - h00) / (h01 - h00 || 0.001);
        const cz = gz + t * step;
        const cy = metersToUnits(level) + 0.06;
        contourVertices.push(gx, cy, cz, gx + 0.55, cy, cz + 0.55);
      }
    }
  }

  return {
    originLat,
    originLon,
    extentKm,
    metersPerUnit,
    baseDatumM,
    isLiveDem: useLive,
    terrainTexture,
    sampleDemMeters,
    metersToUnits,
    buildings,
    parcels,
    sensors,
    contourVertices,
  };
}

/**
 * Ray-marches a 360-degree radial Viewshed Dome against site DEM & buildings.
 */
export function buildViewshedGeometry(
  obsX: number,
  obsYUnits: number,
  obsZ: number,
  twinData: DigitalTwinSceneData,
  radiusUnits = 34
): { geometry: THREE.BufferGeometry; visiblePct: number } {
  const numRays = 144;
  const steps = 28;
  const positions: number[] = [];
  const colors: number[] = [];

  let visibleSamples = 0;
  let totalSamples = 0;

  const nearBuildings = twinData.buildings.filter(
    (b) => Math.hypot(b.x - obsX, b.z - obsZ) <= radiusUnits + 6
  );

  for (let r = 0; r < numRays; r++) {
    const a0 = (r / numRays) * Math.PI * 2;
    const a1 = ((r + 1) / numRays) * Math.PI * 2;
    const cos0 = Math.cos(a0);
    const sin0 = Math.sin(a0);
    const cos1 = Math.cos(a1);
    const sin1 = Math.sin(a1);

    let maxSlope = -999;

    for (let s = 1; s <= steps; s++) {
      const d0 = ((s - 1) / steps) * radiusUnits;
      const d1 = (s / steps) * radiusUnits;
      const px = obsX + cos0 * d1;
      const pz = obsZ + sin0 * d1;

      const groundY = twinData.metersToUnits(twinData.sampleDemMeters(px, pz));
      let hitTop = groundY;

      for (let bi = 0; bi < nearBuildings.length; bi++) {
        const b = nearBuildings[bi];
        if (
          Math.abs(px - b.x) <= b.w * 0.52 &&
          Math.abs(pz - b.z) <= b.d * 0.52
        ) {
          const top = b.baseElevUnits + b.heightUnits;
          if (top > hitTop) hitTop = top;
        }
      }

      const slope = (hitTop - obsYUnits) / Math.max(0.5, d1);
      const isVisible = slope >= maxSlope - 0.005;
      if (slope > maxSlope) maxSlope = slope;

      totalSamples++;
      if (isVisible) visibleSamples++;

      const yQuad = groundY + 0.14;
      const p00 = [obsX + cos0 * d0, yQuad, obsZ + sin0 * d0];
      const p10 = [obsX + cos0 * d1, yQuad, obsZ + sin0 * d1];
      const p01 = [obsX + cos1 * d0, yQuad, obsZ + sin1 * d0];
      const p11 = [obsX + cos1 * d1, yQuad, obsZ + sin1 * d1];

      const col = isVisible ? [0.06, 0.85, 0.45] : [0.94, 0.25, 0.28];

      positions.push(...p00, ...p10, ...p11, ...p00, ...p11, ...p01);
      for (let k = 0; k < 6; k++) colors.push(...col);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));

  return {
    geometry: geo,
    visiblePct: totalSamples > 0 ? (visibleSamples / totalSamples) * 100 : 0,
  };
}
