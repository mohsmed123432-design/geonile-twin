import * as THREE from 'three';
import {
  degreesLat,
  degreesLong,
  degreesToRadians,
  ecfToLookAngles,
  eciToEcf,
  eciToGeodetic,
  gstime,
  jday,
  propagate,
  radiansToDegrees,
  sunPos,
  twoline2satrec,
  type EciVec3,
  type SatRec,
} from 'satellite.js';

export const EARTH_RADIUS_KM = 6371.0;
export const GLOBE_RADIUS = 10.0;
export const KM_TO_WORLD = GLOBE_RADIUS / EARTH_RADIUS_KM;

export interface GroundStation {
  name: string;
  latDeg: number;
  lonDeg: number;
  altKm: number;
}

export const DEFAULT_GROUND_STATION: GroundStation = {
  name: 'BWCP OBOUR CAMPUS',
  latDeg: 30.243596,
  lonDeg: 31.457825,
  altKm: 0.08,
};

export interface SatelliteState {
  latDeg: number;
  lonDeg: number;
  altKm: number;
  velocityKms: number;
  azimuthDeg: number;
  elevationDeg: number;
  slantRangeKm: number;
  isVisibleFromGround: boolean;
  position3D: THREE.Vector3;
  nadir3D: THREE.Vector3;
  velocityDir3D: THREE.Vector3;
}

export interface PassPrediction {
  inProgress: boolean;
  secondsUntilAOS: number | null;
  maxElevationDeg: number;
}

export function createSatRec(line1: string, line2: string): SatRec {
  return twoline2satrec(line1, line2);
}

/**
 * Maps Geodetic (latDeg, lonDeg, altKm) into Three.js SphereGeometry coordinates.
 * Matches equirectangular textures where u=0.5 is 0 deg Prime Meridian (+X) and +90E is -Z.
 */
export function geodeticToThree(
  latDeg: number,
  lonDeg: number,
  altKm = 0,
  baseRadius = GLOBE_RADIUS
): THREE.Vector3 {
  const r = baseRadius + altKm * KM_TO_WORLD;
  const phi = (lonDeg + 180) * (Math.PI / 180);
  const theta = (90 - latDeg) * (Math.PI / 180);

  const x = -r * Math.cos(phi) * Math.sin(theta);
  const y = r * Math.cos(theta);
  const z = r * Math.sin(phi) * Math.sin(theta);
  return new THREE.Vector3(x, y, z);
}

/**
 * Inverts Three.js SphereGeometry surface point back to (latDeg, lonDeg).
 */
export function threeToGeodetic(point: THREE.Vector3): { latDeg: number; lonDeg: number } {
  const r = point.length() || 1;
  const clampedY = Math.max(-1, Math.min(1, point.y / r));
  const theta = Math.acos(clampedY);
  const latDeg = 90 - theta * (180 / Math.PI);

  let phi = Math.atan2(point.z, -point.x);
  if (phi < 0) phi += Math.PI * 2;
  const lonDeg = phi * (180 / Math.PI) - 180;
  return { latDeg, lonDeg };
}

/**
 * Computes real-time astronomical sun direction in ECEF Three.js world coordinates.
 */
export function computeSunDirection3D(date: Date): THREE.Vector3 {
  const jd = jday(date);
  const gmst = gstime(date);
  const sun = sunPos(jd);
  const sunEci: EciVec3<number> = {
    x: sun.rsun[0],
    y: sun.rsun[1],
    z: sun.rsun[2],
  };
  const sunEcf = eciToEcf(sunEci, gmst);
  // Convert ECF (X=0 lon, Y=90E, Z=North) to our Three.js Earth frame (X=0 lon, Y=North, Z=-90E)
  const dir = new THREE.Vector3(sunEcf.x, sunEcf.z, -sunEcf.y).normalize();
  return dir;
}

export function computeSatelliteState(
  satrec: SatRec,
  date: Date,
  station: GroundStation
): SatelliteState | null {
  const pv = propagate(satrec, date);
  if (!pv || !pv.position || !pv.velocity || typeof pv.position === 'boolean') {
    return null;
  }

  const gmst = gstime(date);
  const geodetic = eciToGeodetic(pv.position, gmst);
  const latDeg = degreesLat(geodetic.latitude);
  const lonDeg = degreesLong(geodetic.longitude);
  const altKm = geodetic.height;

  const v = pv.velocity;
  const velocityKms = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);

  const satEcf = eciToEcf(pv.position, gmst);
  const observerGeo = {
    latitude: degreesToRadians(station.latDeg),
    longitude: degreesToRadians(station.lonDeg),
    height: station.altKm,
  };
  const look = ecfToLookAngles(observerGeo, satEcf);
  const azimuthDeg = radiansToDegrees(look.azimuth);
  const elevationDeg = radiansToDegrees(look.elevation);
  const slantRangeKm = look.rangeSat;

  const position3D = geodeticToThree(latDeg, lonDeg, altKm);
  const nadir3D = geodeticToThree(latDeg, lonDeg, 0);

  // Instantaneous ECF velocity direction for spacecraft orientation
  const velEcf = eciToEcf(pv.velocity, gmst);
  const velocityDir3D = new THREE.Vector3(velEcf.x, velEcf.z, -velEcf.y).normalize();

  return {
    latDeg,
    lonDeg,
    altKm,
    velocityKms,
    azimuthDeg,
    elevationDeg,
    slantRangeKm,
    isVisibleFromGround: elevationDeg > 0,
    position3D,
    nadir3D,
    velocityDir3D,
  };
}

/**
 * Generates smooth past & future orbital trajectory segments in ECEF Three.js space.
 */
export function computeOrbitTrack(
  satrec: SatRec,
  centerDate: Date,
  isGeostationary = false
): { past: THREE.Vector3[]; future: THREE.Vector3[] } {
  const past: THREE.Vector3[] = [];
  const future: THREE.Vector3[] = [];

  const spanMinutes = isGeostationary ? 720 : 48;
  const stepSec = isGeostationary ? 600 : 45;

  const sampleAt = (offsetSec: number): THREE.Vector3 | null => {
    const d = new Date(centerDate.getTime() + offsetSec * 1000);
    const pv = propagate(satrec, d);
    if (!pv || !pv.position || typeof pv.position === 'boolean') return null;
    const gmst = gstime(d);
    const geo = eciToGeodetic(pv.position, gmst);
    return geodeticToThree(degreesLat(geo.latitude), degreesLong(geo.longitude), geo.height);
  };

  for (let s = -spanMinutes * 60; s <= 0; s += stepSec) {
    const pt = sampleAt(s);
    if (pt) past.push(pt);
  }
  const nowPt = sampleAt(0);
  if (nowPt) {
    past.push(nowPt.clone());
    future.push(nowPt.clone());
  }
  for (let s = stepSec; s <= spanMinutes * 60; s += stepSec) {
    const pt = sampleAt(s);
    if (pt) future.push(pt);
  }

  return { past, future };
}

/**
 * Scans forward up to 8 hours to determine next AOS countdown & peak elevation over ground station.
 */
export function computeNextPassCountdown(
  satrec: SatRec,
  fromDate: Date,
  station: GroundStation
): PassPrediction {
  const observerGeo = {
    latitude: degreesToRadians(station.latDeg),
    longitude: degreesToRadians(station.lonDeg),
    height: station.altKm,
  };

  const getElev = (d: Date): number => {
    const pv = propagate(satrec, d);
    if (!pv || !pv.position || typeof pv.position === 'boolean') return -90;
    const gmst = gstime(d);
    const satEcf = eciToEcf(pv.position, gmst);
    const look = ecfToLookAngles(observerGeo, satEcf);
    return radiansToDegrees(look.elevation);
  };

  const nowElev = getElev(fromDate);
  if (nowElev > 0) {
    let peak = nowElev;
    for (let s = 30; s <= 900; s += 30) {
      const e = getElev(new Date(fromDate.getTime() + s * 1000));
      if (e > peak) peak = e;
      if (e <= 0) break;
    }
    return { inProgress: true, secondsUntilAOS: 0, maxElevationDeg: peak };
  }

  const horizonHours = 8;
  const stepSec = 25;
  const maxSteps = (horizonHours * 3600) / stepSec;

  for (let i = 1; i <= maxSteps; i++) {
    const tSec = i * stepSec;
    const e = getElev(new Date(fromDate.getTime() + tSec * 1000));
    if (e > 0) {
      let peak = e;
      for (let k = i + 1; k <= Math.min(maxSteps, i + 40); k++) {
        const ek = getElev(new Date(fromDate.getTime() + k * stepSec * 1000));
        if (ek > peak) peak = ek;
        if (ek <= 0) break;
      }
      return {
        inProgress: false,
        secondsUntilAOS: tSec,
        maxElevationDeg: peak,
      };
    }
  }

  return { inProgress: false, secondsUntilAOS: null, maxElevationDeg: 0 };
}
