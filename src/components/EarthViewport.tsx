import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { SatRec } from 'satellite.js';
import { type SatelliteConfig, SATELLITE_FLEET } from '../data/satellites';
import {
  computeOrbitTrack,
  computeSatelliteState,
  computeSunDirection3D,
  geodeticToThree,
  GLOBE_RADIUS,
  type GroundStation,
  type SatelliteState,
  threeToGeodetic,
} from '../lib/orbital';
import {
  createAtmosphereMaterial,
  createEarthMaterial,
  type VisionMode,
} from '../lib/earthShaders';
import {
  createProceduralEarthTextures,
  loadNasaTextures,
} from '../lib/proceduralEarth';

export interface EarthViewportProps {
  satRecsRef: React.MutableRefObject<Map<string, SatRec>>;
  selectedSatId: string;
  onSelectSat: (id: string) => void;
  groundStation: GroundStation;
  domainExtentKm: number;
  externalFocusKey?: string;
  onMoveGroundStation: (latDeg: number, lonDeg: number) => void;
  onDiveToDigitalTwin: () => void;
  diveRequest: number;
  timeMultiplier: number;
  chaseCamLocked: boolean;
  visionMode: VisionMode;
  onTelemetryTick: (
    simTime: Date,
    states: Map<string, SatelliteState>
  ) => void;
}

/**
 * Builds a detailed 3D gold-foil & solar-array spacecraft mesh for each satellite.
 */
function buildSatelliteModel(sat: SatelliteConfig): THREE.Group {
  const group = new THREE.Group();
  const isSar = sat.sensorType === 'SAR';
  const isIss = sat.id === 'iss';

  // Gold Kapton MLI main bus
  const busGeo = new THREE.CylinderGeometry(0.11, 0.12, isIss ? 0.42 : 0.28, 8);
  const busMat = new THREE.MeshStandardMaterial({
    color: isIss ? '#cbd5e1' : '#d49b35',
    metalness: 0.85,
    roughness: 0.28,
  });
  const bus = new THREE.Mesh(busGeo, busMat);
  bus.rotation.x = Math.PI / 2;
  group.add(bus);

  // Titanium instrument nose / nadir deck
  const headGeo = new THREE.BoxGeometry(0.16, 0.16, 0.12);
  const headMat = new THREE.MeshStandardMaterial({
    color: '#64748b',
    metalness: 0.88,
    roughness: 0.25,
  });
  const head = new THREE.Mesh(headGeo, headMat);
  head.position.set(0, -0.06, 0.18);
  group.add(head);

  // Dual photovoltaic solar arrays
  const wingSpan = isIss ? 0.95 : 0.65;
  const wingMat = new THREE.MeshStandardMaterial({
    color: '#0f2854',
    emissive: '#1e3a8a',
    emissiveIntensity: 0.35,
    metalness: 0.65,
    roughness: 0.2,
  });
  [-1, 1].forEach((side) => {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(wingSpan, 0.015, 0.22), wingMat);
    wing.position.set(side * (wingSpan / 2 + 0.12), 0, 0);
    group.add(wing);
  });

  // SAR deployable radar planar array wing for Sentinel-1A
  if (isSar) {
    const sarArray = new THREE.Mesh(
      new THREE.BoxGeometry(0.58, 0.02, 0.12),
      new THREE.MeshStandardMaterial({
        color: '#475569',
        emissive: '#fb7185',
        emissiveIntensity: 0.35,
        metalness: 0.85,
        roughness: 0.3,
      })
    );
    sarArray.position.set(0.16, -0.11, 0);
    sarArray.rotation.z = -0.45;
    group.add(sarArray);
  }

  // Tracking beacon core sphere (also acts as easy click target)
  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.085, 16, 16),
    new THREE.MeshBasicMaterial({ color: sat.accentHex })
  );
  beacon.position.set(0, 0.13, 0);
  group.add(beacon);

  // Invisible slightly larger raycast hit sphere for effortless clicking
  const hitMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.42, 12, 12),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitMesh.userData.satId = sat.id;
  group.add(hitMesh);

  return group;
}

export const EarthViewport: React.FC<EarthViewportProps> = ({
  satRecsRef,
  selectedSatId,
  onSelectSat,
  groundStation,
  domainExtentKm,
  externalFocusKey,
  onMoveGroundStation,
  onDiveToDigitalTwin,
  diveRequest,
  timeMultiplier,
  chaseCamLocked,
  visionMode,
  onTelemetryTick,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Keep latest props in refs so the single requestAnimationFrame loop reads fresh values
  const propsRef = useRef({
    selectedSatId,
    groundStation,
    domainExtentKm,
    externalFocusKey,
    diveRequest,
    timeMultiplier,
    chaseCamLocked,
    visionMode,
    onSelectSat,
    onMoveGroundStation,
    onDiveToDigitalTwin,
    onTelemetryTick,
  });
  propsRef.current = {
    selectedSatId,
    groundStation,
    domainExtentKm,
    externalFocusKey,
    diveRequest,
    timeMultiplier,
    chaseCamLocked,
    visionMode,
    onSelectSat,
    onMoveGroundStation,
    onDiveToDigitalTwin,
    onTelemetryTick,
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#02050d');

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 400);
    const initStationDir = geodeticToThree(
      propsRef.current.groundStation.latDeg,
      propsRef.current.groundStation.lonDeg,
      0
    ).normalize();
    camera.position.copy(initStationDir).multiplyScalar(25.5);
    camera.position.y += 4.2;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.minDistance = 11.1;
    controls.maxDistance = 65;

    // Space lighting for metallic satellite models
    const ambient = new THREE.AmbientLight('#64748b', 0.6);
    scene.add(ambient);
    const sunLight = new THREE.DirectionalLight('#fff7ed', 2.8);
    scene.add(sunLight);

    // Deep Starfield
    const starCount = 2200;
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const r = 90 + Math.random() * 140;
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      starPositions[i * 3] = r * Math.sin(ph) * Math.cos(th);
      starPositions[i * 3 + 1] = r * Math.sin(ph) * Math.sin(th);
      starPositions[i * 3 + 2] = r * Math.cos(ph);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    const stars = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({ color: '#e2e8f0', size: 0.24, transparent: true, opacity: 0.8 })
    );
    scene.add(stars);

    // Photorealistic Earth Globe + Procedural Fallback + Async NASA Textures
    const procTextures = createProceduralEarthTextures();
    const earthMat = createEarthMaterial(procTextures);
    const earthMesh = new THREE.Mesh(
      new THREE.SphereGeometry(GLOBE_RADIUS, 96, 64),
      earthMat
    );
    scene.add(earthMesh);

    loadNasaTextures((key, tex) => {
      if (key === 'dayMap') earthMat.uniforms.uDayMap.value = tex;
      if (key === 'nightMap') earthMat.uniforms.uNightMap.value = tex;
      if (key === 'bumpMap') earthMat.uniforms.uBumpMap.value = tex;
      if (key === 'waterMap') earthMat.uniforms.uWaterMap.value = tex;
    });

    // Atmospheric Fresnel Rim Halo
    const atmoMat = createAtmosphereMaterial();
    const atmoMesh = new THREE.Mesh(
      new THREE.SphereGeometry(GLOBE_RADIUS * 1.032, 72, 48),
      atmoMat
    );
    scene.add(atmoMesh);

    // Spacecraft Meshes & Orbit Track Lines
    const satMeshes = new Map<string, THREE.Group>();
    const orbitPastLines = new Map<string, THREE.Line>();
    const orbitFutureLines = new Map<string, THREE.Line>();
    const satHitTargets: THREE.Object3D[] = [];

    SATELLITE_FLEET.forEach((sat) => {
      const model = buildSatelliteModel(sat);
      scene.add(model);
      satMeshes.set(sat.id, model);
      model.traverse((obj) => {
        if (obj.userData.satId) satHitTargets.push(obj);
      });

      const pastLine = new THREE.Line(
        new THREE.BufferGeometry(),
        new THREE.LineBasicMaterial({
          color: sat.accentHex,
          transparent: true,
          opacity: 0.25,
        })
      );
      const futureLine = new THREE.Line(
        new THREE.BufferGeometry(),
        new THREE.LineBasicMaterial({
          color: sat.accentHex,
          transparent: true,
          opacity: 0.65,
        })
      );
      scene.add(pastLine);
      scene.add(futureLine);
      orbitPastLines.set(sat.id, pastLine);
      orbitFutureLines.set(sat.id, futureLine);
    });

    // Sensor Swath Group (Optical Nadir vs SAR Off-Nadir Wavefronts)
    const swathGroup = new THREE.Group();
    scene.add(swathGroup);

    const opticalConeGeo = new THREE.ConeGeometry(1, 1, 4, 1, true);
    opticalConeGeo.translate(0, -0.5, 0);
    opticalConeGeo.rotateX(Math.PI / 2); // cone tip at 0, points along +Z
    const opticalConeMat = new THREE.MeshBasicMaterial({
      color: '#10b981',
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const opticalCone = new THREE.Mesh(opticalConeGeo, opticalConeMat);
    swathGroup.add(opticalCone);

    const opticalFootprint = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.34, 4),
      new THREE.MeshBasicMaterial({
        color: '#34d399',
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    swathGroup.add(opticalFootprint);

    // SAR Angled Microwave Cone & Concentric Wavefront Rings
    const sarConeGeo = new THREE.ConeGeometry(0.85, 1, 32, 1, true);
    sarConeGeo.translate(0, -0.5, 0);
    sarConeGeo.rotateX(Math.PI / 2);
    const sarConeMat = new THREE.MeshBasicMaterial({
      color: '#fb7185',
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sarCone = new THREE.Mesh(sarConeGeo, sarConeMat);
    swathGroup.add(sarCone);

    const sarWaves: THREE.Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.18, 0.26, 36),
        new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? '#f59e0b' : '#fb7185',
          transparent: true,
          opacity: 0.7,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      swathGroup.add(ring);
      sarWaves.push(ring);
    }

    // Active Acquisition Swath Footprint Polygon on Earth surface
    const swathFootprintPoly = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(),
        new THREE.Vector3(),
        new THREE.Vector3(),
        new THREE.Vector3(),
      ]),
      new THREE.LineBasicMaterial({
        color: '#34d399',
        transparent: true,
        opacity: 0.88,
      })
    );
    swathGroup.add(swathFootprintPoly);

    // Ground Station Beacon Group (Glowing Pin + Radial Stem + Reticle)
    const stationGroup = new THREE.Group();
    scene.add(stationGroup);
    const stationCore = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 16, 16),
      new THREE.MeshBasicMaterial({ color: '#10b981' })
    );
    stationGroup.add(stationCore);
    const stationStem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, 0.72, 8),
      new THREE.MeshBasicMaterial({ color: '#38bdf8' })
    );
    stationStem.position.set(0, 0.36, 0);
    stationGroup.add(stationStem);
    const stationHead = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.13, 0),
      new THREE.MeshBasicMaterial({ color: '#34d399' })
    );
    stationHead.position.set(0, 0.76, 0);
    stationGroup.add(stationHead);
    const stationHitMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.55, 12, 12),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    stationGroup.add(stationHitMesh);
    const stationPulseRing = new THREE.Mesh(
      new THREE.RingGeometry(0.15, 0.24, 32),
      new THREE.MeshBasicMaterial({
        color: '#34d399',
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    stationGroup.add(stationPulseRing);

    // Dynamic AOI Bounding Box around active ground target (reflects domainExtentKm)
    const aoiBoxLine = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(),
        new THREE.Vector3(),
        new THREE.Vector3(),
        new THREE.Vector3(),
      ]),
      new THREE.LineBasicMaterial({
        color: '#34d399',
        transparent: true,
        opacity: 0.92,
      })
    );
    scene.add(aoiBoxLine);

    // Active Ground Station LOS Laser Link Lines
    const losLines = new Map<string, THREE.Line>();
    SATELLITE_FLEET.forEach((sat) => {
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(),
        new THREE.Vector3(),
      ]);
      const line = new THREE.Line(
        geo,
        new THREE.LineBasicMaterial({
          color: '#38bdf8',
          transparent: true,
          opacity: 0.85,
        })
      );
      line.visible = false;
      scene.add(line);
      losLines.set(sat.id, line);
    });

    // Raycasting for Click-on-Satellite & Click-Anywhere-on-Globe Ground Station relocation
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (dist > 5) return; // Ignore orbit drag

      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(pointer, camera);

      // Priority 1: Satellite click
      const satHits = raycaster.intersectObjects(satHitTargets, false);
      if (satHits.length > 0) {
        const sid = satHits[0].object.userData.satId as string;
        if (sid) {
          propsRef.current.onSelectSat(sid);
          return;
        }
      }

      // Priority 2: Globe surface click -> relocate ground station
      const globeHits = raycaster.intersectObject(earthMesh, false);
      if (globeHits.length > 0) {
        const pt = globeHits[0].point;
        const { latDeg, lonDeg } = threeToGeodetic(pt);
        propsRef.current.onMoveGroundStation(latDeg, lonDeg);
      }
    };

    let lastDiveReq = propsRef.current.diveRequest;
    let lastExternalFocusKey = propsRef.current.externalFocusKey ?? '';
    let focusGlobeActive = false;
    const focusGlobeCamPos = new THREE.Vector3();
    let diveActive = false;
    let diveStartPerf = 0;

    const onDoubleClick = (e: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const stationHits = raycaster.intersectObject(stationHitMesh, false);
      if (stationHits.length > 0) {
        diveActive = true;
        diveStartPerf = performance.now();
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('dblclick', onDoubleClick);

    // Simulation Clock & Frame Loop
    let simTimeMs = Date.now();
    let lastPerfMs = performance.now();
    let lastOrbitRefreshMs = 0;
    let lastUiTickMs = 0;
    let wasChaseLocked = false;
    let returningToGlobal = false;
    const globalReturnCamPos = new THREE.Vector3(16.5, 9.5, 18.5);

    const _upVec = new THREE.Vector3(0, 1, 0);
    const _quat = new THREE.Quaternion();
    const _desiredCamPos = new THREE.Vector3();
    const _desiredTarget = new THREE.Vector3();

    let animId = 0;

    const animate = () => {
      animId = requestAnimationFrame(animate);
      const nowPerf = performance.now();
      const dtSec = Math.min(0.1, (nowPerf - lastPerfMs) / 1000);
      lastPerfMs = nowPerf;

      const {
        selectedSatId: curSatId,
        groundStation: curStation,
        timeMultiplier: mult,
        chaseCamLocked: isChase,
        visionMode: vMode,
        onTelemetryTick: emitTelemetry,
      } = propsRef.current;

      simTimeMs += dtSec * 1000 * mult;
      const simDate = new Date(simTimeMs);

      // Update Sun & Vision Mode uniforms
      const sunDir = computeSunDirection3D(simDate);
      sunLight.position.copy(sunDir).multiplyScalar(50);
      earthMat.uniforms.uSunDir.value.copy(sunDir);
      earthMat.uniforms.uTime.value = nowPerf / 1000;
      earthMat.uniforms.uVisionMode.value =
        vMode === 'TRUE_COLOR' ? 0 : vMode === 'NIGHT_VISION' ? 1 : 2;
      atmoMat.uniforms.uSunDir.value.copy(sunDir);
      atmoMat.uniforms.uVisionMode.value = earthMat.uniforms.uVisionMode.value;

      // Ground Station Beacon Placement & Pulse
      const stationPos = geodeticToThree(curStation.latDeg, curStation.lonDeg, 0.03);
      const stationNormal = stationPos.clone().normalize();
      stationGroup.position.copy(stationPos);
      _quat.setFromUnitVectors(new THREE.Vector3(0, 1, 0), stationNormal);
      stationGroup.quaternion.copy(_quat);
      stationPulseRing.rotation.x = -Math.PI / 2;
      const pulsePhase = (nowPerf / 1000) % 1.4;
      const pNorm = pulsePhase / 1.4;
      stationPulseRing.scale.setScalar(1 + pNorm * 3.0);
      (stationPulseRing.material as THREE.MeshBasicMaterial).opacity = (1 - pNorm) * 0.9;
      stationHead.rotation.y = (nowPerf / 1000) * 2.1;

      // Update dynamic AOI Bounding Box around target site based on domainExtentKm
      const extKm = propsRef.current.domainExtentKm;
      const latRad = (curStation.latDeg * Math.PI) / 180;
      const dLat = (extKm / 2 / 111.32);
      const dLon = (extKm / 2 / (111.32 * Math.max(0.2, Math.cos(latRad))));
      const aoiPts = [
        geodeticToThree(curStation.latDeg - dLat, curStation.lonDeg - dLon, 18),
        geodeticToThree(curStation.latDeg - dLat, curStation.lonDeg + dLon, 18),
        geodeticToThree(curStation.latDeg + dLat, curStation.lonDeg + dLon, 18),
        geodeticToThree(curStation.latDeg + dLat, curStation.lonDeg - dLon, 18),
      ];
      aoiBoxLine.geometry.setFromPoints(aoiPts);

      // Propagate all satellites
      const stateMap = new Map<string, SatelliteState>();
      const refreshOrbits =
        nowPerf - lastOrbitRefreshMs > (mult >= 60 ? 350 : 1800) ||
        lastOrbitRefreshMs === 0;
      if (refreshOrbits) lastOrbitRefreshMs = nowPerf;

      SATELLITE_FLEET.forEach((sat) => {
        const satrec = satRecsRef.current.get(sat.id);
        const mesh = satMeshes.get(sat.id);
        if (!satrec || !mesh) return;

        const st = computeSatelliteState(satrec, simDate, curStation);
        if (!st) return;
        stateMap.set(sat.id, st);

        const isSelected = sat.id === curSatId;
        mesh.position.copy(st.position3D);
        // Orient spacecraft along velocity forward and radial nadir
        const nadirDir = st.nadir3D.clone().sub(st.position3D).normalize();
        const fwd = st.velocityDir3D.clone();
        const right = new THREE.Vector3().crossVectors(fwd, nadirDir).normalize();
        const orthoUp = new THREE.Vector3().crossVectors(nadirDir, fwd).normalize();
        const basis = new THREE.Matrix4().makeBasis(right, orthoUp, fwd);
        mesh.quaternion.setFromRotationMatrix(basis);
        mesh.scale.setScalar(isSelected ? 1.45 : 0.95);

        // Update past/future orbit lines
        const pastLine = orbitPastLines.get(sat.id)!;
        const futureLine = orbitFutureLines.get(sat.id)!;
        if (refreshOrbits) {
          const track = computeOrbitTrack(
            satrec,
            simDate,
            sat.sensorType === 'COMMS'
          );
          pastLine.geometry.setFromPoints(track.past);
          futureLine.geometry.setFromPoints(track.future);
        }
        (pastLine.material as THREE.LineBasicMaterial).opacity = isSelected ? 0.42 : 0.1;
        (futureLine.material as THREE.LineBasicMaterial).opacity = isSelected ? 0.88 : 0.16;

        // Ground Station Line-of-Sight Laser Link
        const losLine = losLines.get(sat.id)!;
        if (st.isVisibleFromGround && (isSelected || sat.sensorType !== 'COMMS')) {
          losLine.visible = true;
          losLine.geometry.setFromPoints([stationPos, st.position3D]);
          const lmat = losLine.material as THREE.LineBasicMaterial;
          lmat.color.set(isSelected ? '#38bdf8' : '#10b981');
          lmat.opacity = isSelected ? 0.92 : 0.35;
        } else {
          losLine.visible = false;
        }
      });

      // Live Sensor Swath Projection for Selected Satellite
      const selSat = SATELLITE_FLEET.find((s) => s.id === curSatId);
      const selState = stateMap.get(curSatId);
      if (selSat && selState) {
        swathGroup.visible = true;
        const isSar = selSat.sensorType === 'SAR';
        opticalCone.visible = !isSar;
        opticalFootprint.visible = !isSar;
        sarCone.visible = isSar;
        sarWaves.forEach((w) => (w.visible = isSar));

        const satPos = selState.position3D;
        const nadirNorm = selState.nadir3D.clone().normalize();
        const rightAxis = new THREE.Vector3()
          .crossVectors(selState.velocityDir3D, nadirNorm)
          .normalize();

        if (!isSar) {
          // Nadir Optical Multispectral Cone & Footprint
          const dist = satPos.distanceTo(selState.nadir3D);
          const footprintRad = Math.min(1.6, Math.max(0.28, (selSat.swathWidthKm / 6371) * GLOBE_RADIUS * 1.1));
          opticalCone.position.copy(satPos);
          opticalCone.lookAt(selState.nadir3D);
          opticalCone.scale.set(footprintRad, footprintRad, dist);

          opticalFootprint.position.copy(nadirNorm).multiplyScalar(GLOBE_RADIUS + 0.035);
          opticalFootprint.lookAt(
            opticalFootprint.position.clone().add(nadirNorm)
          );
          opticalFootprint.scale.setScalar(footprintRad * 2.2);
          opticalFootprint.rotateZ(dtSec * 0.4);
        } else {
          // Off-nadir SAR Microwave Swath Cone + Animated Wavefronts
          const offsetAngle = (selSat.offNadirDeg * Math.PI) / 180;
          const lookPointOnSphere = nadirNorm
            .clone()
            .addScaledVector(rightAxis, Math.tan(offsetAngle) * (selState.altKm / 6371) * 1.15)
            .normalize()
            .multiplyScalar(GLOBE_RADIUS + 0.03);

          const dist = satPos.distanceTo(lookPointOnSphere);
          sarCone.position.copy(satPos);
          sarCone.lookAt(lookPointOnSphere);
          sarCone.scale.set(0.72, 0.72, dist);

          const beamDir = lookPointOnSphere.clone().sub(satPos).normalize();
          sarWaves.forEach((ring, idx) => {
            const wPhase = ((nowPerf / 1000) * 1.15 + idx * 0.25) % 1;
            const along = satPos.clone().addScaledVector(beamDir, dist * wPhase);
            ring.position.copy(along);
            ring.lookAt(lookPointOnSphere);
            ring.scale.setScalar(0.35 + wPhase * 2.6);
            (ring.material as THREE.MeshBasicMaterial).opacity =
              Math.sin(wPhase * Math.PI) * 0.82;
          });
        }

        // Project Acquisition Swath Footprint Polygon flush onto Earth surface
        const swathHalfArc = Math.min(0.16, Math.max(0.025, (selSat.swathWidthKm / 2 / 6371)));
        const alongHalfArc = swathHalfArc * 0.65;
        const centerDir = isSar
          ? nadirNorm
              .clone()
              .addScaledVector(
                rightAxis,
                Math.tan((selSat.offNadirDeg * Math.PI) / 180) * (selState.altKm / 6371) * 1.15
              )
              .normalize()
          : nadirNorm;
        const fwdTangent = selState.velocityDir3D.clone();
        const rightTangent = new THREE.Vector3().crossVectors(fwdTangent, centerDir).normalize();
        const corners = [
          centerDir.clone().addScaledVector(fwdTangent, alongHalfArc).addScaledVector(rightTangent, swathHalfArc),
          centerDir.clone().addScaledVector(fwdTangent, alongHalfArc).addScaledVector(rightTangent, -swathHalfArc),
          centerDir.clone().addScaledVector(fwdTangent, -alongHalfArc).addScaledVector(rightTangent, -swathHalfArc),
          centerDir.clone().addScaledVector(fwdTangent, -alongHalfArc).addScaledVector(rightTangent, swathHalfArc),
        ].map((c) => c.normalize().multiplyScalar(GLOBE_RADIUS + 0.045));
        swathFootprintPoly.geometry.setFromPoints(corners);
        (swathFootprintPoly.material as THREE.LineBasicMaterial).color.set(
          isSar ? '#fb7185' : '#34d399'
        );
      } else {
        swathGroup.visible = false;
      }

      // Check external dive trigger ("DIVE TO LOCAL 3D DIGITAL TWIN ->")
      if (propsRef.current.diveRequest !== lastDiveReq) {
        lastDiveReq = propsRef.current.diveRequest;
        diveActive = true;
        diveStartPerf = nowPerf;
      }

      // Check external target update (from Stage 05 / Global Search / Bookmarks) -> smoothly rotate globe to face pin
      const curFocusKey = propsRef.current.externalFocusKey ?? '';
      if (curFocusKey && curFocusKey !== lastExternalFocusKey) {
        lastExternalFocusKey = curFocusKey;
        const focusDir = geodeticToThree(curStation.latDeg, curStation.lonDeg, 0).normalize();
        const camDist = Math.max(18, Math.min(34, camera.position.length() || 25.5));
        focusGlobeCamPos.copy(focusDir).multiplyScalar(camDist);
        focusGlobeCamPos.y += 2.6;
        focusGlobeActive = true;
      }

      // Smooth Camera Mode Transitions (Dive -> Digital Twin | Focus Pin | Chase-Cam | Global View)
      if (diveActive) {
        focusGlobeActive = false;
        const diveElapsed = (nowPerf - diveStartPerf) / 720;
        const diveTargetCam = stationPos.clone().normalize().multiplyScalar(GLOBE_RADIUS + 1.1);
        camera.position.lerp(diveTargetCam, 0.14);
        controls.target.lerp(stationPos, 0.22);
        controls.minDistance = 0.5;
        if (diveElapsed >= 1.0) {
          diveActive = false;
          propsRef.current.onDiveToDigitalTwin();
        }
      } else if (focusGlobeActive && !isChase) {
        camera.position.lerp(focusGlobeCamPos, 0.09);
        controls.target.lerp(new THREE.Vector3(0, 0, 0), 0.12);
        controls.minDistance = 11.1;
        if (camera.position.distanceTo(focusGlobeCamPos) < 0.35) {
          focusGlobeActive = false;
        }
      } else if (isChase && selState) {
        wasChaseLocked = true;
        returningToGlobal = false;
        const radial = selState.position3D.clone().normalize();
        const backOffset = selState.velocityDir3D.clone().multiplyScalar(-1.85);
        const upOffset = radial.clone().multiplyScalar(0.75);
        _desiredCamPos.copy(selState.position3D).add(backOffset).add(upOffset);
        _desiredTarget.copy(selState.position3D).addScaledVector(selState.velocityDir3D, 1.4).addScaledVector(radial, -0.45);

        camera.position.lerp(_desiredCamPos, 0.075);
        controls.target.lerp(_desiredTarget, 0.1);
        controls.minDistance = 0.6;
      } else {
        if (wasChaseLocked) {
          wasChaseLocked = false;
          returningToGlobal = true;
          controls.minDistance = 11.1;
          if (selState) {
            globalReturnCamPos
              .copy(selState.position3D)
              .normalize()
              .multiplyScalar(25.5);
          }
        }
        if (returningToGlobal) {
          camera.position.lerp(globalReturnCamPos, 0.07);
          controls.target.lerp(new THREE.Vector3(0, 0, 0), 0.09);
          if (camera.position.distanceTo(globalReturnCamPos) < 0.35) {
            returningToGlobal = false;
          }
        }
      }

      controls.update();
      renderer.render(scene, camera);

      // Throttle React HUD telemetry state updates (~15 Hz) so React stays buttery smooth
      if (nowPerf - lastUiTickMs > 65) {
        lastUiTickMs = nowPerf;
        emitTelemetry(simDate, stateMap);
      }
      void _upVec;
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
      renderer.domElement.removeEventListener('dblclick', onDoubleClick);
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [satRecsRef]);

  return (
    <div
      ref={containerRef}
      className="absolute inset-0 w-full h-full cursor-crosshair"
    />
  );
};
