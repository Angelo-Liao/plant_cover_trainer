import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  ArrowDownToDot,
  Compass,
  Eye,
  Grid3X3,
  RotateCcw,
  Wind,
} from 'lucide-react';
import type { TranslationDictionary } from '../i18n/translations';
import type {
  CameraPreset,
  DisplayMode,
  GeneratedQuadratScene,
} from '../types/plant';
import { PLANT_MORPHOLOGY_LIBRARY } from '../engine/morphologyLibrary';
import { createProceduralTextures } from '../engine/proceduralTextures';
import {
  createSpeciesMaterialSet,
  type SpeciesMaterialSet,
  type WindUniforms,
} from '../engine/windMaterial';

interface QuadratViewportProps {
  sceneData: GeneratedQuadratScene | null;
  displayMode: DisplayMode;
  onDisplayModeChange: (mode: DisplayMode) => void;
  breezeEnabled: boolean;
  onBreezeToggle: () => void;
  isSubmitted: boolean;
  showGrid10x10: boolean;
  onToggleGrid10x10: () => void;
  isolatedSpeciesIndex: number | null;
  t: TranslationDictionary;
}

interface SpeciesMeshBinding {
  index: number;
  leafMesh: THREE.Mesh;
  stemMesh: THREE.Mesh | null;
  materials: SpeciesMaterialSet;
}

const CAMERA_PRESETS: Record<
  CameraPreset,
  { pos: THREE.Vector3; target: THREE.Vector3 }
> = {
  oblique: {
    pos: new THREE.Vector3(0.0, 1.08, 1.02),
    target: new THREE.Vector3(0, 0.04, 0),
  },
  topDown: {
    pos: new THREE.Vector3(0.0, 1.56, 0.002),
    target: new THREE.Vector3(0, 0.0, 0),
  },
  lowAngle: {
    pos: new THREE.Vector3(0.88, 0.34, 0.88),
    target: new THREE.Vector3(0, 0.09, 0),
  },
  reset: {
    pos: new THREE.Vector3(0.0, 1.08, 1.02),
    target: new THREE.Vector3(0, 0.04, 0),
  },
};

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

/**
 * Builds the physical 1.00 x 1.00 m ecological survey quadrat frame (white PVC tubes
 * with 10 cm dark decimeter graduation collars) sitting flush on the ground.
 * Inner edge strictly encloses [-0.50, +0.50] x [-0.50, +0.50] m.
 */
function buildQuadratFrameGroup(): {
  group: THREE.Group;
  railMat: THREE.MeshStandardMaterial;
  tickMat: THREE.MeshStandardMaterial;
  dispose: () => void;
} {
  const group = new THREE.Group();
  const radius = 0.009;
  const halfInner = 0.5;
  const centerOffset = halfInner + radius;
  const railLength = 1.0 + radius * 4;

  const railMat = new THREE.MeshStandardMaterial({
    color: 0xf4f2ec,
    roughness: 0.42,
    metalness: 0.05,
  });
  const tickMat = new THREE.MeshStandardMaterial({
    color: 0x2c3630,
    roughness: 0.55,
    metalness: 0.05,
  });

  const disposables: THREE.BufferGeometry[] = [];

  // 4 outer PVC rails
  const railGeoX = new THREE.CylinderGeometry(radius, radius, railLength, 12);
  railGeoX.rotateZ(Math.PI / 2);
  const railGeoZ = new THREE.CylinderGeometry(radius, radius, railLength, 12);
  railGeoZ.rotateX(Math.PI / 2);
  disposables.push(railGeoX, railGeoZ);

  const north = new THREE.Mesh(railGeoX, railMat);
  north.position.set(0, radius, -centerOffset);
  north.castShadow = true;
  north.receiveShadow = true;

  const south = new THREE.Mesh(railGeoX, railMat);
  south.position.set(0, radius, centerOffset);
  south.castShadow = true;
  south.receiveShadow = true;

  const west = new THREE.Mesh(railGeoZ, railMat);
  west.position.set(-centerOffset, radius, 0);
  west.castShadow = true;
  west.receiveShadow = true;

  const east = new THREE.Mesh(railGeoZ, railMat);
  east.position.set(centerOffset, radius, 0);
  east.castShadow = true;
  east.receiveShadow = true;

  group.add(north, south, west, east);

  // Corner L-elbows
  const cornerGeo = new THREE.SphereGeometry(radius * 1.18, 12, 10);
  disposables.push(cornerGeo);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const c = new THREE.Mesh(cornerGeo, tickMat);
      c.position.set(sx * centerOffset, radius, sz * centerOffset);
      group.add(c);
    }
  }

  // 10 cm graduation bands along each rail (9 interior marks per side)
  const tickGeoX = new THREE.CylinderGeometry(radius * 1.06, radius * 1.06, 0.005, 10);
  tickGeoX.rotateZ(Math.PI / 2);
  const tickGeoZ = new THREE.CylinderGeometry(radius * 1.06, radius * 1.06, 0.005, 10);
  tickGeoZ.rotateX(Math.PI / 2);
  disposables.push(tickGeoX, tickGeoZ);

  for (let i = 1; i <= 9; i++) {
    const p = -0.5 + i * 0.1;
    for (const sz of [-1, 1]) {
      const m = new THREE.Mesh(tickGeoX, tickMat);
      m.position.set(p, radius, sz * centerOffset);
      group.add(m);
    }
    for (const sx of [-1, 1]) {
      const m = new THREE.Mesh(tickGeoZ, tickMat);
      m.position.set(sx * centerOffset, radius, p);
      group.add(m);
    }
  }

  return {
    group,
    railMat,
    tickMat,
    dispose: () => {
      for (const g of disposables) g.dispose();
      railMat.dispose();
      tickMat.dispose();
    },
  };
}

/**
 * Builds the 10 x 10 equal-area grid (each cell = 0.10 x 0.10 m = 1% quadrat area)
 * strictly aligned to [-0.5, 0.5] x [-0.5, 0.5] m.
 */
function buildQuadrat10x10Grid(): {
  lineSegments: THREE.LineSegments;
  material: THREE.LineBasicMaterial;
  dispose: () => void;
} {
  const pts: number[] = [];
  const y = 0.004;
  for (let i = 0; i <= 10; i++) {
    const c = -0.5 + i * 0.1;
    // Lines parallel to Z
    pts.push(c, y, -0.5, c, y, 0.5);
    // Lines parallel to X
    pts.push(-0.5, y, c, 0.5, y, c);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const material = new THREE.LineBasicMaterial({
    color: 0x1c2420,
    transparent: true,
    opacity: 0.62,
    depthTest: true,
  });
  const lineSegments = new THREE.LineSegments(geo, material);
  lineSegments.renderOrder = 5;
  lineSegments.visible = false;

  return {
    lineSegments,
    material,
    dispose: () => {
      geo.dispose();
      material.dispose();
    },
  };
}

export const QuadratViewport: React.FC<QuadratViewportProps> = ({
  sceneData,
  displayMode,
  onDisplayModeChange,
  breezeEnabled,
  onBreezeToggle,
  isSubmitted,
  showGrid10x10,
  onToggleGrid10x10,
  isolatedSpeciesIndex,
  t,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState(false);
  const [activePreset, setActivePreset] = useState<CameraPreset>('oblique');

  // Refs bridging React props to the stable Three.js engine without tearing down the canvas
  const stateRef = useRef({
    displayMode,
    breezeEnabled,
    isSubmitted,
    showGrid10x10,
    isolatedSpeciesIndex,
  });
  stateRef.current = {
    displayMode,
    breezeEnabled,
    isSubmitted,
    showGrid10x10,
    isolatedSpeciesIndex,
  };

  const controllerRef = useRef<{
    applySceneData: (data: GeneratedQuadratScene | null) => void;
    applyVisualState: () => void;
    goToPreset: (preset: CameraPreset) => void;
  } | null>(null);

  // Initialize WebGLRenderer & static world once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setWebglError(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    renderer.setSize(width, height, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const scene = new THREE.Scene();
    const naturalBg = new THREE.Color(0xeaece4);
    const silhouetteBg = new THREE.Color(0xf8f7f3);
    const speciesBg = new THREE.Color(0xeeede8);
    scene.background = naturalBg.clone();
    scene.fog = new THREE.Fog(naturalBg, 4.2, 11.5);

    // Studio/outdoor procedural environment reflections (kept subtle so foliage shadows stay crisp)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.42;
    pmrem.dispose();

    // High-definition sunlit outdoor lighting rig with tight inter-leaf contact shadows
    const keyLight = new THREE.DirectionalLight(0xfff5e0, 2.75);
    keyLight.position.set(1.5, 3.1, 1.25);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(2048, 2048);
      keyLight.shadow.camera.left = -0.68;
      keyLight.shadow.camera.right = 0.68;
      keyLight.shadow.camera.top = 0.68;
      keyLight.shadow.camera.bottom = -0.68;
      keyLight.shadow.camera.near = 0.5;
      keyLight.shadow.camera.far = 6.5;
      keyLight.shadow.bias = -0.00025;
      keyLight.shadow.normalBias = 0.0028;
    }
    scene.add(keyLight);

    const hemiLight = new THREE.HemisphereLight(0xd9ebff, 0x6b5d4c, 0.64);
    scene.add(hemiLight);

    const rimLight = new THREE.DirectionalLight(0xdbeafe, 0.48);
    rimLight.position.set(-1.8, 1.5, -1.6);
    scene.add(rimLight);

    // Procedural textures
    const textures = createProceduralTextures(renderer.capabilities.getMaxAnisotropy());

    // Natural extended field ground fading seamlessly into horizon fog (no floating box)
    const outerGroundGeo = new THREE.CircleGeometry(10.5, 64);
    outerGroundGeo.rotateX(-Math.PI / 2);
    const outerNaturalMat = new THREE.MeshStandardMaterial({
      color: 0xbcb6a6,
      roughness: 0.96,
      metalness: 0.0,
    });
    const outerSilhouetteMat = new THREE.MeshBasicMaterial({ color: 0xf8f7f3 });
    const outerSpeciesMat = new THREE.MeshStandardMaterial({
      color: 0xe3e1d8,
      roughness: 0.95,
      metalness: 0.0,
    });
    const outerGround: THREE.Mesh<THREE.CircleGeometry, THREE.Material> = new THREE.Mesh(
      outerGroundGeo,
      outerNaturalMat,
    );
    outerGround.position.y = -0.004;
    outerGround.receiveShadow = !isSoftwareGl;
    scene.add(outerGround);

    // 1.18 x 1.18 m detailed loamy soil bed inside & slightly around quadrat
    const soilGeo = new THREE.PlaneGeometry(1.18, 1.18);
    soilGeo.rotateX(-Math.PI / 2);
    const soilNaturalMat = new THREE.MeshStandardMaterial({
      map: textures.soilAlbedoMap,
      roughnessMap: textures.soilRoughnessMap,
      roughness: 0.95,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const soilSilhouetteMat = new THREE.MeshBasicMaterial({
      color: 0xf8f7f3,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const soilSpeciesMat = new THREE.MeshStandardMaterial({
      color: 0xd9d6cc,
      roughness: 0.94,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const soilMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.Material> = new THREE.Mesh(
      soilGeo,
      soilNaturalMat,
    );
    soilMesh.position.y = -0.001;
    soilMesh.receiveShadow = !isSoftwareGl;
    scene.add(soilMesh);

    // Physical 1.00 x 1.00 m quadrat PVC frame
    const quadratFrame = buildQuadratFrameGroup();
    scene.add(quadratFrame.group);

    // 10 x 10 equal-area 1% grid (shown in Answer Review when toggled)
    const grid10x10 = buildQuadrat10x10Grid();
    scene.add(grid10x10.lineSegments);

    // Dynamic plant group
    const plantsGroup = new THREE.Group();
    scene.add(plantsGroup);

    // Camera & OrbitControls
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.02, 40);
    camera.position.copy(CAMERA_PRESETS.oblique.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(CAMERA_PRESETS.oblique.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.minDistance = 0.42;
    controls.maxDistance = 3.2;
    controls.maxPolarAngle = Math.PI * 0.475; // Never clip underground
    controls.minPolarAngle = 0.002; // Allow crisp straight-down top view
    controls.panSpeed = 0.7;
    controls.update();

    // Shared wind shader uniforms
    const windUniforms: WindUniforms = {
      uTime: { value: 0 },
      uWindStrength: { value: stateRef.current.breezeEnabled ? 1.0 : 0.0 },
    };

    let speciesBindings: SpeciesMeshBinding[] = [];

    // Smooth camera transition target
    let camTransition: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
    controls.addEventListener('start', () => {
      camTransition = null;
    });

    // Animation loop & software WebGL pacing
    let frameId = 0;
    let isDisposed = false;
    let lastTs = performance.now();
    let renderBusy = false;
    let renderDirty = false;
    let continuousRunning = false;

    const afterDraw = (cb: () => void) => {
      if (isDisposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (isDisposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const st = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (st === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 75);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const shouldKeepLooping = () => {
      const wantWind = stateRef.current.breezeEnabled && !stateRef.current.isSubmitted;
      const windSettling =
        Math.abs(windUniforms.uWindStrength.value - (wantWind ? 1.0 : 0.0)) > 0.004;
      return wantWind || windSettling || camTransition !== null;
    };

    const stepAndRender = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      // Wind damping: smoothly settles to 0.0 rest pose when breeze off or answer submitted
      const targetWind =
        stateRef.current.breezeEnabled && !stateRef.current.isSubmitted ? 1.0 : 0.0;
      windUniforms.uWindStrength.value = THREE.MathUtils.damp(
        windUniforms.uWindStrength.value,
        targetWind,
        7.5,
        dt,
      );
      if (windUniforms.uWindStrength.value > 0.001) {
        windUniforms.uTime.value += dt;
      } else {
        windUniforms.uWindStrength.value = 0.0;
      }

      // Smooth exponential camera preset transition
      if (camTransition) {
        camera.position.x = THREE.MathUtils.damp(
          camera.position.x,
          camTransition.pos.x,
          7.0,
          dt,
        );
        camera.position.y = THREE.MathUtils.damp(
          camera.position.y,
          camTransition.pos.y,
          7.0,
          dt,
        );
        camera.position.z = THREE.MathUtils.damp(
          camera.position.z,
          camTransition.pos.z,
          7.0,
          dt,
        );
        controls.target.x = THREE.MathUtils.damp(
          controls.target.x,
          camTransition.target.x,
          7.0,
          dt,
        );
        controls.target.y = THREE.MathUtils.damp(
          controls.target.y,
          camTransition.target.y,
          7.0,
          dt,
        );
        controls.target.z = THREE.MathUtils.damp(
          controls.target.z,
          camTransition.target.z,
          7.0,
          dt,
        );
        if (
          camera.position.distanceTo(camTransition.pos) < 0.004 &&
          controls.target.distanceTo(camTransition.target) < 0.004
        ) {
          camera.position.copy(camTransition.pos);
          controls.target.copy(camTransition.target);
          camTransition = null;
        }
      }

      controls.update();
      renderer.render(scene, camera);
    };

    const tick = () => {
      if (isDisposed) return;
      stepAndRender(performance.now());
      if (shouldKeepLooping()) {
        continuousRunning = true;
        if (isSoftwareGl) {
          afterDraw(tick);
        } else {
          frameId = requestAnimationFrame(tick);
        }
      } else {
        continuousRunning = false;
      }
    };

    const requestRender = () => {
      if (isDisposed) return;
      if (shouldKeepLooping()) {
        if (!continuousRunning) {
          continuousRunning = true;
          lastTs = performance.now();
          frameId = requestAnimationFrame(tick);
        }
        return;
      }
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (isDisposed) return;
        renderDirty = false;
        stepAndRender(performance.now());
        const done = () => {
          renderBusy = false;
          if (renderDirty && !isDisposed) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    controls.addEventListener('change', requestRender);

    const clearSpeciesMeshes = () => {
      for (const b of speciesBindings) {
        plantsGroup.remove(b.leafMesh);
        if (b.stemMesh) plantsGroup.remove(b.stemMesh);
        b.materials.dispose();
      }
      speciesBindings = [];
    };

    const applyVisualState = () => {
      const { displayMode: mode, showGrid10x10: gridOn, isSubmitted: sub, isolatedSpeciesIndex: solo } =
        stateRef.current;

      // Update backdrop, fog, ground & lighting tone for each display mode
      if (mode === 'natural') {
        scene.background = naturalBg;
        if (scene.fog instanceof THREE.Fog) scene.fog.color.copy(naturalBg);
        outerGround.material = outerNaturalMat;
        soilMesh.material = soilNaturalMat;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        grid10x10.material.color.setHex(0xffffff);
        grid10x10.material.opacity = 0.72;
        quadratFrame.railMat.color.setHex(0xf4f2ec);
      } else if (mode === 'silhouette') {
        scene.background = silhouetteBg;
        if (scene.fog instanceof THREE.Fog) scene.fog.color.copy(silhouetteBg);
        outerGround.material = outerSilhouetteMat;
        soilMesh.material = soilSilhouetteMat;
        renderer.toneMapping = THREE.NoToneMapping;
        grid10x10.material.color.setHex(0x8c8a80);
        grid10x10.material.opacity = 0.55;
        quadratFrame.railMat.color.setHex(0xd6d3c8);
      } else {
        scene.background = speciesBg;
        if (scene.fog instanceof THREE.Fog) scene.fog.color.copy(speciesBg);
        outerGround.material = outerSpeciesMat;
        soilMesh.material = soilSpeciesMat;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        grid10x10.material.color.setHex(0x1c2420);
        grid10x10.material.opacity = 0.52;
        quadratFrame.railMat.color.setHex(0xf4f2ec);
      }

      // Swap materials & species isolation without rebuilding any geometry
      for (const b of speciesBindings) {
        const isVisible = !sub || solo === null || solo === b.index;
        b.leafMesh.visible = isVisible;
        if (b.stemMesh) b.stemMesh.visible = isVisible;

        if (mode === 'natural') {
          b.leafMesh.material = b.materials.naturalLeaf;
          if (b.stemMesh) b.stemMesh.material = b.materials.naturalStem;
        } else if (mode === 'silhouette') {
          b.leafMesh.material = b.materials.silhouette;
          if (b.stemMesh) b.stemMesh.material = b.materials.silhouette;
        } else {
          b.leafMesh.material = b.materials.speciesColor;
          if (b.stemMesh) b.stemMesh.material = b.materials.speciesColorStem;
        }
      }

      grid10x10.lineSegments.visible = sub && gridOn;
      requestRender();
    };

    const applySceneData = (data: GeneratedQuadratScene | null) => {
      clearSpeciesMeshes();
      if (!data) {
        requestRender();
        return;
      }

      for (const sp of data.species) {
        const bp = PLANT_MORPHOLOGY_LIBRARY[sp.prototypeId];
        const leafTex =
          sp.prototypeId === 'graminoid'
            ? textures.grassBladeMap
            : textures.leafVeinMap;
        const mats = createSpeciesMaterialSet(
          leafTex,
          bp.roughness,
          sp.speciesColorHex,
          windUniforms,
        );

        const leafMesh = new THREE.Mesh(sp.leafGeometry, mats.naturalLeaf);
        leafMesh.castShadow = !isSoftwareGl;
        leafMesh.receiveShadow = !isSoftwareGl;
        leafMesh.frustumCulled = false;
        plantsGroup.add(leafMesh);

        let stemMesh: THREE.Mesh | null = null;
        if (sp.stemGeometry) {
          stemMesh = new THREE.Mesh(sp.stemGeometry, mats.naturalStem);
          stemMesh.castShadow = !isSoftwareGl;
          stemMesh.receiveShadow = !isSoftwareGl;
          stemMesh.frustumCulled = false;
          plantsGroup.add(stemMesh);
        }

        speciesBindings.push({
          index: sp.index,
          leafMesh,
          stemMesh,
          materials: mats,
        });
      }

      applyVisualState();
    };

    const goToPreset = (preset: CameraPreset) => {
      const targetPreset = CAMERA_PRESETS[preset];
      camTransition = {
        pos: targetPreset.pos.clone(),
        target: targetPreset.target.clone(),
      };
      requestRender();
    };

    controllerRef.current = {
      applySceneData,
      applyVisualState,
      goToPreset,
    };

    // Mount current scene if already available
    if (sceneData) {
      applySceneData(sceneData);
    } else {
      requestRender();
    }

    // ResizeObserver keeps viewport sharp at any desktop/mobile width
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || isDisposed) return;
      const w = Math.max(1, Math.floor(entry.contentRect.width));
      const h = Math.max(1, Math.floor(entry.contentRect.height));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      requestRender();
    });
    ro.observe(container);

    return () => {
      isDisposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      controls.removeEventListener('change', requestRender);
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      clearSpeciesMeshes();
      quadratFrame.dispose();
      grid10x10.dispose();
      outerGroundGeo.dispose();
      outerNaturalMat.dispose();
      outerSilhouetteMat.dispose();
      outerSpeciesMat.dispose();
      soilGeo.dispose();
      soilNaturalMat.dispose();
      soilSilhouetteMat.dispose();
      soilSpeciesMat.dispose();
      textures.dispose();
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      controllerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync new generated scene data into the persistent WebGL world
  useEffect(() => {
    controllerRef.current?.applySceneData(sceneData);
  }, [sceneData]);

  // Sync display mode, breeze, grid, submission, and species isolation without rebuilding geometry
  useEffect(() => {
    controllerRef.current?.applyVisualState();
  }, [displayMode, breezeEnabled, isSubmitted, showGrid10x10, isolatedSpeciesIndex]);

  const handlePreset = (preset: CameraPreset) => {
    setActivePreset(preset === 'reset' ? 'oblique' : preset);
    controllerRef.current?.goToPreset(preset);
  };

  if (webglError) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#ECEAE2] p-8 text-center">
        <div className="max-w-md border border-[#E0DDD4] bg-white p-6">
          <h3 className="notoserifcjktc_regular text-base font-semibold text-[#1C2420]">
            {t.webglUnavailableTitle}
          </h3>
          <p className="mt-2 text-sm text-[#4D5952]">{t.webglUnavailableDesc}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#EAECE4]">
      {/* Dedicated isolated WebGL canvas mount */}
      <div ref={mountRef} className="h-full w-full cursor-grab active:cursor-grabbing" />

      {/* Minimal top-left scale & rest-pose info */}
      <div className="pointer-events-none absolute top-3.5 left-4 z-10 flex flex-col gap-1">
        <span className="inline-block w-fit rounded-lg border border-white/75 bg-white/76 px-2.5 py-1 text-xs font-medium text-[#1C2420] shadow-[0_4px_14px_-4px_rgba(18,32,24,0.14),inset_0_1px_0_rgba(255,255,255,0.92)] ring-1 ring-[#1C2420]/[0.05] backdrop-blur-lg backdrop-saturate-150">
          {t.quadratScaleLabel}
        </span>
        {isSubmitted && (
          <span className="inline-block w-fit rounded-lg bg-[#2D6A4F]/90 px-2.5 py-1 text-[11px] font-medium text-white shadow-xs backdrop-blur-md">
            {t.restPoseNotice}
          </span>
        )}
      </div>

      {/* Unified bottom ergonomic control dock (Liquid Glass translucent surface) */}
      <div className="pointer-events-none absolute right-3 bottom-3 left-3 z-10 flex justify-center">
        <div className="pointer-events-auto relative flex flex-wrap items-center justify-center gap-2 overflow-hidden rounded-2xl border border-white/75 bg-gradient-to-b from-white/84 via-white/72 to-white/64 px-3 py-2 shadow-[0_10px_30px_-8px_rgba(18,32,24,0.22),0_2px_6px_rgba(18,32,24,0.08),inset_0_1.5px_1px_rgba(255,255,255,0.95),inset_0_-1px_1px_rgba(18,32,24,0.07)] ring-1 ring-[#1C2420]/[0.06] backdrop-blur-xl backdrop-saturate-180">
          {/* Subtle top specular glass glint */}
          <div
            className="pointer-events-none absolute inset-x-4 top-0 h-px bg-gradient-to-r from-transparent via-white to-transparent opacity-90"
            aria-hidden="true"
          />

          {/* Camera presets */}
          <div className="flex items-center gap-1 rounded-xl bg-[#1C2420]/[0.065] p-0.5 shadow-[inset_0_1px_2px_rgba(18,32,24,0.06)]">
            <button
              type="button"
              onClick={() => handlePreset('topDown')}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                activePreset === 'topDown'
                  ? 'bg-white/90 text-[#1C2420] shadow-[0_1px_3px_rgba(18,32,24,0.12),inset_0_1px_0_rgba(255,255,255,0.98)]'
                  : 'text-[#2C3731]/80 hover:bg-white/40 hover:text-[#1C2420]'
              }`}
            >
              <ArrowDownToDot className="h-3.5 w-3.5" />
              {t.cameraTopDown}
            </button>
            <button
              type="button"
              onClick={() => handlePreset('oblique')}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                activePreset === 'oblique'
                  ? 'bg-white/90 text-[#1C2420] shadow-[0_1px_3px_rgba(18,32,24,0.12),inset_0_1px_0_rgba(255,255,255,0.98)]'
                  : 'text-[#2C3731]/80 hover:bg-white/40 hover:text-[#1C2420]'
              }`}
            >
              <Compass className="h-3.5 w-3.5" />
              {t.cameraOblique}
            </button>
            <button
              type="button"
              onClick={() => handlePreset('lowAngle')}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                activePreset === 'lowAngle'
                  ? 'bg-white/90 text-[#1C2420] shadow-[0_1px_3px_rgba(18,32,24,0.12),inset_0_1px_0_rgba(255,255,255,0.98)]'
                  : 'text-[#2C3731]/80 hover:bg-white/40 hover:text-[#1C2420]'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              {t.cameraLowAngle}
            </button>
            <button
              type="button"
              onClick={() => handlePreset('reset')}
              title={t.cameraReset}
              className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-[#2C3731]/80 transition-all hover:bg-white/55 hover:text-[#1C2420] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="hidden h-5 w-px bg-[#1C2420]/12 sm:block" />

          {/* Display mode selector (Natural / Silhouette / Species Color) */}
          <div className="flex items-center gap-1 rounded-xl bg-[#1C2420]/[0.065] p-0.5 shadow-[inset_0_1px_2px_rgba(18,32,24,0.06)]">
            {(
              [
                ['natural', t.modeNatural],
                ['silhouette', t.modeSilhouette],
                ['speciesColor', t.modeSpeciesColor],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => onDisplayModeChange(mode)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  displayMode === mode
                    ? 'bg-[#2D6A4F]/92 text-white shadow-[0_1px_4px_rgba(45,106,79,0.32),inset_0_1px_0_rgba(255,255,255,0.22)]'
                    : 'text-[#2C3731]/80 hover:bg-white/40 hover:text-[#1C2420]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="hidden h-5 w-px bg-[#1C2420]/12 sm:block" />

          {/* Wind animation toggle */}
          <button
            type="button"
            onClick={onBreezeToggle}
            disabled={isSubmitted}
            className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-all whitespace-nowrap shrink-0 ${
              isSubmitted
                ? 'cursor-not-allowed border-white/50 bg-white/40 text-[#7A857F]'
                : breezeEnabled
                  ? 'cursor-pointer border-[#2D6A4F]/30 bg-[#2D6A4F]/14 text-[#1E4F3A] shadow-[inset_0_1px_0_rgba(255,255,255,0.55)] hover:bg-[#2D6A4F]/20'
                  : 'cursor-pointer border-white/75 bg-white/60 text-[#2C3731] shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] hover:bg-white/82 hover:text-[#1C2420]'
            }`}
          >
            <Wind className="h-3.5 w-3.5" />
            {breezeEnabled && !isSubmitted ? t.breezeOn : t.breezeOff}
          </button>

          {/* 10x10 Grid toggle (unlocked during Answer Review) */}
          {isSubmitted && (
            <button
              type="button"
              onClick={onToggleGrid10x10}
              className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                showGrid10x10
                  ? 'border-[#2D6A4F] bg-[#2D6A4F]/92 text-white shadow-[0_1px_4px_rgba(45,106,79,0.32),inset_0_1px_0_rgba(255,255,255,0.22)]'
                  : 'border-white/75 bg-white/60 text-[#2C3731] shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] hover:bg-white/82 hover:text-[#1C2420]'
              }`}
            >
              <Grid3X3 className="h-3.5 w-3.5" />
              {showGrid10x10 ? t.grid10x10On : t.grid10x10Off}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
