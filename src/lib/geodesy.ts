// WGS-84 Geodetic <-> UTM Transverse Mercator Coordinate Utilities

export interface UtmCoord {
  zone: number;
  hemisphere: 'N' | 'S';
  easting: number;
  northing: number;
  formatted: string;
}

const WGS84_A = 6378137.0;
const WGS84_F = 1 / 298.257223563;
const WGS84_E2 = 2 * WGS84_F - WGS84_F * WGS84_F;
const WGS84_EP2 = WGS84_E2 / (1 - WGS84_E2);
const K0 = 0.9996;

export function latLonToUtm(latDeg: number, lonDeg: number, forcedZone?: number): UtmCoord {
  const zone = forcedZone ?? Math.floor((lonDeg + 180) / 6) + 1;
  const lon0Deg = (zone - 1) * 6 - 180 + 3;

  const lat = (latDeg * Math.PI) / 180;
  const lon = (lonDeg * Math.PI) / 180;
  const lon0 = (lon0Deg * Math.PI) / 180;

  const sinLat = Math.sin(lat);
  const cosLat = Math.cos(lat);
  const tanLat = Math.tan(lat);

  const N = WGS84_A / Math.sqrt(1 - WGS84_E2 * sinLat * sinLat);
  const T = tanLat * tanLat;
  const C = WGS84_EP2 * cosLat * cosLat;
  const A = cosLat * (lon - lon0);

  const e2 = WGS84_E2;
  const e4 = e2 * e2;
  const e6 = e4 * e2;

  const M =
    WGS84_A *
    ((1 - e2 / 4 - (3 * e4) / 64 - (5 * e6) / 256) * lat -
      ((3 * e2) / 8 + (3 * e4) / 32 + (45 * e6) / 1024) * Math.sin(2 * lat) +
      ((15 * e4) / 256 + (45 * e6) / 1024) * Math.sin(4 * lat) -
      ((35 * e6) / 3072) * Math.sin(6 * lat));

  const easting =
    K0 *
      N *
      (A +
        ((1 - T + C) * Math.pow(A, 3)) / 6 +
        ((5 - 18 * T + T * T + 72 * C - 58 * WGS84_EP2) * Math.pow(A, 5)) / 120) +
    500000.0;

  let northing =
    K0 *
    (M +
      N *
        tanLat *
        ((A * A) / 2 +
          ((5 - T + 9 * C + 4 * C * C) * Math.pow(A, 4)) / 24 +
          ((61 - 58 * T + T * T + 600 * C - 330 * WGS84_EP2) * Math.pow(A, 6)) /
            720));

  const hemisphere: 'N' | 'S' = latDeg >= 0 ? 'N' : 'S';
  if (latDeg < 0) northing += 10000000.0;

  return {
    zone,
    hemisphere,
    easting,
    northing,
    formatted: `${zone}${hemisphere} ${Math.round(easting)}E ${Math.round(northing)}N`,
  };
}

/**
 * Converts local scene offsets (meters East +X, meters North -Z) relative to an origin Lat/Lon.
 */
export function localMetersToLatLon(
  originLatDeg: number,
  originLonDeg: number,
  eastMeters: number,
  northMeters: number
): { latDeg: number; lonDeg: number } {
  const latRad = (originLatDeg * Math.PI) / 180;
  const metersPerDegLat = 111132.95 - 559.82 * Math.cos(2 * latRad);
  const metersPerDegLon = Math.max(1000, 111412.84 * Math.cos(latRad));
  return {
    latDeg: originLatDeg + northMeters / metersPerDegLat,
    lonDeg: originLonDeg + eastMeters / metersPerDegLon,
  };
}

/**
 * Exact inverse: converts target (latDeg, lonDeg) to local meters (eastMeters, northMeters)
 * relative to (originLatDeg, originLonDeg).
 */
export function latLonToLocalMeters(
  originLatDeg: number,
  originLonDeg: number,
  targetLatDeg: number,
  targetLonDeg: number
): { eastMeters: number; northMeters: number } {
  const latRad = (originLatDeg * Math.PI) / 180;
  const metersPerDegLat = 111132.95 - 559.82 * Math.cos(2 * latRad);
  const metersPerDegLon = Math.max(1000, 111412.84 * Math.cos(latRad));
  return {
    eastMeters: (targetLonDeg - originLonDeg) * metersPerDegLon,
    northMeters: (targetLatDeg - originLatDeg) * metersPerDegLat,
  };
}

export function formatLatLon(latDeg: number, lonDeg: number): string {
  const ns = latDeg >= 0 ? 'N' : 'S';
  const ew = lonDeg >= 0 ? 'E' : 'W';
  return `${Math.abs(latDeg).toFixed(5)}° ${ns}, ${Math.abs(lonDeg).toFixed(5)}° ${ew}`;
}
