import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  Activity,
  Loader2,
  Plane,
  Scissors,
  Sliders,
  Sparkles,
} from 'lucide-react';
import { orbitalAudio } from '../lib/audio';
import type { RealTerrainPatch } from '../lib/demSampler';
import { formatLatLon, latLonToUtm } from '../lib/geodesy';
import {
  ASPRS_CLASSES,
  type AsprsClassId,
  generateLidarPointCloud,
  LIDAR_TOTAL_POINTS,
  LIDAR_WORLD_SPAN,
} from '../lib/lidarGenerator';
import type { OsmFeatureCollection } from '../lib/osmOverpass';
import type { ActiveLocation, ThemeMode } from '../types/workspace';

export interface LidarLabWorkspaceProps {
  activeLocation: ActiveLocation;
  domainExtentKm: number;
  realPatch: RealTerrainPatch | null;
  osmData: OsmFeatureCollection | null;
  patchLoading: boolean;
  hudHidden: boolean;
  theme: ThemeMode;
}

type ColorMode = 'ELEVATION' | 'ASPRS' | 'INTENSITY' | 'RGB';

interface ProfileSample {
  distM: number;
  elevM: number;
  cls: AsprsClassId;
  elevNorm: number;
}

const LIDAR_VERT = /* glsl */ `
  attribute vec3 color;
  attribute float aElevNorm;
  attribute float aClass;
  attribute float aIntensity;

  uniform float uPointSize;
  uniform int uColorMode;
  uniform float uShowCls2;
  uniform float uShowCls5;
  uniform float uShowCls6;
  uniform float uShowCls9;

  uniform int uSliceEnabled;
  uniform int uIsolateSlice;
  uniform float uSlicePos;
  uniform float uSliceAngle;
  uniform float uSliceHalfW;

  uniform int uUavEnabled;
  uniform vec2 uUavScanPos;

  varying vec3 vColor;
  varying float vVisible;
  varying float vDepthShade;

  vec3 hypsometricRamp(float t) {
    vec3 c0 = vec3(0.08, 0.28, 0.72);
    vec3 c1 = vec3(0.05, 0.68, 0.65);
    vec3 c2 = vec3(0.32, 0.78, 0.24);
    vec3 c3 = vec3(0.95, 0.68, 0.12);
    vec3 c4 = vec3(0.90, 0.22, 0.24);
    if (t < 0.25) return mix(c0, c1, t / 0.25);
    if (t < 0.50) return mix(c1, c2, (t - 0.25) / 0.25);
    if (t < 0.75) return mix(c2, c3, (t - 0.50) / 0.25);
    return mix(c3, c4, (t - 0.75) / 0.25);
  }

  vec3 asprsColor(float cls) {
    if (cls < 3.0) return vec3(0.64, 0.44, 0.16);
    if (cls < 5.5) return vec3(0.10, 0.72, 0.34);
    if (cls < 7.0) return vec3(0.14, 0.56, 0.92);
    if (cls < 10.0) return vec3(0.12, 0.36, 0.88);
    return vec3(0.92, 0.62, 0.08);
  }

  void main() {
    float vis = 1.0;
    if (aClass < 3.0 && uShowCls2 < 0.5) vis = 0.0;
    else if (aClass >= 3.0 && aClass < 5.5 && uShowCls5 < 0.5) vis = 0.0;
    else if (aClass >= 5.5 && aClass < 7.0 && uShowCls6 < 0.5) vis = 0.0;
    else if (aClass >= 7.0 && uShowCls9 < 0.5) vis = 0.0;

    float inSlice = 0.0;
    if (uSliceEnabled == 1) {
      float cs = cos(uSliceAngle);
      float sn = sin(uSliceAngle);
      vec2 perpDir = vec2(-sn, cs);
      float distFromLine = abs(dot(position.xz, perpDir) - uSlicePos);
      if (distFromLine <= uSliceHalfW) {
        inSlice = 1.0;
      } else if (uIsolateSlice == 1) {
        vis = 0.0;
      }
    }

    vec3 col = hypsometricRamp(aElevNorm);
    if (uColorMode == 1) {
      col = asprsColor(aClass) * (0.74 + 0.34 * aIntensity);
    } else if (uColorMode == 2) {
      col = mix(vec3(0.18, 0.22, 0.28), vec3(0.96, 0.72, 0.22), aIntensity);
    } else if (uColorMode == 3) {
      col = clamp(color * 1.15, 0.04, 1.0);
    }

    if (uSliceEnabled == 1 && inSlice > 0.5 && uIsolateSlice == 0) {
      col = mix(col, vec3(0.15, 0.88, 0.98), 0.55);
    }

    if (uUavEnabled == 1) {
      float dScan = abs(position.z - uUavScanPos.y);
      float scanGlow = exp(-pow(dScan / 3.2, 2.0));
      col = mix(col, vec3(0.18, 0.92, 0.48), scanGlow * 0.65);
    }

    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    float depth = -mvPos.z;
    // Pseudo Eye-Dome depth contrast: subtly dims deeper points for volumetric perception
    vDepthShade = clamp(1.08 - (depth / 220.0) * 0.38, 0.62, 1.05) * (0.85 + 0.22 * aElevNorm);
    vColor = col;
    vVisible = vis;

    float boost = (inSlice > 0.5 && uSliceEnabled == 1) ? 1.35 : 1.0;
    gl_PointSize = (uPointSize * boost) * (165.0 / max(8.0, depth)) * vis;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const LIDAR_FRAG = /* glsl */ `
  varying vec3 vColor;
  varying float vVisible;
  varying float vDepthShade;

  void main() {
    if (vVisible < 0.5) discard;
    vec2 c = gl_PointCoord - vec2(0.5);
    float r2 = dot(c, c);
    if (r2 > 0.25) discard;

    // Soft Gaussian splat + subtle spherical Eye-Dome rim shading
    float rim = 1.0 - r2 * 2.2;
    float alpha = exp(-r2 * 6.0);
    vec3 shaded = vColor * vDepthShade * (0.84 + 0.22 * rim);
    gl_FragColor = vec4(shaded, alpha);
  }
`;

export const LidarLabWorkspace: React.FC<LidarLabWorkspaceProps> = ({
  activeLocation,
  domainExtentKm,
  realPatch,
  osmData,
  patchLoading,
  hudHidden,
  theme,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const cloudData = useMemo(
    () => generateLidarPointCloud(domainExtentKm, realPatch, osmData),
    [activeLocation.lat, activeLocation.lon, activeLocation.revisionId, domainExtentKm, realPatch, osmData]
  );
  const cloudDataRef = useRef(cloudData);
  cloudDataRef.current = cloudData;
  const pointsGeoRef = useRef<THREE.BufferGeometry | null>(null);
  const pointsMeshRef = useRef<THREE.Points | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const targetBeaconRef = useRef<THREE.Group | null>(null);
  const isDay = theme === 'day';

  const [colorMode, setColorMode] = useState<ColorMode>('RGB');
  const [pointBudget, setPointBudget] = useState<number>(220000);
  const [pointSize, setPointSize] = useState<number>(2.8);
  const [uavActive, setUavActive] = useState<boolean>(true);
  const [classVisibility, setClassVisibility] = useState<Record<AsprsClassId, boolean>>({
    2: true,
    5: true,
    6: true,
    9: true,
  });

  const [sliceEnabled, setSliceEnabled] = useState<boolean>(true);
  const [isolateSlice, setIsolateSlice] = useState<boolean>(false);
  const [slicePosM, setSlicePosM] = useState<number>(0);
  const [sliceAngleDeg, setSliceAngleDeg] = useState<number>(0);
  const [sliceWidthM, setSliceWidthM] = useState<number>(10);

  const stateRef = useRef({
    colorMode,
    pointBudget,
    pointSize,
    uavActive,
    classVisibility,
    sliceEnabled,
    isolateSlice,
    slicePosM,
    sliceAngleDeg,
    sliceWidthM,
    theme,
  });
  stateRef.current = {
    colorMode,
    pointBudget,
    pointSize,
    uavActive,
    classVisibility,
    sliceEnabled,
    isolateSlice,
    slicePosM,
    sliceAngleDeg,
    sliceWidthM,
    theme,
  };

  const worldToMeters = (domainExtentKm * 1000) / LIDAR_WORLD_SPAN;

  const profilePoints = useMemo<ProfileSample[]>(() => {
    if (!sliceEnabled) return [];
    const angleRad = (sliceAngleDeg * Math.PI) / 180;
    const cs = Math.cos(angleRad);
    const sn = Math.sin(angleRad);
    const halfWorldSpan = LIDAR_WORLD_SPAN / 2;
    const slicePosW = (slicePosM / 100) * halfWorldSpan * 0.85;
    const halfW = Math.max(1.0, (sliceWidthM / 28) * 6.5);

    const samples: ProfileSample[] = [];
    const stride = 6;
    const { pointCount, positions, elevationsM, classes, minElevM, maxElevM } = cloudData;
    if (pointCount === 0) return samples;
    const span = Math.max(1, maxElevM - minElevM);

    for (let i = 0; i < pointCount; i += stride) {
      const cls = classes[i] as AsprsClassId;
      if (!classVisibility[cls]) continue;

      const x = positions[i * 3];
      const z = positions[i * 3 + 2];
      const perpDist = Math.abs(-sn * x + cs * z - slicePosW);
      if (perpDist <= halfW) {
        const alongM = (cs * x + sn * z) * worldToMeters;
        samples.push({
          distM: alongM,
          elevM: elevationsM[i],
          cls,
          elevNorm: (elevationsM[i] - minElevM) / span,
        });
        if (samples.length >= 2400) break;
      }
    }
    return samples;
  }, [cloudData, sliceEnabled, slicePosM, sliceAngleDeg, sliceWidthM, classVisibility, worldToMeters]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(stateRef.current.theme === 'day' ? '#dce5ef' : '#04070f');
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(44, width / height, 0.2, 500);
    camera.position.set(-54, 48, 62);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.maxDistance = 180;
    controls.minDistance = 6;
    controls.target.set(0, 8, 0);

    // Architectural studio ground plane + crisp metric reference grid
    const studioFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(240, 240),
      new THREE.MeshBasicMaterial({ color: '#cbd5e1', transparent: true, opacity: 0.45 })
    );
    studioFloor.rotation.x = -Math.PI / 2;
    studioFloor.position.y = 1.65;
    scene.add(studioFloor);

    const dayGrid = new THREE.GridHelper(130, 26, '#64748b', '#94a3b8');
    dayGrid.position.y = 1.8;
    scene.add(dayGrid);

    const nightGrid = new THREE.GridHelper(130, 26, '#1e3a5f', '#0f172a');
    nightGrid.position.y = 1.8;
    scene.add(nightGrid);

    // 220,000 Soft Splat Point Cloud Shader Mesh
    const lidarMat = new THREE.ShaderMaterial({
      vertexShader: LIDAR_VERT,
      fragmentShader: LIDAR_FRAG,
      transparent: true,
      depthTest: true,
      depthWrite: true,
      uniforms: {
        uPointSize: { value: 2.8 },
        uColorMode: { value: 0 },
        uShowCls2: { value: 1 },
        uShowCls5: { value: 1 },
        uShowCls6: { value: 1 },
        uShowCls9: { value: 1 },
        uSliceEnabled: { value: 1 },
        uIsolateSlice: { value: 0 },
        uSlicePos: { value: 0 },
        uSliceAngle: { value: 0 },
        uSliceHalfW: { value: 2.5 },
        uUavEnabled: { value: 1 },
        uUavScanPos: { value: new THREE.Vector2(0, 0) },
      },
    });
    // Persistent dynamic BufferGeometry so location updates mutate GPU Float32Arrays in-place
    const initialCloud = cloudDataRef.current;
    const pointsGeo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(new Float32Array(initialCloud.positions), 3);
    const colAttr = new THREE.BufferAttribute(new Float32Array(initialCloud.colors), 3);
    const elevAttr = new THREE.BufferAttribute(new Float32Array(initialCloud.elevNorm), 1);
    const clsAttr = new THREE.BufferAttribute(new Float32Array(initialCloud.classes), 1);
    const intenAttr = new THREE.BufferAttribute(new Float32Array(initialCloud.intensities), 1);
    pointsGeo.setAttribute('position', posAttr);
    pointsGeo.setAttribute('color', colAttr);
    pointsGeo.setAttribute('aElevNorm', elevAttr);
    pointsGeo.setAttribute('aClass', clsAttr);
    pointsGeo.setAttribute('aIntensity', intenAttr);
    pointsGeoRef.current = pointsGeo;

    const pointsMesh = new THREE.Points(pointsGeo, lidarMat);
    pointsMesh.frustumCulled = false;
    scene.add(pointsMesh);
    pointsMeshRef.current = pointsMesh;

    const sliceBoxGeo = new THREE.BoxGeometry(126, 48, 1);
    const sliceBoxEdges = new THREE.EdgesGeometry(sliceBoxGeo);
    const sliceBox = new THREE.LineSegments(
      sliceBoxEdges,
      new THREE.LineBasicMaterial({ color: '#0284c7', transparent: true, opacity: 0.85 })
    );
    sliceBox.position.y = 22;
    scene.add(sliceBox);

    // Exact Active Target Center Beacon at world (0, centerWorldY, 0) === (activeLocation.lat, activeLocation.lon)
    const centerBeacon = new THREE.Group();
    const bRing = new THREE.Mesh(
      new THREE.RingGeometry(1.4, 2.0, 32),
      new THREE.MeshBasicMaterial({ color: '#10b981', side: THREE.DoubleSide })
    );
    bRing.rotation.x = -Math.PI / 2;
    centerBeacon.add(bRing);
    const bStem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.14, 16, 8),
      new THREE.MeshBasicMaterial({ color: '#10b981' })
    );
    bStem.position.y = 8;
    centerBeacon.add(bStem);
    const bCrown = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.95, 0),
      new THREE.MeshBasicMaterial({ color: '#38bdf8' })
    );
    bCrown.position.y = 17.2;
    centerBeacon.add(bCrown);
    centerBeacon.position.set(0, cloudDataRef.current.centerWorldY, 0);
    scene.add(centerBeacon);
    targetBeaconRef.current = centerBeacon;

    // Live UAV Airborne Scanner Drone + 532nm Green Laser Fan
    const uavGroup = new THREE.Group();
    const uavBody = new THREE.Mesh(
      new THREE.BoxGeometry(1.8, 0.55, 2.2),
      new THREE.MeshBasicMaterial({ color: '#1e293b' })
    );
    uavGroup.add(uavBody);

    [
      [-1.3, 0.2, -1.3],
      [1.3, 0.2, -1.3],
      [-1.3, 0.2, 1.3],
      [1.3, 0.2, 1.3],
    ].forEach(([rx, ry, rz]) => {
      const rotor = new THREE.Mesh(
        new THREE.RingGeometry(0.45, 0.58, 16),
        new THREE.MeshBasicMaterial({ color: '#0284c7', side: THREE.DoubleSide })
      );
      rotor.rotation.x = Math.PI / 2;
      rotor.position.set(rx, ry, rz);
      uavGroup.add(rotor);
    });

    const fanGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(-42, -38, 0),
      new THREE.Vector3(42, -38, 0),
    ]);
    const fanMesh = new THREE.Mesh(
      fanGeo,
      new THREE.MeshBasicMaterial({
        color: '#10b981',
        transparent: true,
        opacity: 0.18,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    uavGroup.add(fanMesh);
    scene.add(uavGroup);

    let animId = 0;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      const t = performance.now() / 1000;
      const st = stateRef.current;

      const dayMode = st.theme === 'day';
      (scene.background as THREE.Color).set(dayMode ? '#dce5ef' : '#04070f');
      studioFloor.visible = dayMode;
      dayGrid.visible = dayMode;
      nightGrid.visible = !dayMode;

      const activeCount = cloudDataRef.current.pointCount;
      (pointsGeoRef.current ?? pointsMesh.geometry).setDrawRange(
        0,
        Math.min(st.pointBudget, activeCount)
      );
      centerBeacon.position.y = cloudDataRef.current.centerWorldY;
      bCrown.rotation.y = t * 1.9;
      bRing.scale.setScalar(1 + Math.sin(t * 2.8) * 0.14);

      lidarMat.uniforms.uPointSize.value = st.pointSize;
      lidarMat.uniforms.uColorMode.value =
        st.colorMode === 'ELEVATION' ? 0 : st.colorMode === 'ASPRS' ? 1 : st.colorMode === 'INTENSITY' ? 2 : 3;
      lidarMat.uniforms.uShowCls2.value = st.classVisibility[2] ? 1 : 0;
      lidarMat.uniforms.uShowCls5.value = st.classVisibility[5] ? 1 : 0;
      lidarMat.uniforms.uShowCls6.value = st.classVisibility[6] ? 1 : 0;
      lidarMat.uniforms.uShowCls9.value = st.classVisibility[9] ? 1 : 0;

      const angRad = (st.sliceAngleDeg * Math.PI) / 180;
      const slicePosW = (st.slicePosM / 100) * (LIDAR_WORLD_SPAN / 2) * 0.85;
      const sliceHalfW = Math.max(1.0, (st.sliceWidthM / 28) * 6.5);

      lidarMat.uniforms.uSliceEnabled.value = st.sliceEnabled ? 1 : 0;
      lidarMat.uniforms.uIsolateSlice.value = st.isolateSlice ? 1 : 0;
      lidarMat.uniforms.uSlicePos.value = slicePosW;
      lidarMat.uniforms.uSliceAngle.value = angRad;
      lidarMat.uniforms.uSliceHalfW.value = sliceHalfW;

      sliceBox.visible = st.sliceEnabled;
      sliceBox.rotation.y = -angRad;
      sliceBox.position.x = -Math.sin(angRad) * slicePosW;
      sliceBox.position.z = Math.cos(angRad) * slicePosW;
      sliceBox.scale.z = sliceHalfW * 2;

      uavGroup.visible = st.uavActive;
      lidarMat.uniforms.uUavEnabled.value = st.uavActive ? 1 : 0;
      if (st.uavActive) {
        const zScan = Math.sin(t * 0.35) * 52;
        const xScan = Math.cos(t * 0.2) * 8;
        uavGroup.position.set(xScan, 46, zScan);
        lidarMat.uniforms.uUavScanPos.value.set(xScan, zScan);
      }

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
      controls.dispose();
      lidarMat.dispose();
      pointsGeoRef.current?.dispose();
      sliceBoxGeo.dispose();
      sliceBoxEdges.dispose();
      fanGeo.dispose();
      pointsGeoRef.current = null;
      pointsMeshRef.current = null;
      sceneRef.current = null;
      cameraRef.current = null;
      rendererRef.current = null;
      targetBeaconRef.current = null;
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Step 5: Hard GPU Buffer Replacement — dispose old BufferGeometry, instantiate brand-new BufferGeometry with fresh Float32Array attributes, and force render frame
  useEffect(() => {
    const pointsMesh = pointsMeshRef.current;
    if (!pointsMesh) return;

    const oldGeo = pointsMesh.geometry;
    const newGeo = new THREE.BufferGeometry();
    newGeo.setAttribute('position', new THREE.BufferAttribute(cloudData.positions, 3));
    newGeo.setAttribute('color', new THREE.BufferAttribute(cloudData.colors, 3));
    newGeo.setAttribute('aElevNorm', new THREE.BufferAttribute(cloudData.elevNorm, 1));
    newGeo.setAttribute('aClass', new THREE.BufferAttribute(cloudData.classes, 1));
    newGeo.setAttribute('aIntensity', new THREE.BufferAttribute(cloudData.intensities, 1));
    newGeo.setDrawRange(0, Math.min(stateRef.current.pointBudget, cloudData.pointCount));
    newGeo.computeBoundingSphere();

    pointsMesh.geometry = newGeo;
    pointsGeoRef.current = newGeo;
    if (oldGeo && oldGeo !== newGeo) {
      oldGeo.dispose();
    }

    if (targetBeaconRef.current) {
      targetBeaconRef.current.position.set(0, cloudData.centerWorldY, 0);
    }

    if (rendererRef.current && sceneRef.current && cameraRef.current) {
      rendererRef.current.render(sceneRef.current, cameraRef.current);
    }
  }, [cloudData, activeLocation.lat, activeLocation.lon, activeLocation.revisionId, domainExtentKm]);

  const centerCoordsLabel = useMemo(() => {
    const utm = latLonToUtm(activeLocation.lat, activeLocation.lon);
    return `${formatLatLon(activeLocation.lat, activeLocation.lon)} • UTM ${utm.formatted}`;
  }, [activeLocation.lat, activeLocation.lon]);

  const activeClassCount = Object.values(classVisibility).filter(Boolean).length;
  const areaM2 = domainExtentKm * 1000 * (domainExtentKm * 1000);
  const densityPtsM2 = (pointBudget / Math.max(1, areaM2 / 100)).toFixed(1);
  const halfExtentKm = domainExtentKm / 2;

  return (
    <div
      className={`relative min-h-0 flex-1 w-full overflow-hidden ${
        isDay ? 'bg-[#dce5ef]' : 'bg-[#04070f]'
      }`}
    >
      <div
        ref={containerRef}
        className="absolute inset-0 w-full h-full cursor-grab active:cursor-grabbing"
      />

      {patchLoading && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-slate-950/25 backdrop-blur-[2px]">
          <div className="studio-panel flex items-center gap-3 rounded-xl px-4 py-3 shadow-2xl">
            <Loader2 className="h-5 w-5 animate-spin text-blue-600 dark:text-sky-400" />
            <div>
              <div className="font-mono-tabular text-xs font-bold">
                Scanning Real 3D LiDAR Point Cloud...
              </div>
              <div className="font-mono-tabular text-[10px] opacity-75">
                {activeLocation.name} • {centerCoordsLabel} ({domainExtentKm}×{domainExtentKm} km)
              </div>
            </div>
          </div>
        </div>
      )}

      {!hudHidden && (
        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between p-3 lg:p-4">
          {/* TOP TELEMETRY & COLORATION STRIP */}
          <div className="pointer-events-auto studio-panel flex flex-wrap items-center justify-between gap-2.5 rounded-lg px-3.5 py-2">
            <div className="font-mono-tabular flex flex-wrap items-center gap-3 text-[11px]">
              <span className="flex items-center gap-1.5 font-bold text-emerald-700 dark:text-emerald-300">
                <Sparkles className="h-3.5 w-3.5" />
                {patchLoading
                  ? `Scanning Live LiDAR [${activeLocation.lat.toFixed(4)}°, ${activeLocation.lon.toFixed(4)}°]...`
                  : `TILE SYNC: LIVE ESRI z${cloudData.rgbZoom} + DEM z${cloudData.demZoom} ✓`}
              </span>
              <span className="opacity-35">|</span>
              <span>
                CENTER PIN: <strong className="text-emerald-700 dark:text-emerald-300">{cloudData.centerElevM.toFixed(1)} m ASL</strong>
              </span>
              <span className="opacity-35">|</span>
              <span>
                POINTS: <strong className="text-blue-700 dark:text-sky-300">{Math.min(pointBudget, cloudData.pointCount).toLocaleString()}</strong> /{' '}
                {LIDAR_TOTAL_POINTS.toLocaleString()}
              </span>
              <span className="opacity-35">|</span>
              <span>
                AOI: {domainExtentKm}×{domainExtentKm} km • {centerCoordsLabel}
                {cloudData.osmBuildingsCount > 0
                  ? ` • ${cloudData.osmBuildingsCount} OSM Bldgs`
                  : cloudData.detectedRoofPixels > 0
                    ? ' • Morph Roofs + DTM'
                    : ` • ${densityPtsM2} idx`}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="studio-subcard flex items-center rounded-md p-0.5">
                {(
                  [
                    { id: 'RGB', label: 'True RGB' },
                    { id: 'ELEVATION', label: 'Elevation Ramp' },
                    { id: 'ASPRS', label: 'ASPRS Class' },
                    { id: 'INTENSITY', label: 'Intensity' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    onClick={() => {
                      orbitalAudio.playClick(987.77);
                      setColorMode(m.id);
                    }}
                    className={`rounded px-2.5 py-1 text-[11px] font-semibold transition ${
                      colorMode === m.id
                        ? isDay
                          ? 'bg-blue-600 text-white shadow-sm'
                          : 'border border-sky-400/50 bg-sky-500/20 text-sky-200'
                        : isDay
                          ? 'text-slate-600 hover:text-slate-900'
                          : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <button
                onClick={() => {
                  orbitalAudio.playRadarPing();
                  setUavActive((v) => !v);
                }}
                className={`font-mono-tabular flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition ${
                  uavActive
                    ? isDay
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                    : isDay
                      ? 'border-slate-300 bg-white text-slate-600'
                      : 'border-slate-800 bg-slate-900/80 text-slate-400'
                }`}
              >
                <Plane className="h-3.5 w-3.5" />
                UAV SCANNER {uavActive ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>

          {/* LEFT & RIGHT RAILS */}
          <div className="my-2.5 flex min-h-0 flex-1 items-start justify-between gap-4 overflow-hidden">
            <aside className="pointer-events-auto flex max-h-full w-74 flex-col gap-2.5 overflow-y-auto pr-0.5">
              <div className="studio-panel rounded-lg p-3">
                <div className="flex items-center justify-between border-b border-slate-300/40 pb-2 dark:border-slate-800/80">
                    <span className="font-mono-tabular flex items-center gap-1.5 text-[11px] font-bold tracking-[0.12em]">
                    <Sliders className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
                    ASPRS CLASS FILTER ({activeClassCount}/4)
                  </span>
                  <button
                    onClick={() => {
                      orbitalAudio.playClick(880);
                      setClassVisibility({ 2: true, 5: false, 6: false, 9: true });
                      setColorMode('ASPRS');
                    }}
                    className={`font-mono-tabular rounded px-1.5 py-0.5 text-[9px] font-bold ${
                      isDay
                        ? 'bg-amber-100 text-amber-800 border border-amber-300'
                        : 'border border-amber-500/40 bg-amber-500/15 text-amber-300'
                    }`}
                  >
                    BARE DTM
                  </button>
                </div>

                <div className="mt-2.5 flex flex-col gap-1.5">
                  {ASPRS_CLASSES.map((cls) => {
                    const checked = classVisibility[cls.id];
                    return (
                      <label
                        key={cls.id}
                        className="studio-subcard flex cursor-pointer items-center justify-between rounded-md px-2.5 py-1.5 text-[11px] transition"
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              orbitalAudio.playClick(1046.5);
                              setClassVisibility((prev) => ({
                                ...prev,
                                [cls.id]: !prev[cls.id],
                              }));
                            }}
                            className="h-3.5 w-3.5 accent-blue-600"
                          />
                          <span
                            className="h-2.5 w-2.5 rounded-sm"
                            style={{ backgroundColor: cls.color }}
                          />
                          <span className={checked ? 'font-medium' : 'opacity-45'}>
                            {cls.label}
                          </span>
                        </div>
                        <span className="font-mono-tabular text-[9px] opacity-65">
                          {cls.code}
                        </span>
                      </label>
                    );
                  })}
                </div>

                <button
                  onClick={() => {
                    orbitalAudio.playClick(932.33);
                    setClassVisibility({ 2: true, 5: true, 6: true, 9: true });
                  }}
                  className="studio-subcard font-mono-tabular mt-2 w-full rounded py-1 text-[10px] font-bold transition hover:border-blue-400"
                >
                  RESTORE FULL DSM (ALL CLASSES)
                </button>
              </div>

              <div className="studio-panel rounded-lg p-3">
                <div className="space-y-2.5 text-[11px]">
                  <div>
                    <div className="flex justify-between font-medium">
                      <span>Point Budget</span>
                      <span className="font-mono-tabular font-bold text-blue-700 dark:text-sky-300">
                        {(pointBudget / 1000).toFixed(0)}k pts
                      </span>
                    </div>
                    <input
                      type="range"
                      min={50000}
                      max={LIDAR_TOTAL_POINTS}
                      step={10000}
                      value={pointBudget}
                      onChange={(e) => setPointBudget(Number(e.target.value))}
                      className="mt-1 h-1.5 w-full cursor-pointer accent-blue-600"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between font-medium">
                      <span>Splat Point Size</span>
                      <span className="font-mono-tabular font-bold text-blue-700 dark:text-sky-300">
                        {pointSize.toFixed(1)} px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1.2}
                      max={5.2}
                      step={0.2}
                      value={pointSize}
                      onChange={(e) => setPointSize(Number(e.target.value))}
                      className="mt-1 h-1.5 w-full cursor-pointer accent-blue-600"
                    />
                  </div>

                  <div className="border-t border-slate-300/40 pt-2 dark:border-slate-800/80">
                    <div className="font-mono-tabular mb-1 flex justify-between text-[10px] opacity-75">
                      <span>{cloudData.minElevM.toFixed(0)}m ASL</span>
                      <span>ELEVATION RAMP</span>
                      <span>{cloudData.maxElevM.toFixed(0)}m ASL</span>
                    </div>
                    <div
                      className="h-2.5 w-full rounded-sm"
                      style={{
                        background:
                          'linear-gradient(90deg, #1440a6 0%, #0fb8a6 25%, #6bd63d 50%, #f5b824 75%, #e6383d 100%)',
                      }}
                    />
                  </div>
                </div>
              </div>
            </aside>

            <aside className="pointer-events-auto flex max-h-full w-72 flex-col gap-2.5 overflow-y-auto pl-0.5">
              <div className="studio-panel rounded-lg p-3.5">
                <div className="flex items-center justify-between border-b border-slate-300/40 pb-2 dark:border-slate-800/80">
                  <span className="font-mono-tabular flex items-center gap-1.5 text-[11px] font-bold tracking-[0.12em] text-blue-700 dark:text-cyan-300">
                    <Scissors className="h-3.5 w-3.5" />
                    CROSS-SECTION SLICER
                  </span>
                  <button
                    onClick={() => {
                      orbitalAudio.playClick(987.77);
                      setSliceEnabled((v) => !v);
                    }}
                    className={`font-mono-tabular rounded px-2 py-0.5 text-[10px] font-bold ${
                      sliceEnabled
                        ? isDay
                          ? 'bg-blue-600 text-white'
                          : 'border border-cyan-500/40 bg-cyan-500/20 text-cyan-300'
                        : 'bg-slate-300/60 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                    }`}
                  >
                    {sliceEnabled ? 'ACTIVE' : 'OFF'}
                  </button>
                </div>

                <div className="mt-2.5 space-y-2.5 text-[11px]">
                  <div>
                    <div className="flex justify-between font-medium">
                      <span>Transect Offset</span>
                      <span className="font-mono-tabular font-bold text-blue-700 dark:text-cyan-300">
                        {slicePosM} m
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-90}
                      max={90}
                      step={2}
                      value={slicePosM}
                      onChange={(e) => setSlicePosM(Number(e.target.value))}
                      className="mt-1 h-1.5 w-full cursor-pointer accent-blue-600"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between font-medium">
                      <span>Azimuth Rotation</span>
                      <span className="font-mono-tabular font-bold text-blue-700 dark:text-cyan-300">
                        {sliceAngleDeg}°
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-90}
                      max={90}
                      step={5}
                      value={sliceAngleDeg}
                      onChange={(e) => setSliceAngleDeg(Number(e.target.value))}
                      className="mt-1 h-1.5 w-full cursor-pointer accent-blue-600"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between font-medium">
                      <span>Corridor Width</span>
                      <span className="font-mono-tabular font-bold text-blue-700 dark:text-cyan-300">
                        {sliceWidthM} m
                      </span>
                    </div>
                    <input
                      type="range"
                      min={2}
                      max={28}
                      step={1}
                      value={sliceWidthM}
                      onChange={(e) => setSliceWidthM(Number(e.target.value))}
                      className="mt-1 h-1.5 w-full cursor-pointer accent-blue-600"
                    />
                  </div>

                  <label className="studio-subcard flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 font-medium">
                    <input
                      type="checkbox"
                      checked={isolateSlice}
                      onChange={() => setIsolateSlice((v) => !v)}
                      className="h-3.5 w-3.5 accent-blue-600"
                    />
                    <span>Isolate Points Inside Corridor</span>
                  </label>
                </div>
              </div>
            </aside>
          </div>

          {/* BOTTOM PANEL: LIVE 2D ELEVATION PROFILE GRAPH */}
          {sliceEnabled && (
            <div className="pointer-events-auto studio-panel shrink-0 rounded-lg px-3.5 py-2">
              <div className="mb-1 flex items-center justify-between">
                <span className="font-mono-tabular flex items-center gap-2 text-[11px] font-bold tracking-wider text-blue-700 dark:text-cyan-300">
                  <Activity className="h-3.5 w-3.5" />
                  2D ELEVATION PROFILE (Z ELEVATION vs. DISTANCE)
                </span>
                <span className="font-mono-tabular text-[10px] opacity-75">
                  SLICED SAMPLES: {profilePoints.length} • CORRIDOR {sliceWidthM}m @ {sliceAngleDeg}°
                </span>
              </div>

              <svg
                viewBox="0 0 1000 120"
                className={`h-24 w-full rounded border ${
                  isDay ? 'border-slate-300 bg-slate-900' : 'border-slate-800 bg-[#040812]'
                }`}
                preserveAspectRatio="none"
              >
                {[0, 0.25, 0.5, 0.75, 1.0].map((frac) => {
                  const elev = cloudData.minElevM + frac * (cloudData.maxElevM - cloudData.minElevM);
                  const y = 110 - frac * 100;
                  return (
                    <g key={frac}>
                      <line
                        x1={46}
                        x2={990}
                        y1={y}
                        y2={y}
                        stroke="rgba(100,116,139,0.35)"
                        strokeDasharray="3 3"
                      />
                      <text
                        x={6}
                        y={y + 3}
                        fill="#94a3b8"
                        fontSize="10"
                        fontFamily="JetBrains Mono"
                      >
                        {Math.round(elev)}m
                      </text>
                    </g>
                  );
                })}

                {[-1, -0.5, 0, 0.5, 1].map((frac) => {
                  const x = 46 + ((frac + 1) / 2) * 944;
                  const kmVal = (frac * halfExtentKm).toFixed(1);
                  return (
                    <text
                      key={frac}
                      x={x}
                      y={117}
                      textAnchor="middle"
                      fill="#94a3b8"
                      fontSize="9"
                      fontFamily="JetBrains Mono"
                    >
                      {kmVal}km
                    </text>
                  );
                })}

                {profilePoints.map((pt, idx) => {
                  const halfM = halfExtentKm * 1000;
                  const cx = 46 + ((pt.distM + halfM) / Math.max(1, halfM * 2)) * 944;
                  const elevSpan = Math.max(1, cloudData.maxElevM - cloudData.minElevM);
                  const cy = Math.max(4, Math.min(110, 110 - ((pt.elevM - cloudData.minElevM) / elevSpan) * 100));
                  const clsInfo = ASPRS_CLASSES.find((c) => c.id === pt.cls);
                  const fill =
                    colorMode === 'ASPRS'
                      ? (clsInfo?.color ?? '#38bdf8')
                      : pt.elevNorm > 0.65
                        ? '#f59e0b'
                        : pt.elevNorm > 0.35
                          ? '#22c55e'
                          : '#38bdf8';
                  return <circle key={idx} cx={cx} cy={cy} r={1.7} fill={fill} opacity={0.92} />;
                })}
              </svg>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
