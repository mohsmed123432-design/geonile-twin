import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  Activity,
  Cpu,
  Layers,
  SlidersHorizontal,
  Sparkles,
  SplitSquareHorizontal,
} from 'lucide-react';
import { orbitalAudio } from '../lib/audio';
import type { RealTerrainPatch } from '../lib/demSampler';
import { formatLatLon, latLonToUtm, localMetersToLatLon } from '../lib/geodesy';
import {
  buildMultiSensorDataCube,
  type PixelSample,
  REFERENCE_CURVES,
  SPECTRAL_WAVELENGTHS,
} from '../lib/multiSensorRaster';
import type { OsmFeatureCollection } from '../lib/osmOverpass';
import type { Sentinel2CubePatch } from '../lib/sentinel2Stac';
import type { ActiveLocation, ThemeMode } from '../types/workspace';

export interface MultiSensorRSWorkspaceProps {
  activeLocation: ActiveLocation;
  domainExtentKm: number;
  realPatch: RealTerrainPatch | null;
  s2Patch?: Sentinel2CubePatch | null;
  osmData?: OsmFeatureCollection | null;
  patchLoading: boolean;
  s2Loading?: boolean;
  hudHidden: boolean;
  theme: ThemeMode;
}

export type SensorModeId =
  | 'TRUE_COLOR'
  | 'FALSE_COLOR_CIR'
  | 'NDVI'
  | 'NDWI'
  | 'THERMAL_LST'
  | 'SAR_VV'
  | 'INSAR_PHASE';

const SENSOR_MODES: Array<{ id: SensorModeId; intVal: number; label: string; short: string }> = [
  { id: 'TRUE_COLOR', intVal: 0, label: 'Optical True Color (B4/B3/B2)', short: 'RGB' },
  { id: 'FALSE_COLOR_CIR', intVal: 1, label: 'False Color IR (B8/B4/B3)', short: 'CIR' },
  { id: 'NDVI', intVal: 2, label: 'NDVI Vegetation Index', short: 'NDVI' },
  { id: 'NDWI', intVal: 3, label: 'NDWI Water Index', short: 'NDWI' },
  { id: 'THERMAL_LST', intVal: 4, label: 'Thermal IR (LST °C)', short: 'LST °C' },
  { id: 'SAR_VV', intVal: 5, label: 'SAR C-Band Backscatter (VV dB)', short: 'SAR VV' },
  { id: 'INSAR_PHASE', intVal: 6, label: 'InSAR Subsidence Fringes', short: 'InSAR' },
];

const RS_VERT = /* glsl */ `
  uniform sampler2D uDemTex;
  uniform float uReliefScale;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    float h = texture2D(uDemTex, uv).r;
    vec3 displaced = position + vec3(0.0, 0.0, h * uReliefScale);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
  }
`;

const RS_FRAG = /* glsl */ `
  uniform sampler2D uBands1;
  uniform sampler2D uBands2;
  uniform sampler2D uRadarAi;
  uniform sampler2D uIndices;

  uniform int uLeftMode;
  uniform int uRightMode;
  uniform int uSplitEnabled;
  uniform float uSplitPos;
  uniform int uSpeckleFilter;
  uniform float uLulcOpacity;
  uniform vec2 uCursorUv;

  varying vec2 vUv;

  float hash2(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  // Standard Scientific NDVI Palette (zero false green/yellow tint on concrete/shadows)
  vec3 ndviRamp(float v) {
    if (v < -0.05) {
      return vec3(0.031, 0.188, 0.420); // Deep Navy Blue #08306b (True Water)
    }
    if (v < 0.14) {
      float t = (v + 0.05) / 0.19;
      vec3 gDark = vec3(0.451, 0.451, 0.451); // #737373 Neutral Concrete Grey
      vec3 gTan  = vec3(0.722, 0.659, 0.541); // #b8a88a Earthy Tan
      vec3 gSand = vec3(0.851, 0.784, 0.663); // #d9c8a9 Sand/Dry
      return t < 0.5 ? mix(gDark, gTan, t * 2.0) : mix(gTan, gSand, (t - 0.5) * 2.0);
    }
    if (v < 0.30) {
      float t = (v - 0.14) / 0.16;
      return mix(vec3(0.851, 0.937, 0.545), vec3(0.651, 0.851, 0.416), t); // #d9ef8b -> #a6d96a
    }
    float t = clamp((v - 0.30) / 0.50, 0.0, 1.0);
    vec3 v0 = vec3(0.400, 0.741, 0.388); // #66bd63
    vec3 v1 = vec3(0.102, 0.596, 0.314); // #1a9850
    vec3 v2 = vec3(0.000, 0.408, 0.216); // #006837
    return t < 0.5 ? mix(v0, v1, t * 2.0) : mix(v1, v2, (t - 0.5) * 2.0);
  }

  // Standard Scientific NDWI/MNDWI Palette (Dry charcoal/grey-brown <= 0, crisp cyan-blue > +0.05)
  vec3 ndwiRamp(float w) {
    if (w <= 0.0) {
      float t = clamp((w + 0.45) / 0.45, 0.0, 1.0);
      return mix(vec3(0.169, 0.169, 0.169), vec3(0.361, 0.325, 0.275), t); // #2b2b2b -> #5c5346
    }
    if (w <= 0.05) {
      return mix(vec3(0.361, 0.325, 0.275), vec3(0.278, 0.333, 0.412), w / 0.05);
    }
    float t = clamp((w - 0.05) / 0.50, 0.0, 1.0);
    return mix(vec3(0.220, 0.741, 0.973), vec3(0.008, 0.518, 0.780), t); // #38bdf8 -> #0284c7
  }

  vec3 thermalRamp(float t) {
    vec3 c0 = vec3(0.08, 0.18, 0.58);
    vec3 c1 = vec3(0.06, 0.65, 0.72);
    vec3 c2 = vec3(0.95, 0.68, 0.12);
    vec3 c3 = vec3(0.95, 0.18, 0.16);
    vec3 c4 = vec3(1.0, 0.94, 0.85);
    if (t < 0.28) return mix(c0, c1, t / 0.28);
    if (t < 0.58) return mix(c1, c2, (t - 0.28) / 0.30);
    if (t < 0.82) return mix(c2, c3, (t - 0.58) / 0.24);
    return mix(c3, c4, (t - 0.82) / 0.18);
  }

  vec3 rainbowPhase(float p) {
    float a = p * 6.2831853;
    return vec3(
      0.5 + 0.5 * cos(a),
      0.5 + 0.5 * cos(a - 2.0943951),
      0.5 + 0.5 * cos(a - 4.1887902)
    );
  }

  vec3 lulcColor(float normCls) {
    int c = int(floor(normCls * 6.0 + 0.5));
    if (c == 0) return vec3(0.01, 0.52, 0.78); // Open Water
    if (c == 1) return vec3(0.10, 0.64, 0.29); // Healthy Vegetation
    if (c == 2) return vec3(0.92, 0.35, 0.05); // Urban Fabric
    if (c == 3) return vec3(0.28, 0.33, 0.41); // Shadowed Urban
    if (c == 4) return vec3(0.80, 0.54, 0.02); // Roads
    if (c == 5) return vec3(0.72, 0.66, 0.54); // Bare Soil
    return vec3(0.08, 0.50, 0.24);             // Dense Crops
  }

  vec3 evaluateSensor(int mode, vec2 uv) {
    vec4 t1 = texture2D(uBands1, uv);
    vec4 t2 = texture2D(uBands2, uv);
    vec4 tr = texture2D(uRadarAi, uv);
    vec4 ti = texture2D(uIndices, uv);

    float blue = t1.r * 0.56;
    float green = t1.g * 0.56;
    float red = t1.b * 0.56;
    float nir = t2.r * 0.56;
    float lstNorm = t2.a;
    float ndvi = ti.r * 2.0 - 1.0;
    float ndwi = ti.g * 2.0 - 1.0;
    float coherence = ti.b;

    if (mode == 0) {
      return pow(clamp(vec3(red, green, blue) * 2.35, 0.0, 1.0), vec3(0.85));
    }
    if (mode == 1) {
      // Classic CIR (B08 -> R, B04 -> G, B03 -> B): Vegetation glows bright crimson red!
      return pow(clamp(vec3(nir * 1.45, red * 2.0, green * 2.0), 0.0, 1.0), vec3(0.88));
    }
    if (mode == 2) {
      return ndviRamp(ndvi);
    }
    if (mode == 3) {
      return ndwiRamp(ndwi);
    }
    if (mode == 4) {
      return thermalRamp(lstNorm);
    }
    if (mode == 5) {
      float v = uSpeckleFilter == 1 ? tr.g : tr.r;
      return vec3(pow(v, 0.95));
    }
    // Mode 6: Physically realistic DInSAR phase + decorrelation mask over water/dense vegetation
    float amp = tr.g;
    if (coherence < 0.14) {
      float noise = hash2(floor(uv * 256.0));
      return mix(vec3(0.04, 0.06, 0.11), vec3(0.14, 0.18, 0.24), noise);
    }
    float phaseVal = mix(hash2(floor(uv * 256.0)), tr.b, smoothstep(0.15, 0.75, coherence));
    vec3 fringes = rainbowPhase(phaseVal);
    return mix(vec3(amp), fringes, 0.45 + 0.35 * coherence);
  }

  void main() {
    int activeMode = uLeftMode;
    if (uSplitEnabled == 1 && vUv.x > uSplitPos) {
      activeMode = uRightMode;
    }

    vec3 col = evaluateSensor(activeMode, vUv);

    if (uLulcOpacity > 0.01) {
      float normCls = texture2D(uRadarAi, vUv).a;
      col = mix(col, lulcColor(normCls), uLulcOpacity);
    }

    if (uSplitEnabled == 1 && abs(vUv.x - uSplitPos) < 0.0024) {
      col = vec3(0.15, 0.68, 0.98);
    }

    vec2 d = abs(vUv - uCursorUv);
    if ((d.x < 0.0018 && d.y < 0.014) || (d.y < 0.0018 && d.x < 0.014)) {
      col = vec3(1.0, 0.85, 0.25);
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

export const MultiSensorRSWorkspace: React.FC<MultiSensorRSWorkspaceProps> = ({
  activeLocation,
  domainExtentKm,
  realPatch,
  s2Patch = null,
  osmData = null,
  patchLoading,
  s2Loading = false,
  hudHidden,
  theme,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const dataCube = useMemo(
    () => buildMultiSensorDataCube(domainExtentKm, realPatch, s2Patch, osmData),
    [
      activeLocation.lat,
      activeLocation.lon,
      activeLocation.revisionId,
      domainExtentKm,
      realPatch,
      s2Patch,
      osmData,
    ]
  );
  const dataCubeRef = useRef(dataCube);
  dataCubeRef.current = dataCube;
  const rsMatRef = useRef<THREE.ShaderMaterial | null>(null);
  const uploadedTexturesRef = useRef<{
    t1: THREE.DataTexture;
    t2: THREE.DataTexture;
    tr: THREE.DataTexture;
    ti: THREE.DataTexture;
    td: THREE.DataTexture;
  } | null>(null);
  const isDay = theme === 'day';

  const [leftMode, setLeftMode] = useState<SensorModeId>('TRUE_COLOR');
  const [rightMode, setRightMode] = useState<SensorModeId>('INSAR_PHASE');
  const [splitEnabled, setSplitEnabled] = useState<boolean>(true);
  const [splitPos, setSplitPos] = useState<number>(0.5);
  const [speckleFilter, setSpeckleFilter] = useState<boolean>(true);
  const [lulcEnabled, setLulcEnabled] = useState<boolean>(false);
  const [relief3D, setRelief3D] = useState<boolean>(false);
  const [pixelSample, setPixelSample] = useState<PixelSample>(() =>
    dataCube.samplePixel(0.5, 0.5)
  );

  const stateRef = useRef({
    leftMode,
    rightMode,
    splitEnabled,
    splitPos,
    speckleFilter,
    lulcEnabled,
    relief3D,
    theme,
    cursorUv: new THREE.Vector2(0.5, 0.5),
  });
  stateRef.current.leftMode = leftMode;
  stateRef.current.rightMode = rightMode;
  stateRef.current.splitEnabled = splitEnabled;
  stateRef.current.splitPos = splitPos;
  stateRef.current.speckleFilter = speckleFilter;
  stateRef.current.lulcEnabled = lulcEnabled;
  stateRef.current.relief3D = relief3D;
  stateRef.current.theme = theme;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(stateRef.current.theme === 'day' ? '#e2e8f0' : '#04070f');

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 200);
    camera.position.set(0, 14.2, 4.0);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = 4;
    controls.maxDistance = 32;
    controls.maxPolarAngle = Math.PI / 2 - 0.08;

    const planeGeo = new THREE.PlaneGeometry(11.5, 11.5, 180, 180);
    const rsMat = new THREE.ShaderMaterial({
      vertexShader: RS_VERT,
      fragmentShader: RS_FRAG,
      uniforms: {
        uBands1: { value: dataCube.texBands1 },
        uBands2: { value: dataCube.texBands2 },
        uRadarAi: { value: dataCube.texRadarAi },
        uIndices: { value: dataCube.texIndices },
        uDemTex: { value: dataCube.texDem },
        uReliefScale: { value: 0 },
        uLeftMode: { value: 0 },
        uRightMode: { value: 6 },
        uSplitEnabled: { value: 1 },
        uSplitPos: { value: 0.5 },
        uSpeckleFilter: { value: 1 },
        uLulcOpacity: { value: 0 },
        uCursorUv: { value: new THREE.Vector2(0.5, 0.5) },
      },
    });
    const rasterMesh = new THREE.Mesh(planeGeo, rsMat);
    rasterMesh.rotation.x = -Math.PI / 2;
    scene.add(rasterMesh);
    rsMatRef.current = rsMat;

    const frameOutline = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-5.76, 0.02, -5.76),
        new THREE.Vector3(5.76, 0.02, -5.76),
        new THREE.Vector3(5.76, 0.02, 5.76),
        new THREE.Vector3(-5.76, 0.02, 5.76),
      ]),
      new THREE.LineBasicMaterial({ color: '#64748b' })
    );
    scene.add(frameOutline);

    // Exact Active Target Center Beacon at world (0, y, 0) === (activeLocation.lat, activeLocation.lon)
    const centerBeacon = new THREE.Group();
    const beaconRing = new THREE.Mesh(
      new THREE.RingGeometry(0.24, 0.34, 32),
      new THREE.MeshBasicMaterial({
        color: '#10b981',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.92,
      })
    );
    beaconRing.rotation.x = -Math.PI / 2;
    centerBeacon.add(beaconRing);
    const beaconStem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 0.9, 8),
      new THREE.MeshBasicMaterial({ color: '#10b981' })
    );
    beaconStem.position.y = 0.45;
    centerBeacon.add(beaconStem);
    const beaconDiamond = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.14, 0),
      new THREE.MeshBasicMaterial({ color: '#38bdf8' })
    );
    beaconDiamond.position.y = 0.98;
    centerBeacon.add(beaconDiamond);
    scene.add(centerBeacon);

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let lastSampleMs = 0;

    const inspectAtEvent = (e: PointerEvent, forceSound = false) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObject(rasterMesh, false);
      if (hits.length > 0 && hits[0].uv) {
        const uv = hits[0].uv;
        stateRef.current.cursorUv.copy(uv);
        const now = performance.now();
        if (forceSound || now - lastSampleMs > 45) {
          lastSampleMs = now;
          setPixelSample(dataCubeRef.current.samplePixel(uv.x, 1 - uv.y));
          if (forceSound) orbitalAudio.playClick(987.77);
        }
      }
    };

    const onMove = (e: PointerEvent) => inspectAtEvent(e, false);
    const onDown = (e: PointerEvent) => inspectAtEvent(e, true);

    renderer.domElement.addEventListener('pointermove', onMove);
    renderer.domElement.addEventListener('pointerdown', onDown);

    const modeToInt = (id: SensorModeId) =>
      SENSOR_MODES.find((m) => m.id === id)?.intVal ?? 0;

    let animId = 0;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      const st = stateRef.current;

      (scene.background as THREE.Color).set(st.theme === 'day' ? '#e2e8f0' : '#04070f');

      rsMat.uniforms.uLeftMode.value = modeToInt(st.leftMode);
      rsMat.uniforms.uRightMode.value = modeToInt(st.rightMode);
      rsMat.uniforms.uSplitEnabled.value = st.splitEnabled ? 1 : 0;
      rsMat.uniforms.uSplitPos.value = st.splitPos;
      rsMat.uniforms.uSpeckleFilter.value = st.speckleFilter ? 1 : 0;
      rsMat.uniforms.uLulcOpacity.value = st.lulcEnabled ? 0.56 : 0.0;
      rsMat.uniforms.uReliefScale.value = THREE.MathUtils.lerp(
        rsMat.uniforms.uReliefScale.value,
        st.relief3D ? 0.9 : 0.0,
        0.1
      );
      rsMat.uniforms.uCursorUv.value.copy(st.cursorUv);
      const tSec = performance.now() / 1000;
      beaconDiamond.rotation.y = tSec * 2.0;
      beaconRing.scale.setScalar(1 + Math.sin(tSec * 3.0) * 0.14);
      centerBeacon.position.y = st.relief3D ? 0.5 : 0.04;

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
      renderer.domElement.removeEventListener('pointermove', onMove);
      renderer.domElement.removeEventListener('pointerdown', onDown);
      controls.dispose();
      planeGeo.dispose();
      rsMat.dispose();
      rsMatRef.current = null;
      if (uploadedTexturesRef.current) {
        uploadedTexturesRef.current.t1.dispose();
        uploadedTexturesRef.current.t2.dispose();
        uploadedTexturesRef.current.tr.dispose();
        uploadedTexturesRef.current.ti.dispose();
        uploadedTexturesRef.current.td.dispose();
        uploadedTexturesRef.current = null;
      }
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Force GPU texture upload & uniform refresh without StrictMode premature disposal
  useEffect(() => {
    const mat = rsMatRef.current;
    stateRef.current.cursorUv.set(0.5, 0.5);
    if (mat) {
      dataCube.texBands1.needsUpdate = true;
      dataCube.texBands2.needsUpdate = true;
      dataCube.texRadarAi.needsUpdate = true;
      dataCube.texIndices.needsUpdate = true;
      dataCube.texDem.needsUpdate = true;

      mat.uniforms.uBands1.value = dataCube.texBands1;
      mat.uniforms.uBands2.value = dataCube.texBands2;
      mat.uniforms.uRadarAi.value = dataCube.texRadarAi;
      mat.uniforms.uIndices.value = dataCube.texIndices;
      mat.uniforms.uDemTex.value = dataCube.texDem;
      mat.uniformsNeedUpdate = true;

      const prev = uploadedTexturesRef.current;
      if (prev && prev.t1 !== dataCube.texBands1) {
        prev.t1.dispose();
        prev.t2.dispose();
        prev.tr.dispose();
        prev.ti.dispose();
        prev.td.dispose();
      }
      uploadedTexturesRef.current = {
        t1: dataCube.texBands1,
        t2: dataCube.texBands2,
        tr: dataCube.texRadarAi,
        ti: dataCube.texIndices,
        td: dataCube.texDem,
      };
    }
    setPixelSample(dataCube.samplePixel(0.5, 0.5));
  }, [dataCube]);

  const pixelGeo = useMemo(() => {
    const eastM = (pixelSample.u - 0.5) * domainExtentKm * 1000;
    const northM = (0.5 - pixelSample.v) * domainExtentKm * 1000;
    const { latDeg, lonDeg } = localMetersToLatLon(
      activeLocation.lat,
      activeLocation.lon,
      eastM,
      northM
    );
    return {
      wgs84: formatLatLon(latDeg, lonDeg),
      utm: latLonToUtm(latDeg, lonDeg),
    };
  }, [pixelSample, activeLocation.lat, activeLocation.lon, domainExtentKm]);

  const buildCurvePath = (vals: number[]) =>
    vals
      .map((r, i) => {
        const x = 28 + (i / Math.max(1, vals.length - 1)) * 240;
        const y = 108 - (Math.min(0.6, r) / 0.6) * 94;
        return `${x},${y}`;
      })
      .join(' ');

  return (
    <div
      className={`relative min-h-0 flex-1 w-full overflow-hidden ${
        isDay ? 'bg-[#e2e8f0]' : 'bg-[#04070f]'
      }`}
    >
      <div ref={containerRef} className="absolute inset-0 w-full h-full cursor-crosshair" />

      {!hudHidden && (
        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between p-3 lg:p-4">
          {/* TOP MULTI-SENSOR & SPLIT-SCREEN CONTROL BAR */}
          <div className="pointer-events-auto studio-panel flex flex-wrap items-center justify-between gap-2.5 rounded-lg px-3.5 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => {
                  orbitalAudio.playClick(987.77);
                  setSplitEnabled((v) => !v);
                }}
                className={`font-mono-tabular flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition ${
                  splitEnabled
                    ? isDay
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-cyan-400/70 bg-cyan-500/20 text-cyan-200'
                    : isDay
                      ? 'border-slate-300 bg-white text-slate-600'
                      : 'border-slate-800 bg-slate-900/75 text-slate-400'
                }`}
              >
                <SplitSquareHorizontal className="h-3.5 w-3.5" />
                SPLIT COMPARE {splitEnabled ? 'ON' : 'OFF'}
              </button>

              {splitEnabled && (
                <div className="studio-subcard flex items-center gap-2 rounded-md px-2.5 py-1 text-[11px]">
                  <span className="font-mono-tabular opacity-70">SWIPE</span>
                  <input
                    type="range"
                    min={0.05}
                    max={0.95}
                    step={0.01}
                    value={splitPos}
                    onChange={(e) => setSplitPos(Number(e.target.value))}
                    className="h-1.5 w-28 cursor-pointer accent-blue-600"
                  />
                  <span className="font-mono-tabular font-bold text-blue-600 dark:text-cyan-300">
                    {Math.round(splitPos * 100)}%
                  </span>
                </div>
              )}

              <span
                title={dataCube.s2SceneId ? `STAC Scene: ${dataCube.s2SceneId}` : undefined}
                className="font-mono-tabular hidden text-[10px] font-semibold lg:inline"
              >
                {patchLoading
                  ? `Syncing Imagery & DEM for [${activeLocation.lat.toFixed(4)}°, ${activeLocation.lon.toFixed(4)}°]...`
                  : dataCube.isSentinel2L2A
                    ? `LIVE SENTINEL-2 L2A (B02/B03/B04/B08/B11 • 10m NIR/SWIR • Date: ${dataCube.s2DateStr} • Cloud: ${dataCube.s2CloudPct}%)`
                    : s2Loading
                      ? `ESRI + DEM LIVE • Fetching Sentinel-2 L2A COGs...`
                      : dataCube.isRealSatellite
                        ? `SHADOW-MASKED ESRI + AWS DEM (${activeLocation.name}) • ${domainExtentKm}×${domainExtentKm} km`
                        : `PROCEDURAL FALLBACK • ${domainExtentKm}×${domainExtentKm} km`}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => {
                  orbitalAudio.playClick(880);
                  setSpeckleFilter((v) => !v);
                }}
                className={`font-mono-tabular flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition ${
                  speckleFilter
                    ? isDay
                      ? 'border-amber-500 bg-amber-500 text-white'
                      : 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                    : isDay
                      ? 'border-slate-300 bg-white text-slate-600'
                      : 'border-slate-800 bg-slate-900/75 text-slate-400'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                SAR SPECKLE: {speckleFilter ? 'LEE ON' : 'RAW'}
              </button>

              <button
                onClick={() => {
                  orbitalAudio.playClick(932.33);
                  setRelief3D((v) => !v);
                }}
                className={`font-mono-tabular flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition ${
                  relief3D
                    ? isDay
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-sky-400/60 bg-sky-500/20 text-sky-200'
                    : isDay
                      ? 'border-slate-300 bg-white text-slate-600'
                      : 'border-slate-800 bg-slate-900/75 text-slate-400'
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                2.5D RELIEF {relief3D ? 'ON' : 'OFF'}
              </button>

              <button
                onClick={() => {
                  orbitalAudio.playRadarPing();
                  setLulcEnabled((v) => !v);
                }}
                className={`font-mono-tabular flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition ${
                  lulcEnabled
                    ? isDay
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                    : isDay
                      ? 'border-slate-300 bg-white text-slate-600'
                      : 'border-slate-800 bg-slate-900/75 text-slate-400'
                }`}
              >
                <Cpu className="h-3.5 w-3.5" />
                AI4EO LULC MASK {lulcEnabled ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>

          {/* LEFT & RIGHT RAILS */}
          <div className="my-2.5 flex min-h-0 flex-1 items-start justify-between gap-4 overflow-hidden">
            {/* LEFT PANEL: SENSOR CHANNELS + AI4EO LULC STATS */}
            <aside className="pointer-events-auto flex max-h-full w-76 flex-col gap-2.5 overflow-y-auto pr-0.5">
              <div className="studio-panel rounded-lg p-3">
                <div className="font-mono-tabular border-b border-slate-300/40 pb-2 text-[11px] font-bold tracking-[0.12em] text-blue-700 dark:border-slate-800/80 dark:text-sky-300">
                  {splitEnabled ? 'LEFT SENSOR CHANNEL' : 'ACTIVE SENSOR / INDEX'}
                </div>
                <div className="mt-2 flex flex-col gap-1">
                  {SENSOR_MODES.map((m) => (
                    <button
                      key={m.id}
                      onClick={() => {
                        orbitalAudio.playClick(987.77);
                        setLeftMode(m.id);
                      }}
                      className={`flex items-center justify-between rounded-md border px-2.5 py-1.5 text-left text-[11px] transition ${
                        leftMode === m.id
                          ? isDay
                            ? 'border-blue-500 bg-blue-50 font-semibold text-blue-900'
                            : 'border-sky-400/60 bg-sky-500/20 text-sky-100'
                          : isDay
                            ? 'border-slate-200 bg-white/70 text-slate-700 hover:bg-white'
                            : 'border-slate-800/70 bg-slate-900/45 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <span>{m.label}</span>
                      <span className="font-mono-tabular text-[10px] font-bold text-blue-600 dark:text-sky-300">
                        {m.short}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {splitEnabled && (
                <div className="studio-panel rounded-lg p-3">
                  <div className="font-mono-tabular border-b border-slate-300/40 pb-2 text-[11px] font-bold tracking-[0.12em] text-amber-700 dark:border-slate-800/80 dark:text-amber-300">
                    RIGHT SENSOR CHANNEL
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-1">
                    {SENSOR_MODES.map((m) => (
                      <button
                        key={m.id}
                        onClick={() => {
                          orbitalAudio.playClick(1046.5);
                          setRightMode(m.id);
                        }}
                        className={`font-mono-tabular rounded-md border px-2 py-1 text-[10px] font-semibold transition ${
                          rightMode === m.id
                            ? isDay
                              ? 'border-amber-500 bg-amber-500 text-white'
                              : 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                            : isDay
                              ? 'border-slate-200 bg-white/70 text-slate-700 hover:bg-white'
                              : 'border-slate-800/70 bg-slate-900/45 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {m.short}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* AI4EO Semantic Segmentation Area Statistics */}
              <div className="studio-panel rounded-lg p-3">
                <div className="flex items-center justify-between border-b border-slate-300/40 pb-2 dark:border-slate-800/80">
                  <span className="font-mono-tabular flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                    <Sparkles className="h-3.5 w-3.5" />
                    AI4EO ViT LULC STATS
                  </span>
                  <span className="font-mono-tabular text-[10px] opacity-70">
                    {(domainExtentKm * domainExtentKm).toLocaleString()} km²
                  </span>
                </div>

                <div className="mt-2 space-y-1.5 text-[11px]">
                  {dataCube.lulcStats.map((item) => (
                    <div key={item.id}>
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1.5 font-medium">
                          <span
                            className="h-2.5 w-2.5 rounded-sm"
                            style={{ backgroundColor: item.color }}
                          />
                          {item.name}
                        </span>
                        <span className="font-mono-tabular text-[10px] font-semibold">
                          {item.km2.toFixed(2)} km² ({item.pct.toFixed(1)}%)
                        </span>
                      </div>
                      <div className="mt-0.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-300/60 dark:bg-slate-800">
                        <div
                          className="h-full"
                          style={{
                            width: `${item.pct}%`,
                            backgroundColor: item.color,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </aside>

            {/* RIGHT PANEL: PIXEL INSPECTOR & 7-BAND SPECTRAL SIGNATURE PLOTTER */}
            <aside className="pointer-events-auto flex max-h-full w-82 flex-col gap-2.5 overflow-y-auto pl-0.5">
              <div className="studio-panel rounded-lg p-3.5">
                <div className="flex items-center justify-between border-b border-slate-300/40 pb-2 dark:border-slate-800/80">
                  <span className="font-mono-tabular flex items-center gap-1.5 text-[11px] font-bold tracking-[0.12em] text-blue-700 dark:text-cyan-300">
                    <Activity className="h-3.5 w-3.5" />
                    PIXEL &amp; SPECTRAL INSPECTOR
                  </span>
                  <span className="font-mono-tabular text-[10px] font-bold text-emerald-600 dark:text-amber-300">
                    LIVE
                  </span>
                </div>

                <div className="mt-2.5">
                  <div className="font-mono-tabular text-[10px] opacity-65">
                    DETECTED LAND COVER
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold">{pixelSample.lulcName}</span>
                    {pixelSample.isShadow && (
                      <span className="font-mono-tabular rounded bg-slate-500/20 px-1.5 py-0.5 text-[9px] font-bold text-slate-600 dark:text-slate-300">
                        CAST SHADOW MASKED
                      </span>
                    )}
                  </div>
                  <div className="font-mono-tabular mt-0.5 text-[10px] opacity-80">
                    {pixelGeo.wgs84}
                  </div>
                  <div className="font-mono-tabular mt-0.5 text-[10px] font-semibold text-blue-700 dark:text-sky-300">
                    UTM: {pixelGeo.utm.formatted}
                  </div>
                </div>

                <div className="font-mono-tabular mt-2.5 grid grid-cols-2 gap-1.5 text-[11px]">
                  <div className="studio-subcard rounded-md p-2">
                    <div className="text-[9px] opacity-65">NDVI</div>
                    <div
                      className={`font-bold ${
                        pixelSample.ndvi > 0.25 ? 'text-emerald-700 dark:text-emerald-300' : ''
                      }`}
                    >
                      {pixelSample.ndvi >= 0 ? '+' : ''}
                      {pixelSample.ndvi.toFixed(3)}
                    </div>
                  </div>
                  <div className="studio-subcard rounded-md p-2">
                    <div className="flex items-center justify-between text-[9px] opacity-65">
                      <span>NDWI / MNDWI</span>
                      <span>{pixelSample.ndwi > 0.05 ? 'WATER' : 'DRY'}</span>
                    </div>
                    <div
                      className={`font-bold ${
                        pixelSample.ndwi > 0.05 ? 'text-blue-700 dark:text-sky-300' : ''
                      }`}
                    >
                      {pixelSample.ndwi >= 0 ? '+' : ''}
                      {pixelSample.ndwi.toFixed(3)}
                    </div>
                  </div>
                  <div className="studio-subcard rounded-md p-2">
                    <div className="text-[9px] opacity-65">THERMAL LST</div>
                    <div
                      className={`font-bold ${
                        pixelSample.lstC > 40
                          ? 'text-rose-600 dark:text-rose-300'
                          : 'text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {pixelSample.lstC.toFixed(1)} °C
                    </div>
                  </div>
                  <div className="studio-subcard rounded-md p-2">
                    <div className="text-[9px] opacity-65">SAR VV / ELEV</div>
                    <div className="font-bold text-teal-700 dark:text-cyan-200">
                      {pixelSample.sarDb.toFixed(1)} dB | {pixelSample.elevM.toFixed(0)}m
                    </div>
                  </div>
                </div>

                {/* Live 7-Band Spectral Reflectance Curve */}
                <div className="mt-3 border-t border-slate-300/40 pt-2.5 dark:border-slate-800/80">
                  <div className="font-mono-tabular mb-1.5 flex items-center justify-between text-[10px]">
                    <span className="font-semibold">SPECTRAL SIGNATURE (0.49–2.19 µm)</span>
                    <span className="opacity-65">REFL %</span>
                  </div>

                  <svg
                    viewBox="0 0 280 128"
                    className={`h-36 w-full rounded border ${
                      isDay
                        ? 'border-slate-300 bg-slate-900'
                        : 'border-slate-800 bg-[#040812]'
                    }`}
                  >
                    {[0, 0.2, 0.4, 0.6].map((r) => {
                      const y = 108 - (r / 0.6) * 94;
                      return (
                        <g key={r}>
                          <line
                            x1={26}
                            x2={272}
                            y1={y}
                            y2={y}
                            stroke="rgba(100,116,139,0.38)"
                            strokeDasharray="2 2"
                          />
                          <text
                            x={4}
                            y={y + 3}
                            fill="#94a3b8"
                            fontSize="8"
                            fontFamily="JetBrains Mono"
                          >
                            {Math.round(r * 100)}
                          </text>
                        </g>
                      );
                    })}

                    <polyline
                      fill="none"
                      stroke="rgba(52,211,153,0.45)"
                      strokeWidth="1.2"
                      strokeDasharray="3 3"
                      points={buildCurvePath(REFERENCE_CURVES[1])}
                    />
                    <polyline
                      fill="none"
                      stroke="rgba(56,189,248,0.45)"
                      strokeWidth="1.2"
                      strokeDasharray="3 3"
                      points={buildCurvePath(REFERENCE_CURVES[0])}
                    />

                    <polyline
                      fill="none"
                      stroke="#fbbf24"
                      strokeWidth="2.2"
                      points={buildCurvePath(pixelSample.bands10)}
                    />
                    {pixelSample.bands10.map((r, i) => {
                      const x = 28 + (i / Math.max(1, pixelSample.bands10.length - 1)) * 240;
                      const y = 108 - (Math.min(0.6, r) / 0.6) * 94;
                      return <circle key={i} cx={x} cy={y} r={2.6} fill="#fde047" />;
                    })}

                    {SPECTRAL_WAVELENGTHS.map((w, i) => {
                      const x = 28 + (i / Math.max(1, SPECTRAL_WAVELENGTHS.length - 1)) * 240;
                      return (
                        <text
                          key={w.band}
                          x={x}
                          y={122}
                          textAnchor="middle"
                          fill="#cbd5e1"
                          fontSize="6.8"
                          fontFamily="JetBrains Mono"
                        >
                          {w.band}
                        </text>
                      );
                    })}
                  </svg>

                  <div className="font-mono-tabular mt-1 flex items-center justify-between text-[9px] opacity-80">
                    <span className="font-bold text-amber-600 dark:text-amber-300">― ACTIVE PIXEL</span>
                    <span className="text-emerald-700 dark:text-emerald-400">-- REF CROPS</span>
                    <span className="text-blue-700 dark:text-sky-400">-- REF WATER</span>
                  </div>
                </div>

                {/* Scientific NDVI & NDWI Scale Bars */}
                <div className="mt-2.5 space-y-2 border-t border-slate-300/40 pt-2 dark:border-slate-800/80">
                  <div>
                    <div className="font-mono-tabular mb-1 flex justify-between text-[8.5px] opacity-75">
                      <span>WATER (&lt;-0.05)</span>
                      <span>CONCRETE / SOIL (0.0–0.14)</span>
                      <span>CROPS (&gt;0.30)</span>
                    </div>
                    <div
                      className="h-2 w-full rounded-sm"
                      style={{
                        background:
                          'linear-gradient(90deg, #08306b 0%, #737373 25%, #b8a88a 42%, #d9ef8b 62%, #1a9850 85%, #006837 100%)',
                      }}
                    />
                  </div>
                  <div>
                    <div className="font-mono-tabular mb-1 flex justify-between text-[8.5px] opacity-75">
                      <span>DRY LAND / NON-WATER (&lt; 0.0)</span>
                      <span>NDWI / MNDWI</span>
                      <span>OPEN WATER (&gt; +0.05)</span>
                    </div>
                    <div
                      className="h-2 w-full rounded-sm"
                      style={{
                        background:
                          'linear-gradient(90deg, #2b2b2b 0%, #5c5346 58%, #38bdf8 78%, #0284c7 100%)',
                      }}
                    />
                  </div>
                </div>
              </div>
            </aside>
          </div>
        </div>
      )}
    </div>
  );
};
