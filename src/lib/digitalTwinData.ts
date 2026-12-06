import * as THREE from 'three';
import type { RealTerrainPatch } from './demSampler';
import { latLonToUtm, localMetersToLatLon } from './geodesy';
import { fbm2D, seededRandom } from './noise';
import type { OsmFeatureCollection } from './osmOverpass';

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
  /** Local polygon offsets centered on (x, z): [eastOffsetUnits, northOffsetUnits] */
  footprintUnits?: Array<[number, number]>;
  isOsmReal?: boolean;
  latDeg: number;
  lonDeg: number;
  utmFormatted: string;
}

export interface TwinRoadPolyline {
  id: string;
  name: string;
  widthUnits: number;
  points: Array<[number, number, number]>; // [wx, wy, wz]
}

export interface TwinGroundPoint {
  id: string;
  name: string;
  elevM: number;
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
  | { kind: 'PARCEL'; data: TwinParcel }
  | { kind: 'GROUND'; data: TwinGroundPoint };

export interface DigitalTwinSceneData {
  originLat: number;
  originLon: number;
  extentKm: number;
  metersPerUnit: number;
  baseDatumM: number;
  centerElevM: number;
  isLiveDem: boolean;
  hasRealOsmBuildings: boolean;
  hasRealOsmRoads: boolean;
  terrainTexture: THREE.DataTexture | null;
  sampleDemMeters: (x: number, z: number) => number;
  metersToUnits: (m: number) => number;
  buildings: TwinBuilding[];
  roads: TwinRoadPolyline[];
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
  realPatch: RealTerrainPatch | null,
  osmData: OsmFeatureCollection | null = null
): DigitalTwinSceneData {
  const rand = seededRandom(3636);
  const metersPerUnit = (extentKm * 1000) / TWIN_WORLD_SIZE;
  const useLive = Boolean(realPatch && realPatch.isLiveData);

  const baseDatumM = useLive && realPatch ? realPatch.minElevM : 18.0;
  const rawSpanM = useLive && realPatch ? realPatch.maxElevM - realPatch.minElevM : 24;
  // Keep gentle deltas realistic (no exaggerated rocky cliffs on flat urban zones), while scaling mountains crisply
  const reliefSpanM = Math.max(40, rawSpanM);
  const unitsPerMeter = Math.min(0.18, 22 / reliefSpanM);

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

  // Build crisp 512x512 RGB DataTexture from real Esri satellite imagery (flipY=true for North=-Z)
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
    terrainTexture.flipY = true;
    terrainTexture.colorSpace = THREE.SRGBColorSpace;
    terrainTexture.magFilter = THREE.LinearFilter;
    terrainTexture.minFilter = THREE.LinearFilter;
    terrainTexture.needsUpdate = true;
  }

  // 1. Real OpenStreetMap 3D Buildings (preferred) or Satellite-Guided Urban Structures
  const buildings: TwinBuilding[] = [];
  const halfBound = TWIN_WORLD_SIZE / 2 - 4;
  const osmBlds = (osmData?.buildings ?? []).filter((b) => {
    const bx = b.centroidEastM / metersPerUnit;
    const bz = -b.centroidNorthM / metersPerUnit;
    return Math.abs(bx) <= halfBound && Math.abs(bz) <= halfBound;
  });

  if (osmBlds.length > 0) {
    osmBlds.slice(0, 260).forEach((ob, idx) => {
      const bx = ob.centroidEastM / metersPerUnit;
      const bz = -ob.centroidNorthM / metersPerUnit;
      const baseElevM = sampleDemMeters(bx, bz);
      const baseElevUnits = metersToUnits(baseElevM);

      const footprintUnits: Array<[number, number]> = [];
      let minEx = Infinity;
      let maxEx = -Infinity;
      let minNz = Infinity;
      let maxNz = -Infinity;

      ob.polygonMeters.forEach(([em, nm]) => {
        const dxU = (em - ob.centroidEastM) / metersPerUnit;
        const dnU = (nm - ob.centroidNorthM) / metersPerUnit;
        if (dxU < minEx) minEx = dxU;
        if (dxU > maxEx) maxEx = dxU;
        if (dnU < minNz) minNz = dnU;
        if (dnU > maxNz) maxNz = dnU;
        footprintUnits.push([dxU, dnU]);
      });

      const w = Math.max(0.6, maxEx - minEx);
      const d = Math.max(0.6, maxNz - minNz);
      const heightUnits = Math.max(0.55, ob.heightM * Math.max(0.08, Math.min(0.22, 2.2 / metersPerUnit)));
      const bType = ob.buildingType.toLowerCase();
      const landUse: LandUseClass =
        bType.includes('university') || bType.includes('college') || bType.includes('school')
          ? 'Campus / Institutional'
          : bType.includes('commercial') || bType.includes('retail') || bType.includes('office')
            ? 'Mixed-Use Commercial'
            : bType.includes('industrial')
              ? 'Solar Utility'
              : bType.includes('public') || bType.includes('civic')
                ? 'Civic / Smart Hub'
                : 'Residential High-Rise';

      const utm = latLonToUtm(ob.centroidLat, ob.centroidLon);
      const hasSolarRoof = landUse === 'Campus / Institutional' || idx % 3 === 0;

      buildings.push({
        id: `OSM-${ob.osmId}`,
        name: ob.name,
        landUse,
        x: bx,
        z: bz,
        w,
        d,
        heightUnits,
        baseElevUnits,
        heightM: Number(ob.heightM.toFixed(1)),
        baseElevM: Number(baseElevM.toFixed(1)),
        roofElevM: Number((baseElevM + ob.heightM).toFixed(1)),
        footprintAreaM2: ob.areaM2,
        insarSubsidenceMmYr: Number((-0.3 - rand() * 3.2).toFixed(2)),
        solarPotentialMWhYr: Math.round(ob.areaM2 * (hasSolarRoof ? 0.31 : 0.22)),
        populationEst: Math.max(10, Math.round((ob.areaM2 * ob.levels) / 42)),
        hasSolarRoof,
        hasCrown: ob.heightM > 32,
        colorHex: '#f8fafc',
        footprintUnits,
        isOsmReal: true,
        latDeg: ob.centroidLat,
        lonDeg: ob.centroidLon,
        utmFormatted: utm.formatted,
      });
    });
  } else if (useLive && realPatch) {
    // Satellite-guided fallback for areas without OSM building footprints: extract subtle structures strictly on bright roof pixels
    const scaleFactor = Math.max(0.32, Math.min(0.85, 6 / Math.max(1.5, extentKm)));
    let bIdx = 1;
    for (let gx = -54; gx <= 54 && buildings.length < 95; gx += 7.5) {
      for (let gz = -54; gz <= 54 && buildings.length < 95; gz += 7.5) {
        const x = gx + (rand() - 0.5) * 2.2;
        const z = gz + (rand() - 0.5) * 2.2;
        const u = Math.max(0, Math.min(1, x / TWIN_WORLD_SIZE + 0.5));
        const v = Math.max(0, Math.min(1, z / TWIN_WORLD_SIZE + 0.5));
        const [r, g, b] = realPatch.sampleRgbNorm(u, v);
        const lum = (r + g + b) / 3;
        const isVeg = g > r + 7 && lum < 175;
        const isBrightUrban = !isWaterCell(x, z) && !isVeg && Math.abs(r - b) < 26 && lum > 114;
        if (!isBrightUrban || rand() < 0.3) continue;

        const baseElevM = sampleDemMeters(x, z);
        const baseElevUnits = metersToUnits(baseElevM);
        const w = (1.8 + rand() * 1.6) * scaleFactor;
        const d = (1.8 + rand() * 1.6) * scaleFactor;
        const heightM = 10 + rand() * 16;
        const heightUnits = Math.max(0.75, (heightM / 18) * 1.6 * scaleFactor);
        const footprintAreaM2 = Math.round(w * metersPerUnit * (d * metersPerUnit));
        const { latDeg, lonDeg } = localMetersToLatLon(
          originLat,
          originLon,
          x * metersPerUnit,
          -z * metersPerUnit
        );
        const utm = latLonToUtm(latDeg, lonDeg);

        buildings.push({
          id: `BLD-${utm.zone}${utm.hemisphere}-${String(bIdx++).padStart(4, '0')}`,
          name: `Detected Structure #${bIdx - 1}`,
          landUse: Math.hypot(x, z) < 20 ? 'Campus / Institutional' : 'Residential High-Rise',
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
          insarSubsidenceMmYr: Number((-0.4 - rand() * 2.8).toFixed(2)),
          solarPotentialMWhYr: Math.round(footprintAreaM2 * 0.24),
          populationEst: Math.round((footprintAreaM2 * (heightM / 3.4)) / 48),
          hasSolarRoof: rand() > 0.5,
          hasCrown: false,
          colorHex: '#f1f5f9',
          latDeg,
          lonDeg,
          utmFormatted: utm.formatted,
        });
      }
    }
    // Sort closest to center (0, 0) first
    buildings.sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
  }

  // Real OSM Roads clipped cleanly inside [-halfBound, halfBound]
  const roads: TwinRoadPolyline[] = [];
  if (osmData && osmData.roads.length > 0) {
    osmData.roads.slice(0, 180).forEach((road) => {
      const pts: Array<[number, number, number]> = [];
      for (const [em, nm] of road.pointsMeters) {
        const wx = em / metersPerUnit;
        const wz = -nm / metersPerUnit;
        if (Math.abs(wx) <= TWIN_WORLD_SIZE / 2 && Math.abs(wz) <= TWIN_WORLD_SIZE / 2) {
          const wy = metersToUnits(sampleDemMeters(wx, wz)) + 0.08;
          pts.push([wx, wy, wz]);
        }
      }
      if (pts.length >= 2) {
        roads.push({
          id: `ROAD-${road.osmId}`,
          name: road.name,
          widthUnits: Math.max(0.28, Math.min(1.6, road.widthM / metersPerUnit)),
          points: pts,
        });
      }
    });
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

  const centerElevM = sampleDemMeters(0, 0);

  return {
    originLat,
    originLon,
    extentKm,
    metersPerUnit,
    baseDatumM,
    centerElevM,
    isLiveDem: useLive,
    hasRealOsmBuildings: osmBlds.length > 0,
    hasRealOsmRoads: roads.length > 0,
    terrainTexture,
    sampleDemMeters,
    metersToUnits,
    buildings,
    roads,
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
