import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  Building2,
  Compass,
  Droplets,
  Eye,
  EyeOff,
  Layers,
  MapPin,
  Ruler,
  Sun,
  Waves,
  Zap,
} from 'lucide-react';
import { orbitalAudio } from '../lib/audio';
import type { RealTerrainPatch } from '../lib/demSampler';
import {
  buildViewshedGeometry,
  generateDigitalTwinSceneData,
  nileCenterX,
  type SelectedTwinFeature,
  TWIN_WORLD_SIZE,
} from '../lib/digitalTwinData';
import { formatLatLon, latLonToUtm, localMetersToLatLon } from '../lib/geodesy';
import { fbm2D, seededRandom } from '../lib/noise';
import type { OsmFeatureCollection } from '../lib/osmOverpass';
import type { ActiveLocation, ThemeMode } from '../types/workspace';

export interface DigitalTwinWorkspaceProps {
  activeLocation: ActiveLocation;
  domainExtentKm: number;
  realPatch: RealTerrainPatch | null;
  osmData: OsmFeatureCollection | null;
  patchLoading: boolean;
  hudHidden: boolean;
  theme: ThemeMode;
}

type LayerKey =
  | 'buildings'
  | 'contours'
  | 'hydrology'
  | 'roads'
  | 'utilities'
  | 'parcels'
  | 'sensors';

interface LayerState {
  label: string;
  visible: boolean;
  opacity: number;
  color: string;
}

type ToolMode = 'INSPECT' | 'MEASURE' | 'VIEWSHED';

interface MeasureReadout {
  p1: THREE.Vector3;
  p2: THREE.Vector3 | null;
  slopeDistM: number;
  horizDistM: number;
  deltaZM: number;
  azimuthDeg: number;
}

function formatTimeOfDay(hoursFloat: number): string {
  const h = Math.floor(hoursFloat);
  const m = Math.round((hoursFloat - h) * 60) % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Procedural architectural curtain-wall & limestone facade PBR textures */
function createFacadeTextures(): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 512;
  const cMap = document.createElement('canvas');
  cMap.width = cMap.height = size;
  const ctx = cMap.getContext('2d')!;

  const cRough = document.createElement('canvas');
  cRough.width = cRough.height = size;
  const rCtx = cRough.getContext('2d')!;

  // Warm limestone / architectural concrete base
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#d4d4d8';
  rCtx.fillRect(0, 0, size, size);

  const rand = seededRandom(501);
  const cols = 8;
  const rows = 12;
  const cellW = size / cols;
  const cellH = size / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * cellW + 5;
      const y = r * cellH + 6;
      const w = cellW - 10;
      const h = cellH - 12;

      const lit = rand() > 0.72;
      ctx.fillStyle = lit ? '#bae6fd' : rand() > 0.5 ? '#334155' : '#1e3a5f';
      ctx.fillRect(x, y, w, h);

      // Glossy glass pane roughness (dark = shiny)
      rCtx.fillStyle = '#1f2937';
      rCtx.fillRect(x, y, w, h);
    }
    // Horizontal floor slab spandrel band
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(0, r * cellH, size, 4);
  }

  const map = new THREE.CanvasTexture(cMap);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(cRough);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  return { map, roughnessMap };
}

/** Procedural animated water ripple bump texture */
function createWaterRippleTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const w1 = Math.sin((u * 8 + v * 4) * Math.PI * 2) * 0.5 + 0.5;
      const w2 = fbm2D(u * 12, v * 12, 3, 2.0, 0.5, 99);
      const val = Math.round((w1 * 0.45 + w2 * 0.55) * 255);
      const i = (y * size + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = val;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  return tex;
}

const SKY_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uSunDir;
  varying vec3 vWorldPos;
  void main() {
    vec3 dir = normalize(vWorldPos);
    float h = clamp(dir.y * 1.4, 0.0, 1.0);
    vec3 col = mix(uHorizon, uZenith, pow(h, 0.65));
    float sunGlow = pow(max(dot(dir, normalize(uSunDir)), 0.0), 18.0);
    col += vec3(1.0, 0.88, 0.65) * sunGlow * 0.45;
    gl_FragColor = vec4(col, 1.0);
  }
`;

export const DigitalTwinWorkspace: React.FC<DigitalTwinWorkspaceProps> = ({
  activeLocation,
  domainExtentKm,
  realPatch,
  osmData,
  patchLoading,
  hudHidden,
  theme,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isDay = theme === 'day';

  const twinData = useMemo(
    () =>
      generateDigitalTwinSceneData(
        activeLocation.lat,
        activeLocation.lon,
        domainExtentKm,
        realPatch,
        osmData
      ),
    [activeLocation.lat, activeLocation.lon, domainExtentKm, realPatch, osmData]
  );

  const [layers, setLayers] = useState<Record<LayerKey, LayerState>>({
    buildings: { label: '3D Buildings (OSM / LoD2)', visible: true, opacity: 1.0, color: '#64748b' },
    contours: { label: 'Terrain Elevation Contours', visible: true, opacity: 0.72, color: '#0284c7' },
    hydrology: { label: 'Hydrology & Flood Plane', visible: true, opacity: 0.85, color: '#0369a1' },
    roads: { label: 'Road & Transit Network', visible: true, opacity: 0.96, color: '#475569' },
    utilities: { label: 'Subsurface Utilities (Water/Power)', visible: false, opacity: 0.9, color: '#d97706' },
    parcels: { label: 'Land-Use Zoning Parcels', visible: false, opacity: 0.42, color: '#059669' },
    sensors: { label: 'Live IoT Environmental Sensors', visible: true, opacity: 1.0, color: '#0891b2' },
  });

  const makeCenterGroundFeature = (): SelectedTwinFeature => {
    const utm = latLonToUtm(activeLocation.lat, activeLocation.lon);
    return {
      kind: 'GROUND',
      data: {
        id: 'AOI-TARGET-CENTER',
        name: activeLocation.arabicName || activeLocation.name,
        elevM: Number(twinData.centerElevM.toFixed(1)),
        latDeg: activeLocation.lat,
        lonDeg: activeLocation.lon,
        utmFormatted: utm.formatted,
      },
    };
  };

  const [floodMeters, setFloodMeters] = useState<number>(0);
  const [sunHour, setSunHour] = useState<number>(14.5);
  const [toolMode, setToolMode] = useState<ToolMode>('INSPECT');
  const [selectedFeature, setSelectedFeature] = useState<SelectedTwinFeature>(() => {
    const b0 = twinData.buildings[0];
    if (b0 && Math.hypot(b0.x, b0.z) < 12) {
      return { kind: 'BUILDING', data: b0 };
    }
    return makeCenterGroundFeature();
  });

  useEffect(() => {
    const b0 = twinData.buildings[0];
    if (b0 && Math.hypot(b0.x, b0.z) < 12) {
      setSelectedFeature({ kind: 'BUILDING', data: b0 });
    } else {
      setSelectedFeature(makeCenterGroundFeature());
    }
    setMeasureData(null);
    setViewshedStats(null);
  }, [twinData, activeLocation.lat, activeLocation.lon, activeLocation.name, activeLocation.arabicName]);
  const [measureData, setMeasureData] = useState<MeasureReadout | null>(null);
  const [viewshedStats, setViewshedStats] = useState<{
    observerName: string;
    visiblePct: number;
  } | null>(null);

  const floodStats = useMemo(() => {
    const waterElevM = twinData.baseDatumM + floodMeters;
    const affected = twinData.buildings.filter((b) => b.baseElevM < waterElevM);
    const submergedAreaM2 = affected.reduce((acc, b) => acc + b.footprintAreaM2, 0);
    const affectedPop = affected.reduce((acc, b) => acc + b.populationEst, 0);
    const riskIndex = Math.min(
      100,
      Math.round((affected.length / Math.max(1, twinData.buildings.length)) * 180)
    );
    return {
      waterElevM,
      affectedCount: affected.length,
      submergedAreaM2,
      affectedPop,
      riskIndex,
      affectedIds: new Set(affected.map((b) => b.id)),
    };
  }, [floodMeters, twinData.baseDatumM, twinData.buildings]);

  const solarAngles = useMemo(() => {
    const norm = (sunHour - 5.5) / 13.0;
    const latFactor = Math.cos((activeLocation.lat * Math.PI) / 180);
    const elevDeg = Math.max(5, Math.sin(norm * Math.PI) * (62 + latFactor * 22));
    const azDeg = (activeLocation.lat >= 0 ? 80 + norm * 200 : 100 - norm * 200 + 360) % 360;
    return { elevDeg, azDeg, norm };
  }, [sunHour, activeLocation.lat]);

  const stateRef = useRef({
    layers,
    floodMeters,
    solarAngles,
    toolMode,
    selectedFeature,
    floodStats,
    theme,
  });
  stateRef.current = {
    layers,
    floodMeters,
    solarAngles,
    toolMode,
    selectedFeature,
    floodStats,
    theme,
  };

  const viewshedTriggerRef = useRef<
    ((x: number, y: number, z: number, label: string) => void) | null
  >(null);
  const clearToolsRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    const fog = new THREE.Fog('#dbeafe', 110, 245);
    scene.fog = fog;

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.2, 550);
    camera.position.set(-48, 40, 62);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI / 2 - 0.04;
    controls.minDistance = 8;
    controls.maxDistance = 155;
    controls.target.set(0, 1, 0);

    // Sunlit Sky Dome
    const skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uZenith: { value: new THREE.Color('#3b82f6') },
        uHorizon: { value: new THREE.Color('#e0f2fe') },
        uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.3) },
      },
    });
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(260, 32, 24), skyMat);
    scene.add(skyDome);

    // Lighting
    const hemiLight = new THREE.HemisphereLight('#e0f2fe', '#94a3b8', 0.78);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight('#fffbeb', 2.45);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.left = -82;
    sunLight.shadow.camera.right = 82;
    sunLight.shadow.camera.top = 82;
    sunLight.shadow.camera.bottom = -82;
    sunLight.shadow.camera.near = 5;
    sunLight.shadow.camera.far = 230;
    sunLight.shadow.bias = -0.0005;
    scene.add(sunLight);

    // 1. Sunlit DEM Terrain Mesh (real Esri satellite drape when available, or vertex-colored fallback)
    const segs = 128;
    const terrainGeo = new THREE.PlaneGeometry(TWIN_WORLD_SIZE, TWIN_WORLD_SIZE, segs, segs);
    terrainGeo.rotateX(-Math.PI / 2);
    const tPos = terrainGeo.attributes.position as THREE.BufferAttribute;
    const tCols = new Float32Array(tPos.count * 3);

    for (let i = 0; i < tPos.count; i++) {
      const wx = tPos.getX(i);
      const wz = tPos.getZ(i);
      const elevM = twinData.sampleDemMeters(wx, wz);
      tPos.setY(i, twinData.metersToUnits(elevM));

      if (twinData.terrainTexture) {
        tCols[i * 3] = 1;
        tCols[i * 3 + 1] = 1;
        tCols[i * 3 + 2] = 1;
      } else {
        const rx = nileCenterX(wz);
        const dRiv = Math.abs(wx - rx);
        let c = new THREE.Color('#cbd5e1');
        if (dRiv < 8.6) c.set('#334155');
        else if (dRiv < 13.0) c.set('#3f7d4c');
        else if (wx < -28) c.set('#c4a982');
        else c.set('#94a3b8');

        tCols[i * 3] = c.r;
        tCols[i * 3 + 1] = c.g;
        tCols[i * 3 + 2] = c.b;
      }
    }
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(tCols, 3));
    terrainGeo.computeVertexNormals();

    const terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: !twinData.terrainTexture,
      map: twinData.terrainTexture ?? undefined,
      roughness: 0.9,
      metalness: 0.04,
      transparent: true,
      opacity: 1.0,
    });
    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    terrainMesh.receiveShadow = true;
    scene.add(terrainMesh);

    // Exact Active Target Pin Beacon at world (0, centerElevUnits, 0) === (activeLocation.lat, activeLocation.lon)
    const centerElevUnits = twinData.metersToUnits(twinData.centerElevM);
    const targetPinGroup = new THREE.Group();
    const targetRing = new THREE.Mesh(
      new THREE.RingGeometry(1.4, 2.0, 32),
      new THREE.MeshBasicMaterial({
        color: '#10b981',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.95,
      })
    );
    targetRing.rotation.x = -Math.PI / 2;
    targetPinGroup.add(targetRing);
    const targetStem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.12, 11.5, 8),
      new THREE.MeshBasicMaterial({ color: '#10b981' })
    );
    targetStem.position.y = 5.75;
    targetPinGroup.add(targetStem);
    const targetDiamond = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.85, 0),
      new THREE.MeshBasicMaterial({ color: '#38bdf8' })
    );
    targetDiamond.position.y = 12.4;
    targetPinGroup.add(targetDiamond);
    targetPinGroup.position.set(0, centerElevUnits + 0.14, 0);
    scene.add(targetPinGroup);

    // 2. Terrain Elevation Contours
    const contourGroup = new THREE.Group();
    const contourGeo = new THREE.BufferGeometry();
    contourGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(twinData.contourVertices, 3)
    );
    const contourMat = new THREE.LineBasicMaterial({
      color: '#0284c7',
      transparent: true,
      opacity: 0.52,
    });
    contourGroup.add(new THREE.LineSegments(contourGeo, contourMat));
    scene.add(contourGroup);

    // 3. Nile Channel with Animated Specular Ripples & Flood Simulator Plane
    const hydroGroup = new THREE.Group();
    const rippleTex = createWaterRippleTexture();
    const nileMat = new THREE.MeshPhysicalMaterial({
      color: '#0284c7',
      emissive: '#0c4a6e',
      emissiveIntensity: 0.18,
      bumpMap: rippleTex,
      bumpScale: 0.06,
      roughness: 0.1,
      metalness: 0.18,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
      transparent: true,
      opacity: 0.88,
    });
    const nileWaterMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(TWIN_WORLD_SIZE, TWIN_WORLD_SIZE, 24, 24),
      nileMat
    );
    nileWaterMesh.rotation.x = -Math.PI / 2;
    hydroGroup.add(nileWaterMesh);
    scene.add(hydroGroup);

    // 4. Real OpenStreetMap Roads OR Procedural Bridges
    const roadGroup = new THREE.Group();
    const roadMat = new THREE.MeshStandardMaterial({
      color: '#334155',
      roughness: 0.78,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
    });
    if (twinData.hasRealOsmRoads) {
      twinData.roads.forEach((road) => {
        for (let i = 0; i < road.points.length - 1; i++) {
          const [x0, y0, z0] = road.points[i];
          const [x1, y1, z1] = road.points[i + 1];
          const len = Math.hypot(x1 - x0, z1 - z0);
          if (len < 0.05) continue;
          const seg = new THREE.Mesh(
            new THREE.BoxGeometry(road.widthUnits, 0.08, len + road.widthUnits * 0.35),
            roadMat
          );
          seg.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
          seg.rotation.y = Math.atan2(x1 - x0, z1 - z0);
          seg.receiveShadow = true;
          roadGroup.add(seg);
        }
      });
    } else if (!twinData.isLiveDem) {
      [-18, 22].forEach((bz) => {
        const bridgeDeck = new THREE.Mesh(new THREE.BoxGeometry(128, 0.35, 3.2), roadMat);
        bridgeDeck.position.set(0, 0.85, bz);
        bridgeDeck.castShadow = true;
        bridgeDeck.receiveShadow = true;
        roadGroup.add(bridgeDeck);

        const rx = nileCenterX(bz);
        [-8.2, 8.2].forEach((px) => {
          const pylon = new THREE.Mesh(
            new THREE.BoxGeometry(0.55, 4.2, 0.65),
            new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.6, roughness: 0.3 })
          );
          pylon.position.set(rx + px, 2.2, bz);
          pylon.castShadow = true;
          roadGroup.add(pylon);
        });

        const laneGlow = new THREE.Mesh(
          new THREE.BoxGeometry(126, 0.04, 0.14),
          new THREE.MeshBasicMaterial({ color: '#f59e0b', transparent: true, opacity: 0.8 })
        );
        laneGlow.position.set(0, 1.04, bz);
        roadGroup.add(laneGlow);
      });
    }
    scene.add(roadGroup);

    // 5. Subsurface Utilities
    const utilityGroup = new THREE.Group();
    const waterPipeMat = new THREE.MeshStandardMaterial({
      color: '#0284c7',
      emissive: '#0284c7',
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.92,
    });
    const powerPipeMat = new THREE.MeshStandardMaterial({
      color: '#d97706',
      emissive: '#d97706',
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.92,
    });
    [-32, -16, 40].forEach((ax) => {
      const wPipe = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.28, 128, 12),
        waterPipeMat
      );
      wPipe.rotation.x = Math.PI / 2;
      wPipe.position.set(ax - 0.6, -0.55, 0);
      utilityGroup.add(wPipe);

      const pPipe = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.22, 128, 12),
        powerPipeMat
      );
      pPipe.rotation.x = Math.PI / 2;
      pPipe.position.set(ax + 0.6, -0.75, 0);
      utilityGroup.add(pPipe);
    });
    [-18, 22].forEach((bz) => {
      const crossPipe = new THREE.Mesh(
        new THREE.CylinderGeometry(0.26, 0.26, 124, 12),
        waterPipeMat
      );
      crossPipe.rotation.z = Math.PI / 2;
      crossPipe.position.set(0, -0.65, bz);
      utilityGroup.add(crossPipe);
    });
    scene.add(utilityGroup);

    // 6. Zoning Parcels
    const parcelGroup = new THREE.Group();
    const clickableObjects: THREE.Object3D[] = [];
    twinData.parcels.forEach((p) => {
      const mat = new THREE.MeshBasicMaterial({
        color: p.colorHex,
        transparent: true,
        opacity: 0.35,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(p.w, p.d), mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(p.x, p.y, p.z);
      mesh.userData.feature = { kind: 'PARCEL', data: p } satisfies SelectedTwinFeature;
      parcelGroup.add(mesh);
      clickableObjects.push(mesh);
    });
    scene.add(parcelGroup);

    // 7. Real OSM Extruded Footprints OR Satellite-Guided LoD2 PBR Buildings
    const facadeTex = createFacadeTextures();
    const buildingGroup = new THREE.Group();
    const buildingMeshes = new Map<
      string,
      { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial; baseColor: THREE.Color }
    >();
    const disposableGeos: THREE.BufferGeometry[] = [];

    twinData.buildings.forEach((b) => {
      const baseColor = new THREE.Color(b.isOsmReal ? '#f8fafc' : '#f1f5f9');
      const mat = new THREE.MeshStandardMaterial({
        color: baseColor.clone(),
        map: b.isOsmReal ? undefined : facadeTex.map,
        roughnessMap: facadeTex.roughnessMap,
        roughness: b.isOsmReal ? 0.48 : 0.55,
        metalness: b.isOsmReal ? 0.18 : 0.25,
        transparent: true,
        opacity: 1.0,
      });

      let mesh: THREE.Mesh;
      if (b.footprintUnits && b.footprintUnits.length >= 3) {
        const shape = new THREE.Shape();
        b.footprintUnits.forEach(([ex, nz], idx) => {
          if (idx === 0) shape.moveTo(ex, nz);
          else shape.lineTo(ex, nz);
        });
        shape.closePath();
        const extGeo = new THREE.ExtrudeGeometry(shape, {
          depth: b.heightUnits,
          bevelEnabled: false,
        });
        extGeo.rotateX(-Math.PI / 2);
        extGeo.computeVertexNormals();
        disposableGeos.push(extGeo);
        mesh = new THREE.Mesh(extGeo, mat);
        mesh.position.set(b.x, b.baseElevUnits, b.z);
      } else {
        const boxGeo = new THREE.BoxGeometry(b.w, b.heightUnits, b.d);
        disposableGeos.push(boxGeo);
        mesh = new THREE.Mesh(boxGeo, mat);
        mesh.position.set(b.x, b.baseElevUnits + b.heightUnits / 2, b.z);
      }

      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.feature = { kind: 'BUILDING', data: b } satisfies SelectedTwinFeature;
      buildingGroup.add(mesh);
      clickableObjects.push(mesh);
      buildingMeshes.set(b.id, { mesh, mat, baseColor });

      if (b.hasCrown && !b.isOsmReal) {
        const crown = new THREE.Mesh(
          new THREE.BoxGeometry(b.w * 0.65, 0.75, b.d * 0.65),
          mat
        );
        crown.position.set(b.x, b.baseElevUnits + b.heightUnits + 0.375, b.z);
        crown.castShadow = true;
        buildingGroup.add(crown);
      }

      if (b.hasSolarRoof && !b.isOsmReal) {
        const solar = new THREE.Mesh(
          new THREE.BoxGeometry(b.w * 0.52, 0.08, b.d * 0.52),
          new THREE.MeshStandardMaterial({
            color: '#1e3a8a',
            metalness: 0.75,
            roughness: 0.18,
          })
        );
        solar.position.set(
          b.x,
          b.baseElevUnits + b.heightUnits + (b.hasCrown ? 0.78 : 0.05),
          b.z
        );
        buildingGroup.add(solar);
      }
    });
    scene.add(buildingGroup);

    // 8. Riverbank Trees only in procedural fallback mode (do not clutter real campus satellite drape)
    if (!twinData.isLiveDem) {
      const treeCount = 190;
      const trunkMesh = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.08, 0.11, 0.55, 6),
        new THREE.MeshStandardMaterial({ color: '#78350f', roughness: 0.9 }),
        treeCount
      );
      const canopyMesh = new THREE.InstancedMesh(
        new THREE.DodecahedronGeometry(0.45, 1),
        new THREE.MeshStandardMaterial({ color: '#15803d', roughness: 0.8 }),
        treeCount
      );
      trunkMesh.castShadow = true;
      canopyMesh.castShadow = true;
      const rand = seededRandom(2026);
      const dummy = new THREE.Object3D();
      for (let i = 0; i < treeCount; i++) {
        const z = (rand() - 0.5) * 124;
        const side = i % 2 === 0 ? -1 : 1;
        const rx = nileCenterX(z);
        const x = rx + side * (9.5 + rand() * 3.2);
        const y = twinData.metersToUnits(twinData.sampleDemMeters(x, z));
        const sc = 0.8 + rand() * 0.75;

        dummy.position.set(x, y + 0.25 * sc, z);
        dummy.scale.setScalar(sc);
        dummy.updateMatrix();
        trunkMesh.setMatrixAt(i, dummy.matrix);

        dummy.position.set(x, y + 0.72 * sc, z);
        dummy.scale.set(sc, sc * 1.15, sc);
        dummy.updateMatrix();
        canopyMesh.setMatrixAt(i, dummy.matrix);
      }
      scene.add(trunkMesh, canopyMesh);
    }

    // Selection Highlight Wireframe Box
    const highlightBox = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({
        color: '#0284c7',
        wireframe: true,
        transparent: true,
        opacity: 0.95,
      })
    );
    highlightBox.visible = false;
    scene.add(highlightBox);

    // 9. Live IoT Environmental Sensors
    const sensorGroup = new THREE.Group();
    const sensorMeshes: THREE.Mesh[] = [];
    twinData.sensors.forEach((s) => {
      const mat = new THREE.MeshStandardMaterial({
        color: s.status === 'ELEVATED' ? '#f59e0b' : '#0891b2',
        emissive: s.status === 'ELEVATED' ? '#f59e0b' : '#06b6d4',
        emissiveIntensity: 1.2,
      });
      const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), mat);
      orb.position.set(s.x, s.y + 0.4, s.z);
      orb.userData.feature = { kind: 'SENSOR', data: s } satisfies SelectedTwinFeature;
      sensorGroup.add(orb);
      clickableObjects.push(orb);
      sensorMeshes.push(orb);
    });
    scene.add(sensorGroup);

    // 10. 3D Survey Measure Tool
    const measureGroup = new THREE.Group();
    const measureLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineBasicMaterial({ color: '#0284c7' })
    );
    const measurePtA = new THREE.Mesh(
      new THREE.SphereGeometry(0.35, 16, 16),
      new THREE.MeshBasicMaterial({ color: '#0284c7' })
    );
    const measurePtB = new THREE.Mesh(
      new THREE.SphereGeometry(0.35, 16, 16),
      new THREE.MeshBasicMaterial({ color: '#f59e0b' })
    );
    measureGroup.add(measureLine, measurePtA, measurePtB);
    measureGroup.visible = false;
    scene.add(measureGroup);

    // 11. 3D Viewshed Dome
    let viewshedMesh: THREE.Mesh | null = null;
    const obsMarker = new THREE.Mesh(
      new THREE.SphereGeometry(0.55, 16, 16),
      new THREE.MeshBasicMaterial({ color: '#059669' })
    );
    obsMarker.visible = false;
    scene.add(obsMarker);

    const runViewshedAt = (ox: number, oy: number, oz: number, label: string) => {
      if (viewshedMesh) {
        scene.remove(viewshedMesh);
        viewshedMesh.geometry.dispose();
        (viewshedMesh.material as THREE.Material).dispose();
      }
      const res = buildViewshedGeometry(ox, oy + 0.25, oz, twinData, 36);
      viewshedMesh = new THREE.Mesh(
        res.geometry,
        new THREE.MeshBasicMaterial({
          vertexColors: true,
          transparent: true,
          opacity: 0.42,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      scene.add(viewshedMesh);
      obsMarker.position.set(ox, oy + 0.3, oz);
      obsMarker.visible = true;
      setViewshedStats({ observerName: label, visiblePct: res.visiblePct });
      orbitalAudio.playRadarPing();
    };
    viewshedTriggerRef.current = runViewshedAt;

    clearToolsRef.current = () => {
      measureGroup.visible = false;
      setMeasureData(null);
      if (viewshedMesh) {
        scene.remove(viewshedMesh);
        viewshedMesh.geometry.dispose();
        (viewshedMesh.material as THREE.Material).dispose();
        viewshedMesh = null;
      }
      obsMarker.visible = false;
      setViewshedStats(null);
    };

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;
    let pendingMeasureP1: THREE.Vector3 | null = null;

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return;

      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      const mode = stateRef.current.toolMode;

      if (mode === 'MEASURE') {
        const targets = [terrainMesh, ...Array.from(buildingMeshes.values()).map((v) => v.mesh)];
        const hits = raycaster.intersectObjects(targets, false);
        if (hits.length > 0) {
          const pt = hits[0].point.clone();
          orbitalAudio.playClick(1046.5);
          if (!pendingMeasureP1) {
            pendingMeasureP1 = pt;
            measureGroup.visible = true;
            measurePtA.position.copy(pt);
            measurePtB.visible = false;
            measureLine.visible = false;
            setMeasureData({
              p1: pt,
              p2: null,
              slopeDistM: 0,
              horizDistM: 0,
              deltaZM: 0,
              azimuthDeg: 0,
            });
          } else {
            const p1 = pendingMeasureP1;
            const p2 = pt;
            pendingMeasureP1 = null;
            measurePtB.visible = true;
            measurePtB.position.copy(p2);
            measureLine.visible = true;
            measureLine.geometry.setFromPoints([p1, p2]);

            const dx = (p2.x - p1.x) * twinData.metersPerUnit;
            const dz = (p2.z - p1.z) * twinData.metersPerUnit;
            const dy = (p2.y - p1.y) * twinData.metersPerUnit;
            const horizDistM = Math.hypot(dx, dz);
            const slopeDistM = Math.hypot(horizDistM, dy);
            const azRad = Math.atan2(dx, -dz);
            const azimuthDeg = ((azRad * 180) / Math.PI + 360) % 360;

            setMeasureData({ p1, p2, slopeDistM, horizDistM, deltaZM: dy, azimuthDeg });
            orbitalAudio.playLockTone(523.25, 783.99);
          }
        }
        return;
      }

      if (mode === 'VIEWSHED') {
        const targets = [...Array.from(buildingMeshes.values()).map((v) => v.mesh), terrainMesh];
        const hits = raycaster.intersectObjects(targets, false);
        if (hits.length > 0) {
          const hit = hits[0];
          const feat = hit.object.userData.feature as SelectedTwinFeature | undefined;
          const label = feat?.kind === 'BUILDING' ? feat.data.id : 'TERRAIN OBSERVER';
          runViewshedAt(hit.point.x, hit.point.y, hit.point.z, label);
        }
        return;
      }

      const hits = raycaster.intersectObjects(clickableObjects, false);
      if (hits.length > 0) {
        const feat = hits[0].object.userData.feature as SelectedTwinFeature | undefined;
        if (feat) {
          orbitalAudio.playClick(880);
          setSelectedFeature(feat);
          return;
        }
      }

      // Ground / Satellite Surface Inspection anywhere on the DEM terrain
      const terrainHits = raycaster.intersectObject(terrainMesh, false);
      if (terrainHits.length > 0) {
        const pt = terrainHits[0].point;
        const { latDeg, lonDeg } = localMetersToLatLon(
          twinData.originLat,
          twinData.originLon,
          pt.x * twinData.metersPerUnit,
          -pt.z * twinData.metersPerUnit
        );
        const utm = latLonToUtm(latDeg, lonDeg);
        const elevM = twinData.sampleDemMeters(pt.x, pt.z);
        orbitalAudio.playClick(783.99);
        setSelectedFeature({
          kind: 'GROUND',
          data: {
            id: 'TERRAIN-PICK',
            name: 'Inspected Ground Surface Point',
            elevM: Number(elevM.toFixed(1)),
            latDeg,
            lonDeg,
            utmFormatted: utm.formatted,
          },
        });
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    let animId = 0;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      const t = performance.now() / 1000;
      const {
        layers: L,
        floodMeters: fMeters,
        solarAngles: sAng,
        selectedFeature: selF,
        floodStats: fStats,
        theme: curTheme,
      } = stateRef.current;

      const dayMode = curTheme === 'day';

      // Solar position & atmospheric sky dome update
      const azRad = (sAng.azDeg * Math.PI) / 180;
      const elRad = (sAng.elevDeg * Math.PI) / 180;
      const sunDir = new THREE.Vector3(
        Math.sin(azRad) * Math.cos(elRad),
        Math.sin(elRad),
        -Math.cos(azRad) * Math.cos(elRad)
      );
      sunLight.position.copy(sunDir).multiplyScalar(115);

      const lowSun = 1 - Math.min(1, sAng.elevDeg / 26);
      sunLight.color.setRGB(1.0, 0.97 - lowSun * 0.25, 0.92 - lowSun * 0.48);
      sunLight.intensity = dayMode ? 1.45 + Math.sin(elRad) * 1.65 : 0.9 + Math.sin(elRad) * 1.2;

      skyMat.uniforms.uSunDir.value.copy(sunDir);
      if (dayMode) {
        skyMat.uniforms.uZenith.value.set(lowSun > 0.5 ? '#1d4ed8' : '#2563eb');
        skyMat.uniforms.uHorizon.value.set(lowSun > 0.5 ? '#fed7aa' : '#dbeafe');
        fog.color.set(lowSun > 0.5 ? '#fde68a' : '#dbeafe');
        hemiLight.intensity = 0.82;
      } else {
        skyMat.uniforms.uZenith.value.set('#030712');
        skyMat.uniforms.uHorizon.value.set('#0f172a');
        fog.color.set('#070d1a');
        hemiLight.intensity = 0.35;
      }

      // Animate specular water ripples
      rippleTex.offset.set(t * 0.015, -t * 0.025);

      // Layer visibility & opacity synchronization
      buildingGroup.visible = L.buildings.visible;
      contourGroup.visible = L.contours.visible;
      contourMat.opacity = L.contours.opacity;
      hydroGroup.visible = L.hydrology.visible;
      nileMat.opacity = Math.min(0.94, L.hydrology.opacity);
      roadGroup.visible = L.roads.visible;
      roadMat.opacity = L.roads.opacity;
      utilityGroup.visible = L.utilities.visible;
      waterPipeMat.opacity = L.utilities.opacity;
      powerPipeMat.opacity = L.utilities.opacity;
      terrainMat.opacity = L.utilities.visible ? 0.42 : 1.0;

      parcelGroup.visible = L.parcels.visible;
      parcelGroup.children.forEach((c) => {
        ((c as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = L.parcels.opacity * 0.68;
      });
      sensorGroup.visible = L.sensors.visible;

      nileWaterMesh.position.y =
        fMeters > 0.05 || !twinData.isLiveDem
          ? twinData.metersToUnits(twinData.baseDatumM + fMeters)
          : twinData.metersToUnits(twinData.baseDatumM - 1.2);
      targetDiamond.rotation.y = t * 2.0;
      targetRing.scale.setScalar(1 + Math.sin(t * 2.8) * 0.14);

      buildingMeshes.forEach((entry, bId) => {
        const isInundated = fMeters > 0.05 && fStats.affectedIds.has(bId);
        const isSelected = selF?.kind === 'BUILDING' && selF.data.id === bId;
        entry.mat.opacity = L.buildings.opacity;

        if (isInundated) {
          entry.mat.color.set('#ef4444');
          entry.mat.emissive.set('#b91c1c');
          entry.mat.emissiveIntensity = 0.55;
        } else if (isSelected) {
          entry.mat.color.set('#38bdf8');
          entry.mat.emissive.set('#0284c7');
          entry.mat.emissiveIntensity = 0.5;
        } else {
          entry.mat.color.copy(entry.baseColor);
          entry.mat.emissive.set('#000000');
          entry.mat.emissiveIntensity = 0;
        }
      });

      if (selF?.kind === 'BUILDING') {
        const b = selF.data;
        highlightBox.visible = L.buildings.visible;
        highlightBox.position.set(b.x, b.baseElevUnits + b.heightUnits / 2, b.z);
        highlightBox.scale.set(b.w + 0.25, b.heightUnits + 0.25, b.d + 0.25);
      } else {
        highlightBox.visible = false;
      }

      sensorMeshes.forEach((m, idx) => {
        m.rotation.y = t * 1.4 + idx;
        m.scale.setScalar(1 + Math.sin(t * 3.0 + idx) * 0.16);
      });

      controls.update();
      renderer.render(scene, camera);
    };

    animId = requestAnimationFrame(animate);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      if (viewshedMesh) {
        viewshedMesh.geometry.dispose();
        (viewshedMesh.material as THREE.Material).dispose();
      }
      facadeTex.map.dispose();
      facadeTex.roughnessMap.dispose();
      rippleTex.dispose();
      disposableGeos.forEach((g) => g.dispose());
      twinData.terrainTexture?.dispose();
      skyMat.dispose();
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [twinData]);

  const toggleLayer = (key: LayerKey) => {
    orbitalAudio.playClick(987.77);
    setLayers((prev) => ({
      ...prev,
      [key]: { ...prev[key], visible: !prev[key].visible },
    }));
  };

  const updateLayerOpacity = (key: LayerKey, opacity: number) => {
    setLayers((prev) => ({
      ...prev,
      [key]: { ...prev[key], opacity },
    }));
  };

  const centerUtm = useMemo(
    () => latLonToUtm(activeLocation.lat, activeLocation.lon),
    [activeLocation.lat, activeLocation.lon]
  );

  return (
    <div className="relative min-h-0 flex-1 w-full overflow-hidden bg-[#dbeafe]">
      <div ref={containerRef} className="absolute inset-0 w-full h-full cursor-crosshair" />

      {!hudHidden && (
        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between p-3 lg:p-4">
          {/* TOP SIMULATION & TOOL BAR */}
          <div className="pointer-events-auto studio-panel flex flex-wrap items-center justify-between gap-2.5 rounded-lg px-3.5 py-2">
            <div className="font-mono-tabular flex flex-wrap items-center gap-3 text-[11px]">
              <span className="flex items-center gap-1.5 font-bold text-emerald-700 dark:text-emerald-300">
                <MapPin className="h-3.5 w-3.5" />
                {patchLoading
                  ? 'SYNCING AWS DEM...'
                  : twinData.isLiveDem
                    ? `LIVE 3D TWIN (${activeLocation.name})`
                    : `3D DIGITAL TWIN (${activeLocation.name})`}
              </span>
              <span className="opacity-35">|</span>
              <span className="font-semibold">
                {formatLatLon(activeLocation.lat, activeLocation.lon)} • UTM {centerUtm.formatted} •{' '}
                {domainExtentKm}×{domainExtentKm} km
                {twinData.hasRealOsmBuildings
                  ? ` • ${twinData.buildings.length} Real OSM Buildings`
                  : ''}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'INSPECT', label: 'INSPECT GIS', icon: <Building2 className="h-3.5 w-3.5" /> },
                  { id: 'MEASURE', label: 'MEASURE 3D', icon: <Ruler className="h-3.5 w-3.5" /> },
                  { id: 'VIEWSHED', label: 'VIEWSHED DOME', icon: <Compass className="h-3.5 w-3.5" /> },
                ] as const
              ).map((tool) => {
                const active = toolMode === tool.id;
                return (
                  <button
                    key={tool.id}
                    onClick={() => {
                      orbitalAudio.playClick(1046.5);
                      setToolMode(tool.id);
                    }}
                    className={`font-mono-tabular flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition ${
                      active
                        ? isDay
                          ? 'border-blue-600 bg-blue-600 text-white shadow-sm'
                          : 'border-cyan-400/70 bg-cyan-500/20 text-cyan-200'
                        : isDay
                          ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                          : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tool.icon}
                    {tool.label}
                  </button>
                );
              })}

              {(measureData || viewshedStats) && (
                <button
                  onClick={() => clearToolsRef.current?.()}
                  className="font-mono-tabular rounded-md border border-rose-500/40 bg-rose-500/15 px-2 py-1 text-[10px] font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-500/25"
                >
                  CLEAR OVERLAYS
                </button>
              )}
            </div>
          </div>

          {/* LEFT & RIGHT RAILS (min-h-0 flex-1 prevents clipping!) */}
          <div className="my-2.5 flex min-h-0 flex-1 items-start justify-between gap-4 overflow-hidden">
            {/* LEFT PANEL: 3D GIS LAYER MANAGER & SIMULATORS */}
            <aside className="pointer-events-auto flex max-h-full w-78 flex-col gap-2.5 overflow-y-auto pr-0.5">
              <div className="studio-panel rounded-lg p-3">
                <div className="flex items-center justify-between border-b border-slate-300/40 pb-2 dark:border-slate-800/80">
                  <span className="font-mono-tabular flex items-center gap-1.5 text-[11px] font-bold tracking-[0.12em]">
                    <Layers className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
                    3D GIS LAYER MANAGER
                  </span>
                  <span className="font-mono-tabular text-[10px] opacity-60">LoD2 PBR</span>
                </div>

                <div className="mt-2.5 flex flex-col gap-1.5">
                  {(Object.keys(layers) as LayerKey[]).map((key) => {
                    const layer = layers[key];
                    return (
                      <div
                        key={key}
                        className="studio-subcard rounded-md px-2.5 py-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <button
                            onClick={() => toggleLayer(key)}
                            className="flex flex-1 items-center gap-2 text-left text-[11px] font-semibold"
                          >
                            {layer.visible ? (
                              <Eye className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-sky-400" />
                            ) : (
                              <EyeOff className="h-3.5 w-3.5 shrink-0 opacity-40" />
                            )}
                            <span className={layer.visible ? '' : 'opacity-45'}>
                              {layer.label}
                            </span>
                          </button>
                          <span className="font-mono-tabular text-[10px] opacity-70">
                            {Math.round(layer.opacity * 100)}%
                          </span>
                        </div>
                        {layer.visible && (
                          <input
                            type="range"
                            min={0.1}
                            max={1}
                            step={0.05}
                            value={layer.opacity}
                            onChange={(e) => updateLayerOpacity(key, Number(e.target.value))}
                            className="mt-1 h-1 w-full cursor-pointer accent-blue-600"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Hydrological Flood & Solar Shadow Simulators */}
              <div className="studio-panel rounded-lg p-3">
                <div className="font-mono-tabular border-b border-slate-300/40 pb-2 text-[11px] font-bold tracking-[0.12em] dark:border-slate-800/80">
                  REAL-TIME TWIN SIMULATORS
                </div>

                <div className="mt-2.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="flex items-center gap-1.5 font-semibold text-blue-700 dark:text-sky-300">
                      <Waves className="h-3.5 w-3.5" />
                      Flood Surge Level
                    </span>
                    <span className="font-mono-tabular font-bold text-rose-600 dark:text-amber-300">
                      +{floodMeters.toFixed(1)} m ({floodStats.waterElevM.toFixed(1)}m ASL)
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={12}
                    step={0.2}
                    value={floodMeters}
                    onChange={(e) => setFloodMeters(Number(e.target.value))}
                    className="mt-1.5 h-1.5 w-full cursor-pointer accent-rose-600"
                  />

                  <div className="font-mono-tabular mt-2 grid grid-cols-3 gap-1.5 text-center text-[10px]">
                    <div className="studio-subcard rounded p-1.5">
                      <div className="text-[9px] opacity-65">AFFECTED</div>
                      <div
                        className={`mt-0.5 font-bold ${
                          floodStats.affectedCount > 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-700 dark:text-emerald-300'
                        }`}
                      >
                        {floodStats.affectedCount} BLD
                      </div>
                    </div>
                    <div className="studio-subcard rounded p-1.5">
                      <div className="text-[9px] opacity-65">AREA</div>
                      <div className="mt-0.5 font-bold">
                        {(floodStats.submergedAreaM2 / 1000).toFixed(1)}k m²
                      </div>
                    </div>
                    <div className="studio-subcard rounded p-1.5">
                      <div className="text-[9px] opacity-65">RISK IDX</div>
                      <div
                        className={`mt-0.5 font-bold ${
                          floodStats.riskIndex > 30
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-blue-700 dark:text-sky-300'
                        }`}
                      >
                        {floodStats.riskIndex}/100
                      </div>
                    </div>
                  </div>
                </div>

                <div className="mt-3 border-t border-slate-300/40 pt-2.5 dark:border-slate-800/80">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-300">
                      <Sun className="h-3.5 w-3.5" />
                      Solar Sun-Path
                    </span>
                    <span className="font-mono-tabular font-bold">
                      {formatTimeOfDay(sunHour)} • EL {solarAngles.elevDeg.toFixed(0)}°
                    </span>
                  </div>
                  <input
                    type="range"
                    min={5.5}
                    max={18.5}
                    step={0.1}
                    value={sunHour}
                    onChange={(e) => setSunHour(Number(e.target.value))}
                    className="mt-1.5 h-1.5 w-full cursor-pointer accent-amber-500"
                  />
                </div>
              </div>
            </aside>

            {/* RIGHT PANEL: 3D GIS ATTRIBUTE INSPECTOR + SURVEY / VIEWSHED READOUTS */}
            <aside className="pointer-events-auto flex max-h-full w-82 flex-col gap-2.5 overflow-y-auto pl-0.5">
              <div className="studio-panel rounded-lg p-3.5">
                <div className="flex items-center justify-between border-b border-slate-300/40 pb-2 dark:border-slate-800/80">
                  <span className="font-mono-tabular text-[11px] font-bold tracking-[0.12em] text-blue-700 dark:text-cyan-300">
                    3D GIS ATTRIBUTE INSPECTOR
                  </span>
                  <span className="font-mono-tabular rounded bg-blue-500/15 px-1.5 py-0.5 text-[9px] font-bold text-blue-700 dark:text-cyan-300">
                    {selectedFeature.kind}
                  </span>
                </div>

                {selectedFeature.kind === 'BUILDING' && (
                  <div className="mt-2.5 space-y-2 text-xs">
                    <div>
                      <div className="font-mono-tabular text-[10px] opacity-65">
                        {selectedFeature.data.id}
                      </div>
                      <div className="text-sm font-bold">{selectedFeature.data.name}</div>
                      <div className="text-[11px] font-semibold text-blue-700 dark:text-sky-300">
                        {selectedFeature.data.landUse}
                      </div>
                    </div>

                    <div className="font-mono-tabular grid grid-cols-2 gap-2 text-[11px]">
                      <div className="studio-subcard rounded-md p-2">
                        <div className="text-[9px] opacity-65">HEIGHT</div>
                        <div className="font-bold">{selectedFeature.data.heightM} m</div>
                      </div>
                      <div className="studio-subcard rounded-md p-2">
                        <div className="text-[9px] opacity-65">ROOF ELEV</div>
                        <div className="font-bold">{selectedFeature.data.roofElevM} m ASL</div>
                      </div>
                      <div className="studio-subcard rounded-md p-2">
                        <div className="text-[9px] opacity-65">FOOTPRINT</div>
                        <div className="font-bold">
                          {selectedFeature.data.footprintAreaM2.toLocaleString()} m²
                        </div>
                      </div>
                      <div className="studio-subcard rounded-md p-2">
                        <div className="text-[9px] opacity-65">InSAR SUBSIDENCE</div>
                        <div className="font-bold text-rose-600 dark:text-rose-300">
                          {selectedFeature.data.insarSubsidenceMmYr} mm/yr
                        </div>
                      </div>
                    </div>

                    <div className="studio-subcard font-mono-tabular rounded-md p-2 text-[11px]">
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-300">
                          <Zap className="h-3 w-3" />
                          SOLAR POTENTIAL
                        </span>
                        <span className="font-bold text-amber-700 dark:text-amber-200">
                          {selectedFeature.data.solarPotentialMWhYr} MWh/yr
                        </span>
                      </div>
                    </div>

                    <div className="studio-subcard font-mono-tabular space-y-1 rounded-md p-2 text-[10px]">
                      <div className="opacity-65">GEODETIC COORDINATES</div>
                      <div className="font-medium">
                        WGS84:{' '}
                        {formatLatLon(
                          selectedFeature.data.latDeg,
                          selectedFeature.data.lonDeg
                        )}
                      </div>
                      <div className="font-semibold text-blue-700 dark:text-sky-300">
                        UTM: {selectedFeature.data.utmFormatted}
                      </div>
                    </div>

                    <button
                      onClick={() =>
                        viewshedTriggerRef.current?.(
                          selectedFeature.data.x,
                          selectedFeature.data.baseElevUnits +
                            selectedFeature.data.heightUnits,
                          selectedFeature.data.z,
                          selectedFeature.data.id
                        )
                      }
                      className={`font-mono-tabular flex w-full items-center justify-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px] font-bold transition ${
                        isDay
                          ? 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700'
                          : 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                      }`}
                    >
                      <Compass className="h-3.5 w-3.5" />
                      RUN ROOFTOP VIEWSHED DOME
                    </button>
                  </div>
                )}

                {selectedFeature.kind === 'SENSOR' && (
                  <div className="mt-2.5 space-y-2 text-xs">
                    <div className="font-mono-tabular text-[10px] opacity-65">
                      {selectedFeature.data.id}
                    </div>
                    <div className="text-sm font-bold">{selectedFeature.data.name}</div>
                    <div className="studio-subcard font-mono-tabular flex items-center justify-between rounded-md p-2.5">
                      <span className="flex items-center gap-1.5">
                        <Droplets className="h-3.5 w-3.5 text-blue-600 dark:text-cyan-400" />
                        LIVE READING
                      </span>
                      <span className="font-bold text-blue-700 dark:text-cyan-300">
                        {selectedFeature.data.reading}
                      </span>
                    </div>
                    <div className="studio-subcard font-mono-tabular space-y-1 rounded-md p-2 text-[10px]">
                      <div>
                        WGS84:{' '}
                        {formatLatLon(
                          selectedFeature.data.latDeg,
                          selectedFeature.data.lonDeg
                        )}
                      </div>
                      <div className="font-semibold text-blue-700 dark:text-sky-300">
                        UTM: {selectedFeature.data.utmFormatted}
                      </div>
                    </div>
                  </div>
                )}

                {selectedFeature.kind === 'PARCEL' && (
                  <div className="mt-2.5 space-y-2 text-xs">
                    <div className="font-mono-tabular text-[10px] opacity-65">
                      {selectedFeature.data.id}
                    </div>
                    <div className="text-sm font-bold">{selectedFeature.data.name}</div>
                    <div className="studio-subcard font-mono-tabular rounded-md p-2 text-[11px]">
                      <div>ZONING: {selectedFeature.data.landUse}</div>
                      <div className="mt-1 font-bold text-emerald-700 dark:text-emerald-300">
                        AREA: {selectedFeature.data.areaM2.toLocaleString()} m²
                      </div>
                    </div>
                    <div className="studio-subcard font-mono-tabular space-y-1 rounded-md p-2 text-[10px]">
                      <div>
                        WGS84:{' '}
                        {formatLatLon(
                          selectedFeature.data.latDeg,
                          selectedFeature.data.lonDeg
                        )}
                      </div>
                      <div className="font-semibold text-blue-700 dark:text-sky-300">
                        UTM: {selectedFeature.data.utmFormatted}
                      </div>
                    </div>
                  </div>
                )}

                {selectedFeature.kind === 'GROUND' && (
                  <div className="mt-2.5 space-y-2 text-xs">
                    <div className="font-mono-tabular text-[10px] opacity-65">
                      {selectedFeature.data.id}
                    </div>
                    <div className="text-sm font-bold">{selectedFeature.data.name}</div>
                    <div className="studio-subcard font-mono-tabular flex items-center justify-between rounded-md p-2.5 text-[11px]">
                      <span>DEM ELEVATION</span>
                      <span className="font-bold text-emerald-700 dark:text-emerald-300">
                        {selectedFeature.data.elevM} m ASL
                      </span>
                    </div>
                    <div className="studio-subcard font-mono-tabular space-y-1 rounded-md p-2 text-[10px]">
                      <div>
                        WGS84:{' '}
                        {formatLatLon(
                          selectedFeature.data.latDeg,
                          selectedFeature.data.lonDeg
                        )}
                      </div>
                      <div className="font-semibold text-blue-700 dark:text-sky-300">
                        UTM: {selectedFeature.data.utmFormatted}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {measureData && (
                <div className="studio-panel rounded-lg border-blue-500/40 p-3">
                  <div className="font-mono-tabular flex items-center justify-between text-[11px] font-bold text-blue-700 dark:text-cyan-300">
                    <span className="flex items-center gap-1.5">
                      <Ruler className="h-3.5 w-3.5" />
                      3D SURVEY LASER
                    </span>
                    <span>{measureData.p2 ? 'LOCKED' : 'CLICK POINT B'}</span>
                  </div>
                  {measureData.p2 && (
                    <div className="font-mono-tabular mt-2 grid grid-cols-2 gap-1.5 text-[11px]">
                      <div className="studio-subcard rounded p-1.5">
                        <div className="text-[9px] opacity-65">3D SLOPE DIST</div>
                        <div className="font-bold text-blue-700 dark:text-cyan-200">
                          {measureData.slopeDistM.toFixed(2)} m
                        </div>
                      </div>
                      <div className="studio-subcard rounded p-1.5">
                        <div className="text-[9px] opacity-65">2D HORIZ DIST</div>
                        <div className="font-bold">{measureData.horizDistM.toFixed(2)} m</div>
                      </div>
                      <div className="studio-subcard rounded p-1.5">
                        <div className="text-[9px] opacity-65">ΔZ ELEVATION</div>
                        <div className="font-bold text-amber-700 dark:text-amber-300">
                          {measureData.deltaZM >= 0 ? '+' : ''}
                          {measureData.deltaZM.toFixed(2)} m
                        </div>
                      </div>
                      <div className="studio-subcard rounded p-1.5">
                        <div className="text-[9px] opacity-65">AZIMUTH</div>
                        <div className="font-bold">{measureData.azimuthDeg.toFixed(1)}°</div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {viewshedStats && (
                <div className="studio-panel rounded-lg border-emerald-500/40 p-3">
                  <div className="font-mono-tabular flex items-center justify-between text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                    <span>VIEWSHED ANALYSIS</span>
                    <span>360° • 360m</span>
                  </div>
                  <div className="font-mono-tabular mt-1.5 flex items-center justify-between text-xs">
                    <span>{viewshedStats.observerName}</span>
                    <span className="font-bold text-emerald-700 dark:text-emerald-300">
                      {viewshedStats.visiblePct.toFixed(1)}% VISIBLE
                    </span>
                  </div>
                </div>
              )}
            </aside>
          </div>
        </div>
      )}
    </div>
  );
};
