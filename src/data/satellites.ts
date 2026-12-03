export type SensorType = 'SAR' | 'OPTICAL' | 'CREWED' | 'WEATHER' | 'COMMS';

export interface SatelliteConfig {
  id: string;
  noradId: number;
  name: string;
  code: string;
  agency: string;
  sensorType: SensorType;
  sensorLabel: string;
  swathWidthKm: number;
  spatialResLabel: string;
  spectralBandsLabel: string;
  revisitDaysLabel: string;
  offNadirDeg: number; // 0 for nadir optical, ~29 deg for SAR
  accentHex: string;
  fallbackTle1: string;
  fallbackTle2: string;
}

export const SATELLITE_FLEET: SatelliteConfig[] = [
  {
    id: 'sentinel-1a',
    noradId: 39634,
    name: 'Sentinel-1A',
    code: 'S1A // C-SAR',
    agency: 'ESA Copernicus',
    sensorType: 'SAR',
    sensorLabel: 'C-Band SAR Radar (5.405 GHz)',
    swathWidthKm: 250,
    spatialResLabel: '5 × 20 m (IW)',
    spectralBandsLabel: 'Dual-Pol VV+VH',
    revisitDaysLabel: '12d (6d Pair)',
    offNadirDeg: 29.0,
    accentHex: '#fb7185',
    fallbackTle1: '1 39634U 14016A   26336.50000000  .00000185  00000-0  49820-4 0  9997',
    fallbackTle2: '2 39634  98.1818  55.4210 0001362  89.4201 270.7124 14.59198231674129',
  },
  {
    id: 'sentinel-2a',
    noradId: 40697,
    name: 'Sentinel-2A',
    code: 'S2A // MSI',
    agency: 'ESA Copernicus',
    sensorType: 'OPTICAL',
    sensorLabel: 'Optical Multispectral (13 Bands)',
    swathWidthKm: 290,
    spatialResLabel: '10 m / 20 m',
    spectralBandsLabel: '13 (VNIR–SWIR)',
    revisitDaysLabel: '10d (5d Pair)',
    offNadirDeg: 0,
    accentHex: '#10b981',
    fallbackTle1: '1 40697U 15028A   26336.50000000  .00000112  00000-0  51240-4 0  9992',
    fallbackTle2: '2 40697  98.5689  51.8420 0001215  91.1140 269.0185 14.30818452598214',
  },
  {
    id: 'landsat-9',
    noradId: 49260,
    name: 'Landsat 9',
    code: 'L9 // OLI-2',
    agency: 'NASA / USGS',
    sensorType: 'OPTICAL',
    sensorLabel: 'Optical & Thermal IR (OLI-2 / TIRS-2)',
    swathWidthKm: 185,
    spatialResLabel: '15 m PAN / 30 m',
    spectralBandsLabel: '11 (OLI + TIR)',
    revisitDaysLabel: '16d (8d w/ L8)',
    offNadirDeg: 0,
    accentHex: '#38bdf8',
    fallbackTle1: '1 49260U 21088A   26336.50000000  .00000210  00000-0  56400-4 0  9995',
    fallbackTle2: '2 49260  98.2154  48.1050 0001190  87.5200 272.6120 14.57112840275120',
  },
  {
    id: 'iss',
    noradId: 25544,
    name: 'ISS (Zarya)',
    code: 'ISS // LEO LAB',
    agency: 'NASA / Roscosmos / ESA',
    sensorType: 'CREWED',
    sensorLabel: 'Crewed Orbital Station • Earth Cam',
    swathWidthKm: 210,
    spatialResLabel: '1.5 – 4.0 m',
    spectralBandsLabel: 'RGB / Hyperspec',
    revisitDaysLabel: '~3d Variable',
    offNadirDeg: 0,
    accentHex: '#60a5fa',
    fallbackTle1: '1 25544U 98067A   26336.50000000  .00016500  00000-0  29840-3 0  9994',
    fallbackTle2: '2 25544  51.6398 112.4520 0006420  96.2100 263.9500 15.49812450485121',
  },
  {
    id: 'noaa-20',
    noradId: 43013,
    name: 'NOAA-20',
    code: 'JPSS-1 // VIIRS',
    agency: 'NOAA / NASA',
    sensorType: 'WEATHER',
    sensorLabel: 'VIIRS Optical / Infrared Radiometer',
    swathWidthKm: 3000,
    spatialResLabel: '375 m / 750 m',
    spectralBandsLabel: '22 (VIS–LWIR)',
    revisitDaysLabel: '0.5d (Global)',
    offNadirDeg: 0,
    accentHex: '#22d3ee',
    fallbackTle1: '1 43013U 17073A   26336.50000000  .00000092  00000-0  58210-4 0  9991',
    fallbackTle2: '2 43013  98.7421 278.3100 0001450  84.1200 276.0200 14.19561240468128',
  },
  {
    id: 'egyptsat-a',
    noradId: 44047,
    name: 'EgyptSat-A',
    code: 'EGSA // EO-HR',
    agency: 'EgSA (Egypt Space Agency)',
    sensorType: 'OPTICAL',
    sensorLabel: 'High-Res Panchromatic & Multispectral',
    swathWidthKm: 160,
    spatialResLabel: '1.0 m PAN / 4 m',
    spectralBandsLabel: '5 (PAN + RGBN)',
    revisitDaysLabel: '2–3d Off-Nadir',
    offNadirDeg: 0,
    accentHex: '#34d399',
    fallbackTle1: '1 44047U 19008A   26336.50000000  .00000480  00000-0  62100-4 0  9990',
    fallbackTle2: '2 44047  97.9620  62.1850 0011200  95.4100 264.8200 14.74215600412054',
  },
  {
    id: 'nilesat-301',
    noradId: 52817,
    name: 'Nilesat-301',
    code: 'NIL // GEO-7W',
    agency: 'Nilesat Egypt',
    sensorType: 'COMMS',
    sensorLabel: 'Ku/Ka-Band Geostationary Relay (7°W)',
    swathWidthKm: 3500,
    spatialResLabel: 'GEO Spot Beam',
    spectralBandsLabel: 'Ku / Ka RF',
    revisitDaysLabel: 'Continuous 24/7',
    offNadirDeg: 0,
    accentHex: '#fbbf24',
    fallbackTle1: '1 52817U 22059A   26336.50000000 -.00000210  00000-0  00000+0 0  9998',
    fallbackTle2: '2 52817   0.0420  92.4100 0002410 142.1200 218.5100  1.00271240 16421',
  },
];

export interface TleRecord {
  noradId: number;
  line1: string;
  line2: string;
  source: 'CELESTRAK-LIVE' | 'ONBOARD-EPHEMERIS';
}

export async function fetchLiveTle(sat: SatelliteConfig): Promise<TleRecord> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 4500);
  try {
    const url = `https://celestrak.org/NORAD/elements/gp.php?CATNR=${sat.noradId}&FORMAT=TLE`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = (await res.text()).trim();
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const l1 = lines.find((l) => l.startsWith('1 '));
    const l2 = lines.find((l) => l.startsWith('2 '));
    if (l1 && l2 && l1.length >= 60 && l2.length >= 60) {
      return {
        noradId: sat.noradId,
        line1: l1,
        line2: l2,
        source: 'CELESTRAK-LIVE',
      };
    }
  } catch {
    // Graceful fallback to onboard ephemeris
  } finally {
    window.clearTimeout(timer);
  }
  return {
    noradId: sat.noradId,
    line1: sat.fallbackTle1,
    line2: sat.fallbackTle2,
    source: 'ONBOARD-EPHEMERIS',
  };
}
