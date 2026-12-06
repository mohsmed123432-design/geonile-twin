// OpenStreetMap Overpass API fetcher with multi-mirror racing & local-meter geometry conversion

import { latLonToLocalMeters } from './geodesy';

export interface OsmBuildingFeature {
  osmId: number;
  name: string;
  buildingType: string;
  levels: number;
  heightM: number;
  centroidLat: number;
  centroidLon: number;
  centroidEastM: number;
  centroidNorthM: number;
  areaM2: number;
  /** Local polygon vertices in meters: [eastM, northM] relative to AOI center */
  polygonMeters: Array<[number, number]>;
}

export interface OsmRoadFeature {
  osmId: number;
  name: string;
  highwayType: string;
  widthM: number;
  pointsMeters: Array<[number, number]>;
}

export interface OsmWaterFeature {
  osmId: number;
  name: string;
  isPolygon: boolean;
  pointsMeters: Array<[number, number]>;
}

export interface OsmFeatureCollection {
  key: string;
  originLat: number;
  originLon: number;
  queryRadiusM: number;
  source: 'OSM-LIVE' | 'FALLBACK-EMPTY';
  buildings: OsmBuildingFeature[];
  roads: OsmRoadFeature[];
  water: OsmWaterFeature[];
}

interface OverpassElement {
  id: number;
  type: string;
  tags?: Record<string, string>;
  geometry?: Array<{ lat: number; lon: number }>;
}

const OVERPASS_MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const osmCache = new Map<string, OsmFeatureCollection>();
const osmInflight = new Map<string, Promise<OsmFeatureCollection>>();

function polygonSignedAreaM2(pts: Array<[number, number]>): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    area += x1 * y2 - x2 * y1;
  }
  return area / 2;
}

function parseHeightMeters(tags: Record<string, string>): { heightM: number; levels: number } {
  const rawLevels = Number.parseFloat(tags['building:levels'] ?? '');
  const levels = Number.isFinite(rawLevels) && rawLevels > 0 ? Math.min(60, rawLevels) : 3;

  const rawHeight = (tags.height ?? '').replace(/[^0-9.]/g, '');
  const parsedH = Number.parseFloat(rawHeight);
  if (Number.isFinite(parsedH) && parsedH >= 2.5 && parsedH <= 320) {
    return { heightM: parsedH, levels };
  }

  const bType = (tags.building ?? '').toLowerCase();
  const amenity = (tags.amenity ?? '').toLowerCase();
  if (tags['building:levels']) {
    return { heightM: Math.max(4, levels * 3.4), levels };
  }
  if (amenity === 'university' || amenity === 'college' || bType === 'university' || bType === 'commercial') {
    return { heightM: 14.5, levels: 4 };
  }
  if (bType === 'industrial' || bType === 'warehouse') {
    return { heightM: 9.5, levels: 2 };
  }
  if (bType === 'house' || bType === 'residential') {
    return { heightM: 11.0, levels: 3 };
  }
  return { heightM: 12.0, levels: 3 };
}

function classifyRoadWidth(hw: string): number {
  if (hw === 'motorway' || hw === 'trunk') return 14;
  if (hw === 'primary') return 11;
  if (hw === 'secondary') return 9;
  if (hw === 'tertiary') return 7.5;
  if (hw === 'residential' || hw === 'unclassified') return 6;
  return 4;
}

async function queryOverpassMirrorRace(query: string): Promise<{ elements?: OverpassElement[] } | null> {
  const controllers = OVERPASS_MIRRORS.map(() => new AbortController());
  const timeout = setTimeout(() => {
    controllers.forEach((c) => c.abort());
  }, 10500);

  const formBody = `data=${encodeURIComponent(query)}`;

  try {
    const result = await Promise.any(
      OVERPASS_MIRRORS.map(async (url, idx) => {
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          },
          body: formBody,
          signal: controllers[idx].signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        if (!text.trim().startsWith('{')) {
          throw new Error('Non-JSON Overpass response');
        }
        const data = JSON.parse(text) as { elements?: OverpassElement[] };
        // Cancel slower sibling mirrors
        controllers.forEach((c, j) => {
          if (j !== idx) c.abort();
        });
        return data;
      })
    );
    clearTimeout(timeout);
    return result;
  } catch {
    clearTimeout(timeout);
    return null;
  }
}

/**
 * Fetches real OpenStreetMap building footprints, roads & waterways using spatial bbox
 * centered strictly around (originLat, originLon), keeping buildings and roads in separate
 * output sets so highways never starve building polygons.
 */
export async function fetchOsmFeaturesForTarget(
  originLat: number,
  originLon: number,
  extentKm: number
): Promise<OsmFeatureCollection> {
  // Query tight spatial bbox covering AOI (capped at <= 2.2 km half-extent so Overpass responds quickly)
  const halfKm = Math.max(0.45, Math.min(2.2, extentKm * 0.52));
  const queryRadiusM = Math.round(halfKm * 1000);
  const key = `${originLat.toFixed(5)}_${originLon.toFixed(5)}_${queryRadiusM}`;

  const cached = osmCache.get(key);
  if (cached) return cached;

  const inflight = osmInflight.get(key);
  if (inflight) return inflight;

  const latRad = (originLat * Math.PI) / 180;
  const dLat = halfKm / 111.13;
  const dLon = halfKm / Math.max(25, 111.32 * Math.cos(latRad));
  const south = (originLat - dLat).toFixed(6);
  const west = (originLon - dLon).toFixed(6);
  const north = (originLat + dLat).toFixed(6);
  const east = (originLon + dLon).toFixed(6);
  const bbox = `${south},${west},${north},${east}`;

  const task = (async (): Promise<OsmFeatureCollection> => {
    const q = `[out:json][timeout:9];
way["building"](${bbox});
out body geom 240;
(
  way["highway"~"motorway|trunk|primary|secondary|tertiary|residential|unclassified|service"](${bbox});
  way["waterway"](${bbox});
  way["natural"="water"](${bbox});
);
out body geom 140;`;

    const payload = await queryOverpassMirrorRace(q);
    if (!payload?.elements) {
      const empty: OsmFeatureCollection = {
        key,
        originLat,
        originLon,
        queryRadiusM,
        source: 'FALLBACK-EMPTY',
        buildings: [],
        roads: [],
        water: [],
      };
      osmInflight.delete(key);
      return empty;
    }

    const buildings: OsmBuildingFeature[] = [];
    const roads: OsmRoadFeature[] = [];
    const water: OsmWaterFeature[] = [];

    for (const el of payload.elements) {
      if (!el.geometry || el.geometry.length < 2) continue;
      const tags = el.tags ?? {};

      if (tags.building && el.geometry.length >= 3) {
        const polyMeters: Array<[number, number]> = el.geometry.map((pt) => {
          const { eastMeters, northMeters } = latLonToLocalMeters(
            originLat,
            originLon,
            pt.lat,
            pt.lon
          );
          return [eastMeters, northMeters];
        });

        // Compute average centroid in lat/lon & local meters
        let sumLat = 0;
        let sumLon = 0;
        let sumE = 0;
        let sumN = 0;
        const count = el.geometry.length - (
          el.geometry[0].lat === el.geometry[el.geometry.length - 1].lat &&
          el.geometry[0].lon === el.geometry[el.geometry.length - 1].lon
            ? 1
            : 0
        );
        const nPts = Math.max(1, count);
        for (let i = 0; i < nPts; i++) {
          sumLat += el.geometry[i].lat;
          sumLon += el.geometry[i].lon;
          sumE += polyMeters[i][0];
          sumN += polyMeters[i][1];
        }
        const areaM2 = Math.max(24, Math.abs(polygonSignedAreaM2(polyMeters.slice(0, nPts))));
        const { heightM, levels } = parseHeightMeters(tags);
        const buildingType = tags.amenity || tags.building || 'building';
        const rawName = tags['name:ar']
          ? `${tags['name:ar']} ${tags['name:en'] ? `(${tags['name:en']})` : tags.name ? `(${tags.name})` : ''}`.trim()
          : tags.name || `${buildingType} #${el.id}`;

        buildings.push({
          osmId: el.id,
          name: rawName,
          buildingType,
          levels,
          heightM,
          centroidLat: sumLat / nPts,
          centroidLon: sumLon / nPts,
          centroidEastM: sumE / nPts,
          centroidNorthM: sumN / nPts,
          areaM2: Math.round(areaM2),
          polygonMeters: polyMeters.slice(0, nPts),
        });
      } else if (tags.highway) {
        const pointsMeters: Array<[number, number]> = el.geometry.map((pt) => {
          const { eastMeters, northMeters } = latLonToLocalMeters(
            originLat,
            originLon,
            pt.lat,
            pt.lon
          );
          return [eastMeters, northMeters];
        });
        roads.push({
          osmId: el.id,
          name: tags.name || tags.highway,
          highwayType: tags.highway,
          widthM: classifyRoadWidth(tags.highway),
          pointsMeters,
        });
      } else if (tags.waterway || tags.natural === 'water') {
        const pointsMeters: Array<[number, number]> = el.geometry.map((pt) => {
          const { eastMeters, northMeters } = latLonToLocalMeters(
            originLat,
            originLon,
            pt.lat,
            pt.lon
          );
          return [eastMeters, northMeters];
        });
        water.push({
          osmId: el.id,
          name: tags.name || tags.waterway || 'Water Body',
          isPolygon: tags.natural === 'water',
          pointsMeters,
        });
      }
    }

    // Sort buildings closest to active target center (0, 0) first so center campus/target always renders
    buildings.sort(
      (a, b) =>
        Math.hypot(a.centroidEastM, a.centroidNorthM) -
        Math.hypot(b.centroidEastM, b.centroidNorthM)
    );

    const collection: OsmFeatureCollection = {
      key,
      originLat,
      originLon,
      queryRadiusM,
      source: 'OSM-LIVE',
      buildings: buildings.slice(0, 320),
      roads: roads.slice(0, 220),
      water: water.slice(0, 40),
    };

    osmCache.set(key, collection);
    osmInflight.delete(key);
    return collection;
  })();

  osmInflight.set(key, task);
  return task;
}
