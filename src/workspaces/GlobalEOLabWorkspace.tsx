import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  Activity,
  Calendar,
  Compass,
  Droplets,
  Globe,
  Layers,
  Link2,
  Loader2,
  Mountain,
  Plus,
  SplitSquareHorizontal,
  Sun,
  Target,
  Thermometer,
  Trash2,
  Wind,
  X,
} from 'lucide-react';
import { orbitalAudio } from '../lib/audio';
import {
  computeGeodesicMeasurementFeature,
  type MeasuredGisFeature,
} from '../lib/egyptianCadastral';
import {
  type BasemapId,
  buildGibsTileUrl,
  computeExtentKmFromZoom,
  fetchPointTelemetry,
  formatIsoDateOffset,
  type GeeLayerConfig,
  GIBS_LAYERS,
  type GibsLayerId,
  loadSavedGeeLayers,
  type PointTelemetryReport,
  resolveAvailableGibsDate,
  saveGeeLayers,
  type SpatialBookmark,
  STRATEGIC_BOOKMARKS,
} from '../lib/globalEoApis';
import {
  type GisToolMode,
  Stage5GisMeasurementSuite,
  Stage5GisMeasurementToolbar,
} from '../components/Stage5GisMeasurementSuite';
import {
  type ActiveTarget,
  createActiveTarget,
  type ThemeMode,
} from '../types/workspace';

export interface GlobalEOLabWorkspaceProps {
  activeLocation: ActiveTarget;
  onSelectLocation: (loc: ActiveTarget) => void;
  autoApplyOnClick: boolean;
  onToggleAutoApplyOnClick: () => void;
  hudHidden: boolean;
  theme: ThemeMode;
}

const TERRARIUM_SOURCE: maplibregl.RasterDEMSourceSpecification = {
  type: 'raster-dem',
  tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
  tileSize: 256,
  encoding: 'terrarium',
  maxzoom: 15,
};

const ESRI_SOURCE: maplibregl.RasterSourceSpecification = {
  type: 'raster',
  tiles: [
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  ],
  tileSize: 256,
  maxzoom: 19,
  attribution: 'Esri World Imagery',
};

const S2_SOURCE: maplibregl.RasterSourceSpecification = {
  type: 'raster',
  tiles: [
    'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2021_3857/default/g/{z}/{y}/{x}.jpg',
  ],
  tileSize: 256,
  maxzoom: 14,
  attribution: 'EOX Sentinel-2 Cloudless',
};

export const GlobalEOLabWorkspace: React.FC<GlobalEOLabWorkspaceProps> = ({
  activeLocation,
  onSelectLocation,
  autoApplyOnClick,
  onToggleAutoApplyOnClick,
  hudHidden,
  theme,
}) => {
  const isDay = theme === 'day';

  const autoApplyRef = useRef<boolean>(autoApplyOnClick);
  autoApplyRef.current = autoApplyOnClick;
  const activeExtentRef = useRef<number>(activeLocation.extentKm);
  activeExtentRef.current = activeLocation.extentKm;
  const onSelectLocationRef = useRef(onSelectLocation);
  onSelectLocationRef.current = onSelectLocation;

  const mainContainerRef = useRef<HTMLDivElement | null>(null);
  const compareContainerRef = useRef<HTMLDivElement | null>(null);
  const mainMapRef = useRef<maplibregl.Map | null>(null);
  const compareMapRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);

  // Layer & Map State
  const [basemap, setBasemap] = useState<BasemapId>('ESRI_OPTICAL');
  const [terrain3D, setTerrain3D] = useState<boolean>(true);
  const [gibsLayerId, setGibsLayerId] = useState<GibsLayerId>('MODIS_SWIR_721');
  const [gibsDate, setGibsDate] = useState<string>(() => formatIsoDateOffset(5));
  const [gibsAutoNote, setGibsAutoNote] = useState<string | null>(null);

  // GEE / Custom XYZ Connector State
  const [savedGeeLayers, setSavedGeeLayers] = useState<GeeLayerConfig[]>(() =>
    loadSavedGeeLayers()
  );
  const [activeGeeId, setActiveGeeId] = useState<string | null>(null);
  const [geeModalOpen, setGeeModalOpen] = useState<boolean>(false);
  const [geeNameInput, setGeeNameInput] = useState<string>('Sentinel-2 NDVI (Custom XYZ)');
  const [geeUrlInput, setGeeUrlInput] = useState<string>('');

  // Comparison / Opacity State
  const [overlayEnabled, setOverlayEnabled] = useState<boolean>(false);
  const [overlayOpacity, setOverlayOpacity] = useState<number>(0.78);
  const [splitCompare, setSplitCompare] = useState<boolean>(false);
  const [splitPercent, setSplitPercent] = useState<number>(50);

  // Bookmarks & Synced Location Ref
  const [activeBookmark, setActiveBookmark] = useState<SpatialBookmark>(
    STRATEGIC_BOOKMARKS[0]
  );
  const initialLocationRef = useRef<ActiveTarget>(activeLocation);
  const lastSyncedKeyRef = useRef<string>(
    `${activeLocation.lat.toFixed(5)},${activeLocation.lon.toFixed(5)}`
  );

  // Live Point Telemetry Inspector
  const [telemetry, setTelemetry] = useState<PointTelemetryReport | null>(null);
  const [telemetryLoading, setTelemetryLoading] = useState<boolean>(false);
  const telemetryReqIdRef = useRef<number>(0);

  // Part 2: GIS Engineering & Egyptian Cadastral Measurement Suite State
  const [measureMode, setMeasureMode] = useState<GisToolMode>('INSPECT');
  const [measurePanelOpen, setMeasurePanelOpen] = useState<boolean>(false);
  const [draftCoords, setDraftCoords] = useState<Array<[number, number]>>([]);
  const [savedFeatures, setSavedFeatures] = useState<MeasuredGisFeature[]>([]);
  const [bufferRadiusM, setBufferRadiusM] = useState<number>(250);
  const labelMarkersRef = useRef<maplibregl.Marker[]>([]);

  const measureModeRef = useRef<GisToolMode>(measureMode);
  measureModeRef.current = measureMode;
  const bufferRadiusRef = useRef<number>(bufferRadiusM);
  bufferRadiusRef.current = bufferRadiusM;
  const featureSeqRef = useRef<number>(1);

  // Helper to resolve current active comparison overlay URL & maxzoom
  const getActiveOverlaySpec = useCallback(() => {
    if (activeGeeId) {
      const custom = savedGeeLayers.find((g) => g.id === activeGeeId);
      if (custom) {
        return {
          url: custom.url,
          maxzoom: 18,
          label: custom.name,
        };
      }
    }
    if (gibsLayerId !== 'NONE') {
      const spec = GIBS_LAYERS.find((l) => l.id === gibsLayerId);
      if (spec) {
        return {
          url: buildGibsTileUrl(spec, gibsDate),
          maxzoom: spec.maxzoom,
          label: `${spec.name} (${gibsDate})`,
        };
      }
    }
    // Default fallback comparison layer = Sentinel-2 Cloudless
    return {
      url: S2_SOURCE.tiles![0],
      maxzoom: 14,
      label: 'Sentinel-2 Cloudless Mosaic',
    };
  }, [activeGeeId, savedGeeLayers, gibsLayerId, gibsDate]);

  // Query real-time APIs on map point click or bookmark fly-to
  const inspectLocation = useCallback(
    async (lat: number, lon: number, commitOnResolve = false) => {
      const reqId = ++telemetryReqIdRef.current;
      setTelemetryLoading(true);

      if (mainMapRef.current) {
        if (!markerRef.current) {
          const el = document.createElement('div');
          el.className =
            'h-5 w-5 rounded-full border-2 border-white bg-blue-600 shadow-[0_0_16px_rgba(37,99,235,0.9)] ring-4 ring-blue-400/40';
          markerRef.current = new maplibregl.Marker({ element: el })
            .setLngLat([lon, lat])
            .addTo(mainMapRef.current);
        } else {
          markerRef.current.setLngLat([lon, lat]);
        }
      }

      const report = await fetchPointTelemetry(lat, lon);
      if (reqId === telemetryReqIdRef.current) {
        setTelemetry(report);
        setTelemetryLoading(false);
        if (commitOnResolve) {
          const shortName =
            report.locationName.split(',')[0].trim() || report.locationName;
          lastSyncedKeyRef.current = `${lat.toFixed(5)},${lon.toFixed(5)}`;
          const zoomNow = mainMapRef.current?.getZoom() ?? 15;
          onSelectLocationRef.current(
            createActiveTarget({
              name: shortName,
              lat,
              lon,
              elevationM: report.elevationM,
              extentKm: computeExtentKmFromZoom(lat, zoomNow),
              updatedFromStage: 'GLOBAL_EO_LAB',
              zoom: zoomNow,
              pitch: mainMapRef.current?.getPitch() ?? 52,
              bearing: mainMapRef.current?.getBearing() ?? 0,
            })
          );
        }
      }
    },
    []
  );

  // Auto-probe valid NASA GIBS date when user switches GIBS layer
  useEffect(() => {
    if (gibsLayerId === 'NONE') {
      setGibsAutoNote(null);
      return;
    }
    const spec = GIBS_LAYERS.find((l) => l.id === gibsLayerId);
    if (!spec) return;

    let cancelled = false;
    resolveAvailableGibsDate(spec, gibsDate).then(({ dateStr, autoAdjusted }) => {
      if (cancelled) return;
      if (dateStr !== gibsDate) {
        setGibsDate(dateStr);
        setGibsAutoNote(`Auto-synced latest pass: ${dateStr}`);
      } else if (!autoAdjusted) {
        setGibsAutoNote(`Verified pass: ${dateStr}`);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [gibsLayerId]);

  // Initialize Primary MapLibre GL 3D Terrain Map
  useEffect(() => {
    const container = mainContainerRef.current;
    if (!container) return;

    const initLoc = initialLocationRef.current;
    const map = new maplibregl.Map({
      container,
      center: [initLoc.lon, initLoc.lat],
      zoom: initLoc.zoom ?? 18,
      pitch: initLoc.pitch ?? 55,
      bearing: initLoc.bearing ?? -15,
      maxPitch: 75,
      style: {
        version: 8,
        sources: {
          'terrain-dem': TERRARIUM_SOURCE,
          'esri-optical': ESRI_SOURCE,
          's2-cloudless': S2_SOURCE,
        },
        layers: [
          {
            id: 'esri-layer',
            type: 'raster',
            source: 'esri-optical',
            layout: { visibility: 'visible' },
          },
          {
            id: 's2-layer',
            type: 'raster',
            source: 's2-cloudless',
            layout: { visibility: 'none' },
          },
        ],
        terrain: { source: 'terrain-dem', exaggeration: 1.5 },
      },
    });

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');

    map.on('load', () => {
      try {
        map.setSky({
          'sky-color': isDay ? '#3b82f6' : '#030712',
          'horizon-color': isDay ? '#dbeafe' : '#0f172a',
          'fog-color': isDay ? '#e2e8f0' : '#060b16',
          'sky-horizon-blend': 0.55,
          'horizon-fog-blend': 0.65,
          'fog-ground-blend': 0.75,
        });
      } catch {
        // Sky optional on older contexts
      }

      // Initialize Vector GeoJSON Sources & Layers for GIS Cadastral Measurements
      const emptyFc: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
      if (!map.getSource('gis-polys-src')) {
        map.addSource('gis-polys-src', { type: 'geojson', data: emptyFc });
        map.addLayer({
          id: 'gis-polys-fill',
          type: 'fill',
          source: 'gis-polys-src',
          paint: {
            'fill-color': [
              'match',
              ['get', 'kind'],
              'SPATIAL_BUFFER',
              '#f59e0b',
              '#10b981',
            ],
            'fill-opacity': 0.24,
          },
        });
        map.addLayer({
          id: 'gis-polys-line',
          type: 'line',
          source: 'gis-polys-src',
          paint: {
            'line-color': [
              'match',
              ['get', 'kind'],
              'SPATIAL_BUFFER',
              '#f59e0b',
              '#34d399',
            ],
            'line-width': 2.6,
          },
        });
      }

      if (!map.getSource('gis-lines-src')) {
        map.addSource('gis-lines-src', { type: 'geojson', data: emptyFc });
        map.addLayer({
          id: 'gis-lines-layer',
          type: 'line',
          source: 'gis-lines-src',
          paint: {
            'line-color': '#38bdf8',
            'line-width': 3.0,
            'line-dasharray': [2, 1.2],
          },
        });
      }

      if (!map.getSource('gis-pts-src')) {
        map.addSource('gis-pts-src', { type: 'geojson', data: emptyFc });
        map.addLayer({
          id: 'gis-pts-layer',
          type: 'circle',
          source: 'gis-pts-src',
          paint: {
            'circle-radius': 5.5,
            'circle-color': '#ffffff',
            'circle-stroke-width': 2.5,
            'circle-stroke-color': '#0284c7',
          },
        });
      }

      void inspectLocation(initLoc.lat, initLoc.lon);
    });

    map.on('click', (e: maplibregl.MapMouseEvent) => {
      const modeNow = measureModeRef.current;
      if (modeNow === 'AREA' || modeNow === 'DISTANCE') {
        orbitalAudio.playClick(1046.5);
        setDraftCoords((prev) => [...prev, [e.lngLat.lng, e.lngLat.lat]]);
        return;
      }
      if (modeNow === 'BUFFER') {
        orbitalAudio.playLockTone(523.25, 783.99);
        const feat = computeGeodesicMeasurementFeature(
          `BUF-${String(featureSeqRef.current++).padStart(2, '0')}`,
          'SPATIAL_BUFFER',
          [[e.lngLat.lng, e.lngLat.lat]],
          bufferRadiusRef.current
        );
        if (feat) {
          setSavedFeatures((prev) => [...prev, feat]);
        }
        return;
      }

      orbitalAudio.playClick(987.77);
      const shouldAuto = autoApplyRef.current;
      if (shouldAuto) {
        lastSyncedKeyRef.current = `${e.lngLat.lat.toFixed(5)},${e.lngLat.lng.toFixed(5)}`;
        onSelectLocationRef.current(
          createActiveTarget({
            name: `Map Pick (${e.lngLat.lat.toFixed(3)}°, ${e.lngLat.lng.toFixed(3)}°)`,
            lat: e.lngLat.lat,
            lon: e.lngLat.lng,
            extentKm: computeExtentKmFromZoom(e.lngLat.lat, map.getZoom()),
            updatedFromStage: 'GLOBAL_EO_LAB',
            zoom: map.getZoom(),
            pitch: map.getPitch(),
            bearing: map.getBearing(),
          })
        );
      }
      void inspectLocation(e.lngLat.lat, e.lngLat.lng, shouldAuto);
    });

    mainMapRef.current = map;

    return () => {
      labelMarkersRef.current.forEach((m) => m.remove());
      labelMarkersRef.current = [];
      markerRef.current?.remove();
      markerRef.current = null;
      map.remove();
      mainMapRef.current = null;
    };
  }, [inspectLocation]);

  // Synchronize GIS Measurement GeoJSON sources, centroid Arabic labels & cursor style
  useEffect(() => {
    const map = mainMapRef.current;
    if (!map) return;

    map.getCanvas().style.cursor = measureMode === 'INSPECT' ? '' : 'crosshair';

    const syncSources = () => {
      if (!map.isStyleLoaded()) return;
      const polySrc = map.getSource('gis-polys-src') as maplibregl.GeoJSONSource | undefined;
      const lineSrc = map.getSource('gis-lines-src') as maplibregl.GeoJSONSource | undefined;
      const ptSrc = map.getSource('gis-pts-src') as maplibregl.GeoJSONSource | undefined;
      if (!polySrc || !lineSrc || !ptSrc) return;

      const liveDraft =
        measureMode === 'AREA' && draftCoords.length >= 3
          ? computeGeodesicMeasurementFeature('DRAFT', 'PARCEL_AREA', draftCoords)
          : measureMode === 'DISTANCE' && draftCoords.length >= 2
            ? computeGeodesicMeasurementFeature('DRAFT', 'DISTANCE_AZIMUTH', draftCoords)
            : null;

      const allToRender = [...savedFeatures, ...(liveDraft ? [liveDraft] : [])];

      const polyFeatures: GeoJSON.Feature[] = allToRender
        .filter((f) => f.kind === 'PARCEL_AREA' || f.kind === 'SPATIAL_BUFFER')
        .map((f) => ({
          type: 'Feature',
          geometry: f.geometry,
          properties: { id: f.id, kind: f.kind },
        }));

      const lineFeatures: GeoJSON.Feature[] = allToRender
        .filter((f) => f.kind === 'DISTANCE_AZIMUTH')
        .map((f) => ({
          type: 'Feature',
          geometry: f.geometry,
          properties: { id: f.id },
        }));

      // If AREA draft only has 2 points so far, show connecting segment in lines
      if (measureMode === 'AREA' && draftCoords.length === 2) {
        lineFeatures.push({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: draftCoords },
          properties: { id: 'DRAFT-EDGE' },
        });
      }

      const ptFeatures: GeoJSON.Feature[] = draftCoords.map((coord, idx) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: coord },
        properties: { idx },
      }));

      polySrc.setData({ type: 'FeatureCollection', features: polyFeatures });
      lineSrc.setData({ type: 'FeatureCollection', features: lineFeatures });
      ptSrc.setData({ type: 'FeatureCollection', features: ptFeatures });

      // Update floating HTML centroid labels (works across all basemaps without PBF glyph URLs)
      labelMarkersRef.current.forEach((m) => m.remove());
      labelMarkersRef.current = allToRender.map((f) => {
        const el = document.createElement('div');
        el.dir = f.kind === 'DISTANCE_AZIMUTH' ? 'ltr' : 'rtl';
        el.className =
          'pointer-events-none whitespace-nowrap rounded-md border border-white/60 bg-slate-950/90 px-2 py-0.5 text-[11px] font-bold text-white shadow-lg backdrop-blur-sm';
        el.textContent =
          f.kind === 'PARCEL_AREA' && f.cadastral
            ? f.cadastral.breakdownAr
            : f.kind === 'SPATIAL_BUFFER' && f.cadastral
              ? `Buffer ${f.bufferRadiusM}m • ${f.cadastral.breakdownAr}`
              : f.label;
        return new maplibregl.Marker({ element: el, anchor: 'center' })
          .setLngLat([f.centroidLon, f.centroidLat])
          .addTo(map);
      });
    };

    if (map.isStyleLoaded()) syncSources();
    else map.once('load', syncSources);
  }, [measureMode, draftCoords, savedFeatures]);

  // Sync Stage 05 camera & telemetry whenever activeLocation changes via GlobalSearchBar or other stages
  useEffect(() => {
    const key = `${activeLocation.lat.toFixed(5)},${activeLocation.lon.toFixed(5)}`;
    if (lastSyncedKeyRef.current === key) return;
    lastSyncedKeyRef.current = key;

    const matchingBm = STRATEGIC_BOOKMARKS.find(
      (bm) =>
        Math.abs(bm.lat - activeLocation.lat) < 0.002 &&
        Math.abs(bm.lon - activeLocation.lon) < 0.002
    );
    if (matchingBm) {
      setActiveBookmark(matchingBm);
    }

    mainMapRef.current?.flyTo({
      center: [activeLocation.lon, activeLocation.lat],
      zoom: activeLocation.zoom ?? 14.5,
      pitch: activeLocation.pitch ?? 50,
      bearing: activeLocation.bearing ?? 0,
      duration: 1900,
      essential: true,
    });
    void inspectLocation(activeLocation.lat, activeLocation.lon);
  }, [activeLocation, inspectLocation]);

  // Update Basemap, 3D Terrain, Sky & Overlay Layer on Primary Map
  useEffect(() => {
    const map = mainMapRef.current;
    if (!map) return;

    const applyUpdates = () => {
      if (!map.isStyleLoaded()) return;

      map.setLayoutProperty(
        'esri-layer',
        'visibility',
        basemap === 'ESRI_OPTICAL' ? 'visible' : 'none'
      );
      map.setLayoutProperty(
        's2-layer',
        'visibility',
        basemap === 'SENTINEL2_CLOUDLESS' ? 'visible' : 'none'
      );

      map.setTerrain(terrain3D ? { source: 'terrain-dem', exaggeration: 1.5 } : null);

      try {
        map.setSky({
          'sky-color': isDay ? '#3b82f6' : '#030712',
          'horizon-color': isDay ? '#dbeafe' : '#0f172a',
          'fog-color': isDay ? '#e2e8f0' : '#060b16',
          'sky-horizon-blend': 0.55,
          'horizon-fog-blend': 0.65,
          'fog-ground-blend': 0.75,
        });
      } catch {
        // Ignore if unsupported
      }

      // Manage overlay source/layer on mainMap (visible when overlayEnabled && !splitCompare)
      const shouldShowOnMain = overlayEnabled && !splitCompare;
      if (map.getLayer('eo-overlay-layer')) map.removeLayer('eo-overlay-layer');
      if (map.getSource('eo-overlay-src')) map.removeSource('eo-overlay-src');

      if (shouldShowOnMain) {
        const spec = getActiveOverlaySpec();
        map.addSource('eo-overlay-src', {
          type: 'raster',
          tiles: [spec.url],
          tileSize: 256,
          maxzoom: spec.maxzoom,
        });
        map.addLayer({
          id: 'eo-overlay-layer',
          type: 'raster',
          source: 'eo-overlay-src',
          paint: { 'raster-opacity': overlayOpacity },
        });
      }
    };

    if (map.isStyleLoaded()) applyUpdates();
    else map.once('load', applyUpdates);
  }, [basemap, terrain3D, isDay, overlayEnabled, overlayOpacity, splitCompare, getActiveOverlaySpec]);

  // Synchronized Split-Screen Comparison Map (Right Half)
  useEffect(() => {
    const mainMap = mainMapRef.current;
    const compContainer = compareContainerRef.current;
    if (!splitCompare || !mainMap || !compContainer) return;

    const spec = getActiveOverlaySpec();
    const cMap = new maplibregl.Map({
      container: compContainer,
      interactive: false,
      attributionControl: false,
      center: mainMap.getCenter(),
      zoom: mainMap.getZoom(),
      pitch: mainMap.getPitch(),
      bearing: mainMap.getBearing(),
      style: {
        version: 8,
        sources: {
          'terrain-dem': TERRARIUM_SOURCE,
          'compare-src': {
            type: 'raster',
            tiles: [spec.url],
            tileSize: 256,
            maxzoom: spec.maxzoom,
          },
        },
        layers: [
          {
            id: 'compare-layer',
            type: 'raster',
            source: 'compare-src',
            paint: { 'raster-opacity': 1.0 },
          },
        ],
        terrain: terrain3D ? { source: 'terrain-dem', exaggeration: 1.5 } : undefined,
      },
    });

    compareMapRef.current = cMap;

    const syncMove = () => {
      cMap.jumpTo({
        center: mainMap.getCenter(),
        zoom: mainMap.getZoom(),
        bearing: mainMap.getBearing(),
        pitch: mainMap.getPitch(),
      });
    };

    mainMap.on('move', syncMove);
    return () => {
      mainMap.off('move', syncMove);
      cMap.remove();
      compareMapRef.current = null;
    };
  }, [splitCompare, terrain3D, getActiveOverlaySpec]);

  const handleFlyToBookmark = (bm: SpatialBookmark) => {
    orbitalAudio.playStageTransition();
    setActiveBookmark(bm);
    lastSyncedKeyRef.current = `${bm.lat.toFixed(5)},${bm.lon.toFixed(5)}`;
    mainMapRef.current?.flyTo({
      center: [bm.lon, bm.lat],
      zoom: bm.zoom,
      pitch: bm.pitch,
      bearing: bm.bearing ?? 0,
      duration: 2100,
      essential: true,
    });
    void inspectLocation(bm.lat, bm.lon, false);
    onSelectLocation(
      createActiveTarget({
        name: bm.titleEn,
        arabicName: bm.titleAr,
        lat: bm.lat,
        lon: bm.lon,
        extentKm: bm.defaultExtentKm ?? activeLocation.extentKm,
        updatedFromStage: 'BOOKMARK',
        zoom: bm.zoom,
        pitch: bm.pitch,
        bearing: bm.bearing ?? 0,
        altKm: 0.08,
      })
    );
  };

  const handlePromoteTelemetryToActiveTarget = () => {
    if (!telemetry) return;
    orbitalAudio.playLockTone(523.25, 783.99);
    lastSyncedKeyRef.current = `${telemetry.lat.toFixed(5)},${telemetry.lon.toFixed(5)}`;
    const shortName = telemetry.locationName.split(',')[0].trim() || telemetry.locationName;
    const curZoom = mainMapRef.current?.getZoom() ?? 15;
    onSelectLocation(
      createActiveTarget({
        name: shortName,
        lat: telemetry.lat,
        lon: telemetry.lon,
        elevationM: telemetry.elevationM,
        extentKm: computeExtentKmFromZoom(telemetry.lat, curZoom),
        updatedFromStage: 'GLOBAL_EO_LAB',
        zoom: curZoom,
        pitch: mainMapRef.current?.getPitch() ?? 52,
        bearing: mainMapRef.current?.getBearing() ?? 0,
      })
    );
  };

  const handleAddGeeLayer = (e: React.FormEvent) => {
    e.preventDefault();
    const url = geeUrlInput.trim();
    if (!url) return;
    const item: GeeLayerConfig = {
      id: `gee-${Date.now()}`,
      name: geeNameInput.trim() || 'Custom GEE Layer',
      url,
    };
    const next = [item, ...savedGeeLayers];
    setSavedGeeLayers(next);
    saveGeeLayers(next);
    setActiveGeeId(item.id);
    setOverlayEnabled(true);
    setGeeUrlInput('');
    setGeeModalOpen(false);
    orbitalAudio.playLockTone(523.25, 783.99);
  };

  const handleDeleteGeeLayer = (id: string) => {
    const next = savedGeeLayers.filter((g) => g.id !== id);
    setSavedGeeLayers(next);
    saveGeeLayers(next);
    if (activeGeeId === id) setActiveGeeId(null);
  };

  const handleChangeMeasureMode = (nextMode: GisToolMode) => {
    orbitalAudio.playClick(987.77);
    setMeasureMode(nextMode);
    setDraftCoords([]);
    if (nextMode !== 'INSPECT') {
      setMeasurePanelOpen(true);
    }
  };

  const handleFinishDraft = () => {
    if (measureMode === 'AREA' && draftCoords.length >= 3) {
      const feat = computeGeodesicMeasurementFeature(
        `PCL-${String(featureSeqRef.current++).padStart(2, '0')}`,
        'PARCEL_AREA',
        draftCoords
      );
      if (feat) {
        setSavedFeatures((prev) => [...prev, feat]);
        setDraftCoords([]);
        orbitalAudio.playLockTone(523.25, 783.99);
      }
    } else if (measureMode === 'DISTANCE' && draftCoords.length >= 2) {
      const feat = computeGeodesicMeasurementFeature(
        `DST-${String(featureSeqRef.current++).padStart(2, '0')}`,
        'DISTANCE_AZIMUTH',
        draftCoords
      );
      if (feat) {
        setSavedFeatures((prev) => [...prev, feat]);
        setDraftCoords([]);
        orbitalAudio.playLockTone(523.25, 783.99);
      }
    }
  };

  const handleApplyBufferToLatest = () => {
    const target = savedFeatures[savedFeatures.length - 1];
    if (!target) return;
    let ring: Array<[number, number]> = [];
    if (target.geometry.type === 'Polygon') {
      ring = target.geometry.coordinates[0] as Array<[number, number]>;
    } else if (target.geometry.type === 'LineString') {
      ring = target.geometry.coordinates as Array<[number, number]>;
    }
    if (ring.length === 0) return;
    const feat = computeGeodesicMeasurementFeature(
      `BUF-${String(featureSeqRef.current++).padStart(2, '0')}`,
      'SPATIAL_BUFFER',
      ring,
      bufferRadiusM
    );
    if (feat) {
      setSavedFeatures((prev) => [...prev, feat]);
      orbitalAudio.playLockTone(523.25, 783.99);
    }
  };

  const activeSpec = getActiveOverlaySpec();

  return (
    <div
      className={`relative min-h-0 flex-1 w-full overflow-hidden ${
        isDay ? 'bg-[#e2e8f0]' : 'bg-[#030711]'
      }`}
    >
      {/* Primary Interactive 3D MapLibre Canvas */}
      <div ref={mainContainerRef} className="absolute inset-0 h-full w-full" />

      {/* Synchronized Split-Screen Comparison Map Canvas */}
      {splitCompare && (
        <>
          <div
            ref={compareContainerRef}
            className="pointer-events-none absolute inset-0 h-full w-full"
            style={{ clipPath: `inset(0 0 0 ${splitPercent}%)` }}
          />
          {/* Crisp Split-Screen Divider Line */}
          <div
            className="pointer-events-none absolute inset-y-0 z-10 w-0.5 bg-cyan-400 shadow-[0_0_14px_rgba(34,211,238,0.95)]"
            style={{ left: `${splitPercent}%` }}
          >
            <div className="absolute top-1/2 -left-14 -translate-y-1/2 rounded bg-slate-950/85 px-2 py-0.5 font-mono-tabular text-[9px] font-bold text-cyan-300 shadow">
              OPTICAL ◄► EO
            </div>
          </div>
        </>
      )}

      {!hudHidden && (
        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between p-3 lg:p-4">
          {/* TOP CONTROL BAR: ACTIVE AOI BADGE + GIS MEASURE TOOLS + BASEMAP + SPLIT SWIPE + GEE */}
          <div className="pointer-events-auto studio-panel flex flex-wrap items-center justify-between gap-2 rounded-lg px-3.5 py-2">
            {/* Active Location Telemetry Pill + GIS Measurement Mode Strip */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono-tabular flex items-center gap-1.5 rounded-md border border-blue-500/35 bg-blue-500/10 px-2.5 py-1 text-[11px] font-bold text-blue-700 dark:border-sky-400/35 dark:bg-sky-500/15 dark:text-sky-200">
                <Target className="h-3.5 w-3.5 shrink-0" />
                <span className="max-w-[200px] truncate">{activeLocation.name}</span>
                <span className="opacity-70">
                  • {activeLocation.lat.toFixed(4)}°N, {activeLocation.lon.toFixed(4)}°E
                </span>
              </span>

              <Stage5GisMeasurementToolbar
                mode={measureMode}
                onChangeMode={handleChangeMeasureMode}
                panelOpen={measurePanelOpen}
                onTogglePanelOpen={() => setMeasurePanelOpen((v) => !v)}
                featureCount={savedFeatures.length}
                theme={theme}
              />
            </div>

            {/* Right Controls: 3D Terrain, Basemap, Split-Screen Swipe, GEE Connector */}
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="studio-subcard flex items-center rounded-md p-0.5 text-[11px]">
                <button
                  onClick={() => {
                    orbitalAudio.playClick(987.77);
                    setBasemap('ESRI_OPTICAL');
                  }}
                  className={`rounded px-2 py-1 font-semibold transition ${
                    basemap === 'ESRI_OPTICAL'
                      ? 'bg-blue-600 text-white'
                      : 'opacity-75 hover:opacity-100'
                  }`}
                >
                  Esri High-Res
                </button>
                <button
                  onClick={() => {
                    orbitalAudio.playClick(987.77);
                    setBasemap('SENTINEL2_CLOUDLESS');
                  }}
                  className={`rounded px-2 py-1 font-semibold transition ${
                    basemap === 'SENTINEL2_CLOUDLESS'
                      ? 'bg-blue-600 text-white'
                      : 'opacity-75 hover:opacity-100'
                  }`}
                >
                  Sentinel-2 Cloudless
                </button>
              </div>

              <button
                onClick={() => {
                  orbitalAudio.playClick(880);
                  setTerrain3D((v) => !v);
                }}
                className={`font-mono-tabular flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition ${
                  terrain3D
                    ? isDay
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                    : 'studio-subcard opacity-75'
                }`}
              >
                <Mountain className="h-3.5 w-3.5" />
                3D DEM {terrain3D ? 'ON' : '2D'}
              </button>

              <button
                onClick={() => {
                  orbitalAudio.playClick(1046.5);
                  setSplitCompare((v) => !v);
                }}
                className={`font-mono-tabular flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition ${
                  splitCompare
                    ? 'border-cyan-500 bg-cyan-600 text-white'
                    : 'studio-subcard hover:border-blue-400'
                }`}
              >
                <SplitSquareHorizontal className="h-3.5 w-3.5" />
                SWIPE COMPARE
              </button>

              {splitCompare && (
                <div className="studio-subcard flex items-center gap-1.5 rounded-md px-2 py-1 text-[10px]">
                  <input
                    type="range"
                    min={8}
                    max={92}
                    value={splitPercent}
                    onChange={(e) => setSplitPercent(Number(e.target.value))}
                    className="h-1.5 w-24 cursor-pointer accent-cyan-500"
                  />
                  <span className="font-mono-tabular font-bold">{splitPercent}%</span>
                </div>
              )}

              <button
                onClick={() => setGeeModalOpen(true)}
                className="font-mono-tabular flex items-center gap-1 rounded-md border border-amber-500/50 bg-amber-500/15 px-2.5 py-1 text-[11px] font-bold text-amber-800 transition hover:bg-amber-500/25 dark:text-amber-300"
              >
                <Link2 className="h-3.5 w-3.5" />
                GEE XYZ
              </button>
            </div>
          </div>

          {/* LEFT & RIGHT RAILS */}
          <div className="my-2.5 flex min-h-0 flex-1 items-start justify-between gap-4 overflow-hidden">
            {/* LEFT PANEL: STRATEGIC BOOKMARKS & NASA GIBS / GEE LAYERS */}
            <aside className="pointer-events-auto flex max-h-full w-80 flex-col gap-2.5 overflow-y-auto pr-0.5">
              {/* Strategic Case-Study Bookmarks */}
              <div className="studio-panel rounded-lg p-3">
                <div className="flex items-center justify-between border-b border-slate-300/40 pb-2 dark:border-slate-800/80">
                  <span className="font-mono-tabular flex items-center gap-1.5 text-[11px] font-bold tracking-[0.1em] text-blue-700 dark:text-sky-300">
                    <Compass className="h-3.5 w-3.5" />
                    STRATEGIC FLY-TO BOOKMARKS
                  </span>
                  <span className="font-mono-tabular text-[9px] opacity-65">3D FLY</span>
                </div>

                <div className="mt-2 flex flex-col gap-1.5">
                  {STRATEGIC_BOOKMARKS.map((bm, i) => {
                    const active = activeBookmark.id === bm.id;
                    return (
                      <button
                        key={bm.id}
                        onClick={() => handleFlyToBookmark(bm)}
                        className={`rounded-md border p-2 text-left transition ${
                          active
                            ? isDay
                              ? 'border-blue-500 bg-blue-50/90 shadow-sm'
                              : 'border-sky-400/70 bg-sky-950/45'
                            : 'studio-subcard hover:border-blue-400/60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span dir="rtl" className="font-arabic text-xs font-bold">
                            {i + 1}. {bm.titleAr}
                          </span>
                        </div>
                        <div className="font-mono-tabular mt-0.5 text-[10px] opacity-75">
                          {bm.titleEn}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Contextual Case-Study Banner */}
                <div className="studio-subcard mt-2 rounded-md p-2 text-[11px] leading-snug">
                  <div dir="rtl" className="font-arabic font-semibold text-emerald-700 dark:text-emerald-300">
                    {activeBookmark.descriptionAr}
                  </div>
                  <div className="mt-1 text-[10px] opacity-75">
                    {activeBookmark.descriptionEn}
                  </div>
                </div>
              </div>

              {/* NASA GIBS Daily Satellite Layers & GEE Custom Overlay */}
              <div className="studio-panel rounded-lg p-3">
                <div className="flex items-center justify-between border-b border-slate-300/40 pb-2 dark:border-slate-800/80">
                  <span className="font-mono-tabular flex items-center gap-1.5 text-[11px] font-bold tracking-[0.1em] text-emerald-700 dark:text-emerald-300">
                    <Layers className="h-3.5 w-3.5" />
                    NASA GIBS &amp; GEE SPECTRAL
                  </span>
                  <button
                    onClick={() => {
                      orbitalAudio.playClick(932.33);
                      setOverlayEnabled((v) => !v);
                    }}
                    className={`font-mono-tabular rounded px-2 py-0.5 text-[10px] font-bold ${
                      overlayEnabled || splitCompare
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-300/60 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {overlayEnabled || splitCompare ? 'ACTIVE' : 'OFF'}
                  </button>
                </div>

                {/* Date Picker */}
                <div className="mt-2">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="flex items-center gap-1 font-semibold opacity-80">
                      <Calendar className="h-3 w-3 text-blue-600 dark:text-sky-400" />
                      NASA GIBS Pass Date
                    </span>
                    <input
                      type="date"
                      value={gibsDate}
                      onChange={(e) => {
                        setGibsDate(e.target.value);
                        setGibsAutoNote(null);
                      }}
                      className="studio-subcard font-mono-tabular rounded px-1.5 py-0.5 text-[10px] outline-none"
                    />
                  </div>
                  {gibsAutoNote && (
                    <div className="font-mono-tabular mt-1 text-[9px] font-semibold text-emerald-700 dark:text-emerald-300">
                      ✓ {gibsAutoNote}
                    </div>
                  )}
                </div>

                <div className="mt-2 flex flex-col gap-1">
                  {GIBS_LAYERS.map((layer) => {
                    const selected = !activeGeeId && gibsLayerId === layer.id;
                    return (
                      <button
                        key={layer.id}
                        onClick={() => {
                          orbitalAudio.playRadarPing();
                          setActiveGeeId(null);
                          setGibsLayerId(layer.id);
                          setOverlayEnabled(true);
                        }}
                        className={`rounded-md border p-2 text-left text-[11px] transition ${
                          selected && (overlayEnabled || splitCompare)
                            ? isDay
                              ? 'border-emerald-500 bg-emerald-50 font-semibold'
                              : 'border-emerald-400/60 bg-emerald-950/40'
                            : 'studio-subcard hover:border-emerald-400/50'
                        }`}
                      >
                        <div className="font-bold">{layer.name}</div>
                        <div dir="rtl" className="font-arabic text-[10px] opacity-80">
                          {layer.arabicName}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Saved GEE Custom XYZ Layers */}
                {savedGeeLayers.length > 0 && (
                  <div className="mt-2.5 border-t border-slate-300/40 pt-2 dark:border-slate-800/80">
                    <div className="font-mono-tabular mb-1 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                      SAVED GEE / CUSTOM XYZ LAYERS
                    </div>
                    <div className="flex flex-col gap-1">
                      {savedGeeLayers.map((g) => (
                        <div
                          key={g.id}
                          className={`flex items-center justify-between rounded border px-2 py-1 text-[11px] ${
                            activeGeeId === g.id
                              ? 'border-amber-500 bg-amber-500/15 font-bold'
                              : 'studio-subcard'
                          }`}
                        >
                          <button
                            onClick={() => {
                              setActiveGeeId(g.id);
                              setOverlayEnabled(true);
                            }}
                            className="flex-1 truncate text-left"
                          >
                            {g.name}
                          </button>
                          <button
                            onClick={() => handleDeleteGeeLayer(g.id)}
                            className="ml-1.5 text-rose-500 hover:text-rose-600"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {overlayEnabled && !splitCompare && (
                  <div className="mt-2.5 border-t border-slate-300/40 pt-2 text-[10px] dark:border-slate-800/80">
                    <div className="flex justify-between font-medium">
                      <span className="truncate max-w-[190px]">{activeSpec.label}</span>
                      <span className="font-mono-tabular font-bold">
                        {Math.round(overlayOpacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={overlayOpacity}
                      onChange={(e) => setOverlayOpacity(Number(e.target.value))}
                      className="mt-1 h-1.5 w-full cursor-pointer accent-emerald-600"
                    />
                  </div>
                )}
              </div>
            </aside>

            {/* RIGHT PANEL: GIS CADASTRAL SUITE (COLLAPSIBLE) + LIVE POINT TELEMETRY INSPECTOR */}
            <aside className="pointer-events-auto flex max-h-full w-88 flex-col gap-2.5 overflow-y-auto pl-0.5">
              <Stage5GisMeasurementSuite
                mode={measureMode}
                onChangeMode={handleChangeMeasureMode}
                draftCoords={draftCoords}
                savedFeatures={savedFeatures}
                bufferRadiusM={bufferRadiusM}
                onChangeBufferRadiusM={setBufferRadiusM}
                onUndoVertex={() => setDraftCoords((prev) => prev.slice(0, -1))}
                onFinishDraft={handleFinishDraft}
                onClearAll={() => {
                  setDraftCoords([]);
                  setSavedFeatures([]);
                }}
                onApplyBufferToLatest={handleApplyBufferToLatest}
                onDeleteFeature={(id) =>
                  setSavedFeatures((prev) => prev.filter((f) => f.id !== id))
                }
                panelOpen={measurePanelOpen}
                onTogglePanelOpen={() => setMeasurePanelOpen((v) => !v)}
                theme={theme}
              />

              <div className="studio-panel rounded-lg p-3.5">
                <div className="flex items-center justify-between border-b border-slate-300/40 pb-2 dark:border-slate-800/80">
                  <span className="font-mono-tabular flex items-center gap-1.5 text-[11px] font-bold tracking-[0.1em] text-blue-700 dark:text-cyan-300">
                    <Activity className="h-3.5 w-3.5" />
                    LIVE POINT TELEMETRY (API)
                  </span>
                  {telemetryLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
                  ) : (
                    <span className="font-mono-tabular text-[9px] font-bold text-emerald-600 dark:text-emerald-300">
                      OPEN-METEO • OSM
                    </span>
                  )}
                </div>

                {telemetry ? (
                  <div className="mt-2.5 space-y-2.5 text-xs">
                    {/* Reverse Geocoded Place & Dual Coordinates */}
                    <div>
                      <div className="text-sm font-bold leading-snug">
                        {telemetry.locationName}
                      </div>
                      <div className="studio-subcard font-mono-tabular mt-1.5 space-y-0.5 rounded-md p-2 text-[10px]">
                        <div>WGS-84: {telemetry.wgs84Text}</div>
                        <div className="font-bold text-blue-700 dark:text-sky-300">
                          UTM: {telemetry.utm.formatted}
                        </div>
                        <div className="flex justify-between pt-0.5 text-emerald-700 dark:text-emerald-300">
                          <span>DEM ELEVATION:</span>
                          <strong>
                            {telemetry.elevationM !== null
                              ? `${telemetry.elevationM.toFixed(1)} m ASL`
                              : 'N/A'}
                          </strong>
                        </div>
                      </div>

                      <div className="mt-2 flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={handlePromoteTelemetryToActiveTarget}
                          className="font-mono-tabular flex flex-1 items-center justify-center gap-1.5 rounded-md bg-gradient-to-r from-blue-600 to-emerald-600 px-2.5 py-1.5 text-[10.5px] font-bold text-white shadow-sm transition hover:brightness-110"
                        >
                          <Target className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">Set as Active Target for Stages 01–04</span>
                        </button>
                        <button
                          type="button"
                          onClick={onToggleAutoApplyOnClick}
                          title="Automatically push Stage 05 map clicks to Stages 01–04"
                          className={`font-mono-tabular shrink-0 rounded-md border px-2 py-1.5 text-[9.5px] font-bold transition ${
                            autoApplyOnClick
                              ? 'border-emerald-600 bg-emerald-600 text-white'
                              : 'studio-subcard opacity-80 hover:opacity-100'
                          }`}
                        >
                          AUTO {autoApplyOnClick ? 'ON' : 'OFF'}
                        </button>
                      </div>
                    </div>

                    {/* Environmental, Soil & Solar Grid */}
                    <div className="font-mono-tabular grid grid-cols-2 gap-1.5 text-[11px]">
                      <div className="studio-subcard rounded-md p-2">
                        <div className="flex items-center gap-1 text-[9px] opacity-70">
                          <Thermometer className="h-3 w-3 text-rose-500" />
                          AIR TEMP (2m)
                        </div>
                        <div className="mt-0.5 font-bold">
                          {telemetry.temperatureC !== null
                            ? `${telemetry.temperatureC.toFixed(1)} °C`
                            : '--'}
                        </div>
                      </div>

                      <div className="studio-subcard rounded-md p-2">
                        <div className="flex items-center gap-1 text-[9px] opacity-70">
                          <Sun className="h-3 w-3 text-amber-500" />
                          SOLAR RAD
                        </div>
                        <div className="mt-0.5 font-bold">
                          {telemetry.solarRadiationWm2 !== null
                            ? `${Math.round(telemetry.solarRadiationWm2)} W/m²`
                            : '--'}
                        </div>
                      </div>

                      <div className="studio-subcard rounded-md p-2">
                        <div className="flex items-center gap-1 text-[9px] opacity-70">
                          <Droplets className="h-3 w-3 text-blue-500" />
                          SOIL MOISTURE
                        </div>
                        <div className="mt-0.5 font-bold text-blue-700 dark:text-sky-300">
                          {telemetry.soilMoistureM3 !== null
                            ? `${telemetry.soilMoistureM3.toFixed(3)} m³/m³`
                            : '--'}
                        </div>
                      </div>

                      <div className="studio-subcard rounded-md p-2">
                        <div className="flex items-center gap-1 text-[9px] opacity-70">
                          <Wind className="h-3 w-3 text-teal-500" />
                          SOIL TEMP / WIND
                        </div>
                        <div className="mt-0.5 font-bold">
                          {telemetry.soilTempC !== null ? `${telemetry.soilTempC.toFixed(1)}°C` : '--'}{' '}
                          • {telemetry.windSpeedKmh !== null ? `${telemetry.windSpeedKmh.toFixed(0)}km/h` : '--'}
                        </div>
                      </div>
                    </div>

                    {/* 7-Day FAO Evapotranspiration ET0 Chart */}
                    {telemetry.et0Daily.length > 0 && (
                      <div className="studio-subcard rounded-md p-2.5">
                        <div className="font-mono-tabular mb-1.5 flex items-center justify-between text-[10px] font-bold">
                          <span>7-DAY FAO EVAPOTRANSPIRATION (ET₀)</span>
                          <span className="text-emerald-700 dark:text-emerald-300">mm/day</span>
                        </div>
                        <div className="flex h-16 items-end gap-1.5 pt-2">
                          {telemetry.et0Daily.map((d) => {
                            const maxMm = Math.max(
                              5,
                              ...telemetry.et0Daily.map((x) => x.mm)
                            );
                            const hPct = Math.max(8, (d.mm / maxMm) * 100);
                            return (
                              <div
                                key={d.date}
                                className="flex flex-1 flex-col items-center gap-0.5"
                              >
                                <span className="font-mono-tabular text-[8px] font-bold">
                                  {d.mm.toFixed(1)}
                                </span>
                                <div className="flex h-9 w-full items-end rounded-sm bg-slate-300/40 dark:bg-slate-800/70">
                                  <div
                                    className="w-full rounded-sm bg-gradient-to-t from-blue-600 to-emerald-500"
                                    style={{ height: `${hPct}%` }}
                                  />
                                </div>
                                <span className="font-mono-tabular text-[8px] opacity-65">
                                  {d.date}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="font-mono-tabular flex items-center justify-between text-[9px] opacity-65">
                      <span>CLICK ANYWHERE ON EARTH TO INSPECT</span>
                      <span>SYNCED {telemetry.fetchedAtIso} UTC</span>
                    </div>
                  </div>
                ) : (
                  <div className="mt-4 flex items-center gap-2 text-xs opacity-70">
                    <Globe className="h-4 w-4 animate-pulse text-blue-600" />
                    Click anywhere on the map to fetch live Open-Meteo &amp; DEM telemetry...
                  </div>
                )}
              </div>
            </aside>
          </div>
        </div>
      )}

      {/* GOOGLE EARTH ENGINE (GEE) / CUSTOM XYZ CONNECTOR MODAL */}
      {geeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div
            className={`w-full max-w-lg rounded-xl border p-5 shadow-2xl ${
              isDay
                ? 'border-slate-300 bg-white text-slate-900'
                : 'border-slate-700 bg-slate-950 text-slate-100'
            }`}
          >
            <div className="flex items-center justify-between border-b border-slate-300/50 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Link2 className="h-4 w-4 text-amber-500" />
                <h3 className="font-mono-tabular text-sm font-bold">
                  GOOGLE EARTH ENGINE (GEE) / CUSTOM XYZ CONNECTOR
                </h3>
              </div>
              <button
                onClick={() => setGeeModalOpen(false)}
                className="rounded p-1 opacity-70 hover:opacity-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleAddGeeLayer} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="font-semibold">Layer Label</label>
                <input
                  type="text"
                  value={geeNameInput}
                  onChange={(e) => setGeeNameInput(e.target.value)}
                  placeholder="e.g., Sentinel-2 10m NDVI (Egypt Delta)"
                  className="studio-subcard mt-1 w-full rounded-md px-3 py-2 text-xs outline-none"
                />
              </div>

              <div>
                <label className="font-semibold">
                  GEE XYZ Tile URL Template (must include {'{z}/{x}/{y}'})
                </label>
                <input
                  type="url"
                  required
                  value={geeUrlInput}
                  onChange={(e) => setGeeUrlInput(e.target.value)}
                  placeholder="https://earthengine.googleapis.com/v1/.../tiles/{z}/{x}/{y}"
                  className="studio-subcard font-mono-tabular mt-1 w-full rounded-md px-3 py-2 text-[11px] outline-none"
                />
              </div>

              {/* Quick Demo Preset Helper */}
              <div className="studio-subcard rounded-md p-2.5 text-[11px]">
                <div className="font-semibold opacity-80">
                  Quick Test Preset (Public OpenTopoMap / ESA WorldCover Style XYZ):
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setGeeNameInput('OpenTopoMap Contour Relief');
                      setGeeUrlInput('https://tile.opentopomap.org/{z}/{x}/{y}.png');
                    }}
                    className="rounded border border-blue-500/40 bg-blue-500/10 px-2 py-0.5 text-[10px] font-semibold text-blue-700 dark:text-sky-300"
                  >
                    Load OpenTopoMap XYZ
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setGeeNameInput('CartoDB Dark Vector Overlay');
                      setGeeUrlInput(
                        'https://basemaps.cartocdn.com/dark_only_labels/{z}/{x}/{y}.png'
                      );
                    }}
                    className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"
                  >
                    Load Carto Place Labels
                  </button>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setGeeModalOpen(false)}
                  className="studio-subcard rounded-md px-3 py-1.5 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex items-center gap-1.5 rounded-md bg-blue-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-blue-700"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Connect &amp; Activate Layer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
