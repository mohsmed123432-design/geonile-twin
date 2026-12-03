import * as THREE from 'three';
import { latLonToUtm, localMetersToLatLon } from './geodesy';
import { fbm2D, seededRandom } from './noise';

// World Scale: 1 Three.js unit = 10 meters. Domain: 140 x 140 units = 1400m x 1400m
export const TWIN_WORLD_SIZE = 140;
export const METERS_PER_UNIT = 10;
export const BASE_NILE_ELEV_M = 18.0; // Nile water level ASL in Greater Cairo (~18m)

export type LandUseClass =
  | 'Mixed-Use Commercial'
  | 'Residential High-Rise'
  | 'Civic / Smart Hub'
  | 'Solar Utility'
  | 'Riverside Hospitality';

export interface TwinBuilding {
  id: string;
  name: string;
  landUse: LandUseClass;
  x: number; // world units
  z: number; // world units
  w: number; // world units
  d: number; // world units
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
  sensorKind: 'Air Quality PM2.5' | 'Nile Hydrometer' | 'InSAR Reflector' | 'Solar Pyranometer';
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

export function nileCenterX(z: number): number {
  return 16 + Math.sin(z * 0.032) * 8.5 + Math.cos(z * 0.015) * 3.0;
}

/**
 * Returns DEM ground height in meters ASL (relative to 18m Nile datum).
 */
export function sampleDemMeters(x: number, z: number): number {
  const rx = nileCenterX(z);
  const distRiver = Math.abs(x - rx);

  // River trough (~8.5 units half-width = 85m half-width -> 170m river)
  if (distRiver < 8.5) {
    const t = distRiver / 8.5;
    return BASE_NILE_ELEV_M - 3.2 * (1 - t * t);
  }

  // Gentle floodplain rising toward Giza plateau on west (-X) and Mokattam/East bank (+X)
  const bankDist = distRiver - 8.5;
  const floodplain = Math.min(7.5, bankDist * 0.16);
  const plateau = x < -26 ? Math.pow((-26 - x) / 44, 1.45) * 18.0 : 0;
  const micro = fbm2D(x * 0.035 + 4.1, z * 0.035 + 2.3, 4, 2.0, 0.5, 222) * 3.8;

  return BASE_NILE_ELEV_M + 1.2 + floodplain + plateau + micro;
}

export function metersToUnits(m: number): number {
  return (m - BASE_NILE_ELEV_M) / METERS_PER_UNIT;
}

export function unitsToMeters(u: number): number {
  return BASE_NILE_ELEV_M + u * METERS_PER_UNIT;
}

export function generateDigitalTwinSceneData(originLat: number, originLon: number) {
  const rand = seededRandom(3636);

  // 1. Buildings (168 procedural LoD2 buildings across West & East banks)
  const buildings: TwinBuilding[] = [];
  const landUses: LandUseClass[] = [
    'Mixed-Use Commercial',
    'Residential High-Rise',
    'Civic / Smart Hub',
    'Solar Utility',
    'Riverside Hospitality',
  ];

  let bIdx = 1;
  // Structured city grid candidate slots on both banks
  for (let gx = -60; gx <= 60; gx += 7.8) {
    for (let gz = -60; gz <= 60; gz += 7.8) {
      const x = gx + (rand() - 0.5) * 1.8;
      const z = gz + (rand() - 0.5) * 1.8;

      const rx = nileCenterX(z);
      const distRiver = Math.abs(x - rx);
      // Skip river channel, riverside parks, and bridge corridors
      if (distRiver < 13.5) continue;
      if (Math.abs(z + 18) < 4.5 || Math.abs(z - 22) < 4.5) continue;
      if (Math.abs(x) < 3.5 && Math.abs(z) < 5) continue;
      // Keep ~78% density for realistic streets & plazas
      if (rand() < 0.22) continue;
      if (buildings.length >= 175) break;

      const baseElevM = sampleDemMeters(x, z);
      const baseElevUnits = metersToUnits(baseElevM);

      const isWaterfront = distRiver < 24;
      const isCommercialCore = x < -4 && x > -34 && Math.abs(z) < 28;
      const landUse: LandUseClass = isWaterfront
        ? rand() > 0.45
          ? 'Riverside Hospitality'
          : 'Mixed-Use Commercial'
        : isCommercialCore
          ? rand() > 0.35
            ? 'Mixed-Use Commercial'
            : 'Civic / Smart Hub'
          : rand() > 0.85
            ? 'Solar Utility'
            : 'Residential High-Rise';

      const w = 2.6 + rand() * 2.8;
      const d = 2.6 + rand() * 2.8;
      const heightM =
        landUse === 'Mixed-Use Commercial'
          ? 28 + rand() * 64
          : landUse === 'Riverside Hospitality'
            ? 24 + rand() * 48
            : landUse === 'Civic / Smart Hub'
              ? 18 + rand() * 32
              : landUse === 'Solar Utility'
                ? 9 + rand() * 11
                : 16 + rand() * 34;

      const heightUnits = heightM / METERS_PER_UNIT;
      const footprintAreaM2 = Math.round(w * METERS_PER_UNIT * (d * METERS_PER_UNIT));
      const hasSolarRoof = landUse === 'Solar Utility' || rand() > 0.52;
      const solarPotentialMWhYr = Math.round(footprintAreaM2 * (hasSolarRoof ? 0.31 : 0.22));
      const insarSubsidenceMmYr = Number((-0.4 - rand() * 5.8 - (isWaterfront ? 2.1 : 0)).toFixed(2));

      const colorHex =
        landUse === 'Mixed-Use Commercial'
          ? '#64748b'
          : landUse === 'Riverside Hospitality'
            ? '#7c8ea6'
            : landUse === 'Civic / Smart Hub'
              ? '#475569'
              : landUse === 'Solar Utility'
                ? '#334155'
                : '#526074';

      const { latDeg, lonDeg } = localMetersToLatLon(
        originLat,
        originLon,
        x * METERS_PER_UNIT,
        -z * METERS_PER_UNIT
      );
      const utm = latLonToUtm(latDeg, lonDeg);

      buildings.push({
        id: `BLD-GIZ-${String(bIdx++).padStart(4, '0')}`,
        name: `${landUse.split(' ')[0]} Tower #${bIdx - 1}`,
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
        populationEst: Math.round((footprintAreaM2 * (heightM / 3.4)) / 42),
        hasSolarRoof,
        hasCrown: heightM > 48,
        colorHex,
        latDeg,
        lonDeg,
        utmFormatted: utm.formatted,
      });
    }
  }

  // 2. Zoning Parcels
  const parcels: TwinParcel[] = [
    {
      id: 'PCL-Z01',
      name: 'Nile West Corniche Park',
      landUse: 'Green Parkland',
      x: 4.5,
      z: 2.0,
      w: 11,
      d: 44,
      y: 0.25,
      colorHex: '#10b981',
      areaM2: 48400,
    },
    {
      id: 'PCL-Z02',
      name: 'Giza Smart Financial District',
      landUse: 'Mixed-Use Commercial',
      x: -20,
      z: 0,
      w: 24,
      d: 34,
      y: 0.4,
      colorHex: '#38bdf8',
      areaM2: 81600,
    },
    {
      id: 'PCL-Z03',
      name: 'East Bank Diplomatic Sector',
      landUse: 'Civic / Smart Hub',
      x: 42,
      z: -6,
      w: 24,
      d: 32,
      y: 0.45,
      colorHex: '#a78bfa',
      areaM2: 76800,
    },
    {
      id: 'PCL-Z04',
      name: 'Solar Microgrid Reserve',
      landUse: 'Solar Utility',
      x: -46,
      z: 24,
      w: 22,
      d: 26,
      y: 0.9,
      colorHex: '#fbbf24',
      areaM2: 57200,
    },
  ].map((p) => {
    const { latDeg, lonDeg } = localMetersToLatLon(
      originLat,
      originLon,
      p.x * METERS_PER_UNIT,
      -p.z * METERS_PER_UNIT
    );
    const utm = latLonToUtm(latDeg, lonDeg);
    return {
      ...p,
      landUse: p.landUse as LandUseClass | 'Green Parkland',
      y: metersToUnits(sampleDemMeters(p.x, p.z)) + 0.06,
      latDeg,
      lonDeg,
      utmFormatted: utm.formatted,
    };
  });

  // 3. 18 Live IoT Environmental & Structural Sensors
  const sensorKinds: TwinSensor['sensorKind'][] = [
    'Air Quality PM2.5',
    'Nile Hydrometer',
    'InSAR Reflector',
    'Solar Pyranometer',
  ];
  const sensors: TwinSensor[] = Array.from({ length: 18 }).map((_, idx) => {
    const isHydro = idx % 4 === 1;
    const z = -52 + idx * 6.2;
    const x = isHydro ? nileCenterX(z) + (idx % 2 === 0 ? -7.5 : 7.5) : -44 + ((idx * 19) % 88);
    const elevM = sampleDemMeters(x, z);
    const { latDeg, lonDeg } = localMetersToLatLon(
      originLat,
      originLon,
      x * METERS_PER_UNIT,
      -z * METERS_PER_UNIT
    );
    const utm = latLonToUtm(latDeg, lonDeg);
    const kind = sensorKinds[idx % 4];
    const reading =
      kind === 'Air Quality PM2.5'
        ? `${(18 + rand() * 24).toFixed(1)} µg/m³`
        : kind === 'Nile Hydrometer'
          ? `${(BASE_NILE_ELEV_M + rand() * 0.4).toFixed(2)} m ASL`
          : kind === 'InSAR Reflector'
            ? `${(-1.2 - rand() * 3.4).toFixed(2)} mm/yr`
            : `${Math.round(780 + rand() * 190)} W/m²`;

    return {
      id: `SNS-NILE-${String(idx + 1).padStart(2, '0')}`,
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

  // 4. Elevation Contours (2.0m interval line segments across DEM)
  const contourVertices: number[] = [];
  const step = 2.0;
  const half = TWIN_WORLD_SIZE / 2;
  const elevInterval = 2.5; // meters
  for (let gz = -half; gz < half - step; gz += step) {
    for (let gx = -half; gx < half - step; gx += step) {
      const h00 = sampleDemMeters(gx, gz);
      const h10 = sampleDemMeters(gx + step, gz);
      const h01 = sampleDemMeters(gx, gz + step);
      const level = Math.ceil(Math.min(h00, h10, h01) / elevInterval) * elevInterval;
      if ((h00 < level && h10 >= level) || (h10 < level && h00 >= level)) {
        const t = (level - h00) / (h10 - h00 || 0.001);
        const cx = gx + t * step;
        const cy = metersToUnits(level) + 0.05;
        contourVertices.push(cx, cy, gz, cx + 0.55, cy, gz + 0.55);
      }
      if ((h00 < level && h01 >= level) || (h01 < level && h00 >= level)) {
        const t = (level - h00) / (h01 - h00 || 0.001);
        const cz = gz + t * step;
        const cy = metersToUnits(level) + 0.05;
        contourVertices.push(gx, cy, cz, gx + 0.55, cy, cz + 0.55);
      }
    }
  }

  void landUses;
  return { buildings, parcels, sensors, contourVertices };
}

/**
 * Ray-marches a 360-degree radial Viewshed Dome from an observer point against DEM & buildings.
 */
export function buildViewshedGeometry(
  obsX: number,
  obsYUnits: number,
  obsZ: number,
  buildings: TwinBuilding[],
  radiusUnits = 34
): { geometry: THREE.BufferGeometry; visiblePct: number } {
  const numRays = 144;
  const steps = 28;
  const positions: number[] = [];
  const colors: number[] = [];

  let visibleSamples = 0;
  let totalSamples = 0;

  // Pre-filter nearby buildings for ultra-fast ray marching (<2ms)
  const nearBuildings = buildings.filter(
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

      let groundY = metersToUnits(sampleDemMeters(px, pz));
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

      const yQuad = groundY + 0.11;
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
