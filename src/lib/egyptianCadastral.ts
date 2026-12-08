// Official Egyptian Cadastral Measurement Converter (Feddan / Qirat / Sahm) & GeoJSON/CSV Exporter

import * as turf from '@turf/turf';
import { latLonToUtm } from './geodesy';

/** Official Egyptian Survey Authority area constants (exact in square meters) */
export const EGYPT_FEDDAN_M2 = 4200.833333333333;
export const EGYPT_QIRAT_M2 = EGYPT_FEDDAN_M2 / 24; // 175.03472222222223 m2
export const EGYPT_SAHM_M2 = EGYPT_QIRAT_M2 / 24; // 7.293113425925926 m2

export interface EgyptianAreaBreakdown {
  areaM2: number;
  hectares: number;
  perimeterM: number;
  feddanInt: number;
  qiratInt: number;
  sahmDec: number;
  feddanDecimal: number;
  qiratTotalDecimal: number;
  breakdownAr: string;
  breakdownEn: string;
}

/**
 * Converts square meters to Egyptian cadastral units (فدان / قيراط / سهم)
 * with exact carry-over rounding so 24.00 sahm rolls to +1 qirat and 24 qirat rolls to +1 feddan.
 */
export function formatEgyptianArea(
  areaSqMeters: number,
  perimeterMeters = 0
): EgyptianAreaBreakdown {
  const safeM2 = Math.max(0, Number.isFinite(areaSqMeters) ? areaSqMeters : 0);
  const totalSahmsExact = safeM2 / EGYPT_SAHM_M2;

  let feddanInt = Math.floor(totalSahmsExact / 576); // 24 * 24
  const remAfterFeddan = totalSahmsExact - feddanInt * 576;
  let qiratInt = Math.floor(remAfterFeddan / 24);
  let sahmDec = Number((remAfterFeddan - qiratInt * 24).toFixed(2));

  if (sahmDec >= 24) {
    sahmDec = 0;
    qiratInt += 1;
  }
  if (qiratInt >= 24) {
    qiratInt -= 24;
    feddanInt += 1;
  }

  const feddanDecimal = safeM2 / EGYPT_FEDDAN_M2;
  const qiratTotalDecimal = safeM2 / EGYPT_QIRAT_M2;

  return {
    areaM2: safeM2,
    hectares: safeM2 / 10000,
    perimeterM: Math.max(0, perimeterMeters),
    feddanInt,
    qiratInt,
    sahmDec,
    feddanDecimal,
    qiratTotalDecimal,
    breakdownAr: `${feddanInt} فدان ، ${qiratInt} قيراط ، ${sahmDec} سهم`,
    breakdownEn: `${feddanInt} Feddan • ${qiratInt} Qirat • ${sahmDec} Sahm`,
  };
}

export type GisMeasureKind = 'PARCEL_AREA' | 'DISTANCE_AZIMUTH' | 'SPATIAL_BUFFER';

export interface MeasuredGisFeature {
  id: string;
  kind: GisMeasureKind;
  label: string;
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon | GeoJSON.LineString;
  cadastral: EgyptianAreaBreakdown | null;
  distanceM: number | null;
  lastAzimuthDeg: number | null;
  bufferRadiusM: number | null;
  centroidLat: number;
  centroidLon: number;
  utmCoords: string;
}

export function normalizeAzimuthDeg(bearingDeg: number): number {
  return ((bearingDeg % 360) + 360) % 360;
}

export function computeGeodesicMeasurementFeature(
  id: string,
  kind: GisMeasureKind,
  coordsLngLat: Array<[number, number]>,
  bufferRadiusM = 250
): MeasuredGisFeature | null {
  if (kind === 'PARCEL_AREA') {
    if (coordsLngLat.length < 3) return null;
    const ring = [...coordsLngLat, coordsLngLat[0]];
    const poly = turf.polygon([ring]);
    const areaM2 = turf.area(poly);
    const perimeterM = turf.length(poly, { units: 'meters' });
    const cadastral = formatEgyptianArea(areaM2, perimeterM);
    const centerPt = turf.centroid(poly).geometry.coordinates;
    const utm = latLonToUtm(centerPt[1], centerPt[0]);
    return {
      id,
      kind,
      label: `Parcel (${cadastral.breakdownAr})`,
      geometry: poly.geometry,
      cadastral,
      distanceM: null,
      lastAzimuthDeg: null,
      bufferRadiusM: null,
      centroidLat: centerPt[1],
      centroidLon: centerPt[0],
      utmCoords: utm.formatted,
    };
  }

  if (kind === 'DISTANCE_AZIMUTH') {
    if (coordsLngLat.length < 2) return null;
    const line = turf.lineString(coordsLngLat);
    const distanceM = turf.length(line, { units: 'meters' });
    const n = coordsLngLat.length;
    const lastAzimuthDeg = normalizeAzimuthDeg(
      turf.bearing(turf.point(coordsLngLat[n - 2]), turf.point(coordsLngLat[n - 1]))
    );
    const mid = turf.along(line, distanceM / 2, { units: 'meters' }).geometry.coordinates;
    const utm = latLonToUtm(mid[1], mid[0]);
    return {
      id,
      kind,
      label: `${distanceM >= 1000 ? `${(distanceM / 1000).toFixed(2)} km` : `${distanceM.toFixed(1)} m`} @ ${lastAzimuthDeg.toFixed(1)}°`,
      geometry: line.geometry,
      cadastral: null,
      distanceM,
      lastAzimuthDeg,
      bufferRadiusM: null,
      centroidLat: mid[1],
      centroidLon: mid[0],
      utmCoords: utm.formatted,
    };
  }

  // SPATIAL_BUFFER from point (or existing feature)
  if (coordsLngLat.length === 0) return null;
  const srcFeature =
    coordsLngLat.length >= 3
      ? turf.polygon([[...coordsLngLat, coordsLngLat[0]]])
      : coordsLngLat.length === 2
        ? turf.lineString(coordsLngLat)
        : turf.point(coordsLngLat[0]);
  const buffered = turf.buffer(srcFeature, Math.max(10, bufferRadiusM), {
    units: 'meters',
    steps: 48,
  });
  if (!buffered) return null;

  const areaM2 = turf.area(buffered);
  const perimeterM = turf.length(buffered, { units: 'meters' });
  const cadastral = formatEgyptianArea(areaM2, perimeterM);
  const centerPt = turf.centroid(buffered).geometry.coordinates;
  const utm = latLonToUtm(centerPt[1], centerPt[0]);

  return {
    id,
    kind,
    label: `Buffer ${bufferRadiusM}m (${cadastral.breakdownAr})`,
    geometry: buffered.geometry as GeoJSON.Polygon | GeoJSON.MultiPolygon,
    cadastral,
    distanceM: null,
    lastAzimuthDeg: null,
    bufferRadiusM,
    centroidLat: centerPt[1],
    centroidLon: centerPt[0],
    utmCoords: utm.formatted,
  };
}

export function computeSegmentDetails(
  coordsLngLat: Array<[number, number]>
): Array<{ index: number; distanceM: number; azimuthDeg: number }> {
  const segments: Array<{ index: number; distanceM: number; azimuthDeg: number }> = [];
  for (let i = 1; i < coordsLngLat.length; i++) {
    const p1 = turf.point(coordsLngLat[i - 1]);
    const p2 = turf.point(coordsLngLat[i]);
    segments.push({
      index: i,
      distanceM: turf.distance(p1, p2, { units: 'meters' }),
      azimuthDeg: normalizeAzimuthDeg(turf.bearing(p1, p2)),
    });
  }
  return segments;
}

export function buildMeasurementsGeoJson(features: MeasuredGisFeature[]): string {
  const collection: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: features.map((f) => ({
      type: 'Feature',
      geometry: f.geometry,
      properties: {
        id: f.id,
        type: f.kind,
        label: f.label,
        area_m2: f.cadastral ? Number(f.cadastral.areaM2.toFixed(2)) : 0,
        hectares: f.cadastral ? Number(f.cadastral.hectares.toFixed(4)) : 0,
        feddan_int: f.cadastral ? f.cadastral.feddanInt : 0,
        qirat_int: f.cadastral ? f.cadastral.qiratInt : 0,
        sahm_dec: f.cadastral ? f.cadastral.sahmDec : 0,
        feddan_decimal: f.cadastral ? Number(f.cadastral.feddanDecimal.toFixed(5)) : 0,
        perimeter_m: f.cadastral
          ? Number(f.cadastral.perimeterM.toFixed(2))
          : f.distanceM
            ? Number(f.distanceM.toFixed(2))
            : 0,
        azimuth_deg: f.lastAzimuthDeg !== null ? Number(f.lastAzimuthDeg.toFixed(2)) : null,
        buffer_radius_m: f.bufferRadiusM,
        centroid_lat: Number(f.centroidLat.toFixed(6)),
        centroid_lon: Number(f.centroidLon.toFixed(6)),
        utm_coords: f.utmCoords,
      },
    })),
  };
  return JSON.stringify(collection, null, 2);
}

export function buildMeasurementsCsv(features: MeasuredGisFeature[]): string {
  const headers = [
    'id',
    'type',
    'area_m2',
    'hectares',
    'feddan_int',
    'qirat_int',
    'sahm_dec',
    'feddan_decimal',
    'perimeter_m',
    'centroid_lat',
    'centroid_lon',
    'utm_coords',
  ];

  const escapeCsv = (val: string | number): string => {
    const s = String(val);
    return s.includes(',') || s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const rows = features.map((f) => {
    const perim = f.cadastral
      ? f.cadastral.perimeterM
      : f.distanceM ?? 0;
    return [
      f.id,
      f.kind,
      f.cadastral ? f.cadastral.areaM2.toFixed(2) : '0.00',
      f.cadastral ? f.cadastral.hectares.toFixed(4) : '0.0000',
      f.cadastral ? f.cadastral.feddanInt : 0,
      f.cadastral ? f.cadastral.qiratInt : 0,
      f.cadastral ? f.cadastral.sahmDec : 0,
      f.cadastral ? f.cadastral.feddanDecimal.toFixed(5) : '0.00000',
      perim.toFixed(2),
      f.centroidLat.toFixed(6),
      f.centroidLon.toFixed(6),
      f.utmCoords,
    ]
      .map(escapeCsv)
      .join(',');
  });

  // Add UTF-8 BOM so Excel opens Arabic / coordinates cleanly
  return `\uFEFF${headers.join(',')}\n${rows.join('\n')}`;
}

export function triggerFileDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
