import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Focus, Grid3X3, RotateCcw, Wind } from 'lucide-react';
import type { TranslationDictionary } from '../i18n/translations';
import type { DisplayMode, GeneratedCanopyScene } from '../types/plant';
import {
  CANOPY_ASPECT,
  CANOPY_EYE_HEIGHT_M,
  CANOPY_FOV_DEG,
  CANOPY_FRAME_HEIGHT_M,
  CANOPY_PLOT_SIZE_M,
} from '../engine/coverageEngine';
import { createProceduralTextures } from '../engine/proceduralTextures';
import {
  createCanopyTreeMaterialSet,
  type CanopyMaterialSet,
  type CanopyOrthoMaskUniforms,
  type WindUniforms,
} from '../engine/windMaterial';

interface CanopyViewportProps {
  sceneData: GeneratedCanopyScene | null;
  displayMode: DisplayMode;
  onDisplayModeChange: (mode: DisplayMode) => void;
  breezeEnabled: boolean;
  onBreezeToggle: () => void;
  isSubmitted: boolean;
  showGrid10x10: boolean;
  onToggleGrid10x10: () => void;
  t: TranslationDictionary;
}

interface TreeMeshBinding {
  woodMesh: THREE.Mesh;
  leafMesh: THREE.Mesh;
  materials: CanopyMaterialSet;
}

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
 * Generates a subtle radial daylight sky gradient backdrop for Natural Mode
 * (crisp azure zenith softening gently toward bright sunlit periphery).
 */
function createSkyDomeTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Crisp alpine daylight azure zenith softening toward luminous atmospheric periphery
  const baseGrad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    size * 0.04,
    size * 0.5,
    size * 0.5,
    size * 0.68,
  );
  baseGrad.addColorStop(0, '#96C3EC');
  baseGrad.addColorStop(0.55, '#BCDAF4');
  baseGrad.addColorStop(1, '#DCECF9');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, size, size);

  // Subtle warm sunlit haze matching overhead sun vector (0.32, 0.91, 0.26)
  const sunGlow = ctx.createRadialGradient(
    size * 0.68,
    size * 0.34,
    size * 0.02,
    size * 0.68,
    size * 0.34,
    size * 0.44,
  );
  sunGlow.addColorStop(0, 'rgba(255, 252, 236, 0.58)');
  sunGlow.addColorStop(0.45, 'rgba(255, 250, 232, 0.20)');
  sunGlow.addColorStop(1, 'rgba(255, 250, 232, 0.0)');
  ctx.fillStyle = sunGlow;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// In Answer Review mode, fit the canonical 10 x 10 m frame cleanly inside 86% of the tightest axis
// so the 10 x 10 grid and all 4 PVC borders are 100% visible for exact comparison.
const CANOPY_REVIEW_INSET_SCALE = 0.86;
// In active observation mode, use a natural standing-on-floor viewing angle (~82° VFOV) so the
// large 10 x 10 m mid-air frame spans wide past the viewport edges and invites turning to inspect all corners.
const CANOPY_OBSERVE_VFOV_DEG = 82;

function computeCanopyFrameFracs(aspect: number): { widthFrac: number; heightFrac: number } {
  if (aspect >= CANOPY_ASPECT) {
    return {
      widthFrac: CANOPY_REVIEW_INSET_SCALE * (CANOPY_ASPECT / aspect),
      heightFrac: CANOPY_REVIEW_INSET_SCALE,
    };
  }
  return {
    widthFrac: CANOPY_REVIEW_INSET_SCALE,
    heightFrac: CANOPY_REVIEW_INSET_SCALE * (aspect / CANOPY_ASPECT),
  };
}

function computeObserveFovDeg(aspect: number): number {
  if (aspect >= 1) return CANOPY_OBSERVE_VFOV_DEG;
  const halfRad = Math.atan(
    Math.tan(THREE.MathUtils.degToRad(CANOPY_OBSERVE_VFOV_DEG * 0.5)) / Math.max(0.55, aspect),
  );
  return Math.min(106, THREE.MathUtils.radToDeg(halfRad * 2));
}

function computeReviewFovDeg(aspect: number): number {
  const { heightFrac } = computeCanopyFrameFracs(aspect);
  const halfRad = Math.atan(
    Math.tan(THREE.MathUtils.degToRad(CANOPY_FOV_DEG * 0.5)) / heightFrac,
  );
  return THREE.MathUtils.radToDeg(halfRad * 2);
}

/**
 * Builds a physical 3D 10 x 10 m white PVC overhead canopy plot frame suspended in mid-air
 * (~5.90 m above the forest floor, cleanly beneath the lowest forest canopy boughs).
 * Perspective-compensated so its inner edge strictly encloses the canonical 10 x 10 m (98° FOV)
 * sampling cone with zero intrusion into measured pixels.
 */
function buildCanopyQuadratFrameGroup(): {
  group: THREE.Group;
  upperRingGroup: THREE.Group;
  railMat: THREE.MeshStandardMaterial;
  outlineMat: THREE.MeshBasicMaterial;
  upperRailMat: THREE.MeshStandardMaterial;
  upperOutlineMat: THREE.MeshBasicMaterial;
  tickMat: THREE.MeshStandardMaterial;
  orthoGuideMat: THREE.LineBasicMaterial;
  orthoGuideLines: THREE.LineSegments;
  dispose: () => void;
} {
  const group = new THREE.Group();
  const upperRingGroup = new THREE.Group();
  group.add(upperRingGroup);
  const yFrame = CANOPY_FRAME_HEIGHT_M;
  const yUpper = yFrame + 2.5;
  const halfFovRad = THREE.MathUtils.degToRad(CANOPY_FOV_DEG * 0.5);
  const halfInner = CANOPY_PLOT_SIZE_M * 0.5;
  const radius = 0.036;
  const outlineScale = 1.24;
  // Offset tube center outward so even the subtle silhouette rim lies strictly outside the 10 x 10 m scope
  const centerOffset = halfInner + (radius * outlineScale) / Math.cos(halfFovRad);
  const railLength = centerOffset * 2;

  const railMat = new THREE.MeshStandardMaterial({
    color: 0xf7f5ef,
    emissive: 0xd4d9dc,
    emissiveIntensity: 0.42,
    roughness: 0.44,
    metalness: 0.04,
  });
  const outlineMat = new THREE.MeshBasicMaterial({
    color: 0x1c2420,
    side: THREE.BackSide,
    transparent: true,
    opacity: 0.34,
  });
  const upperRailMat = new THREE.MeshStandardMaterial({
    color: 0xeef7f2,
    emissive: 0xc8dcd4,
    emissiveIntensity: 0.46,
    roughness: 0.38,
    metalness: 0.05,
    transparent: true,
    opacity: 0.88,
  });
  const upperOutlineMat = new THREE.MeshBasicMaterial({
    color: 0x1c2420,
    side: THREE.BackSide,
    transparent: true,
    opacity: 0.28,
  });
  const tickMat = new THREE.MeshStandardMaterial({
    color: 0x181e1a,
    emissive: 0x0c100e,
    emissiveIntensity: 0.25,
    roughness: 0.52,
    metalness: 0.05,
  });

  const disposables: THREE.BufferGeometry[] = [];

  const railGeoX = new THREE.CylinderGeometry(radius, radius, railLength, 14);
  railGeoX.rotateZ(Math.PI / 2);
  const railGeoZ = new THREE.CylinderGeometry(radius, radius, railLength, 14);
  railGeoZ.rotateX(Math.PI / 2);

  const rimGeoX = new THREE.CylinderGeometry(
    radius * outlineScale,
    radius * outlineScale,
    railLength,
    14,
  );
  rimGeoX.rotateZ(Math.PI / 2);
  const rimGeoZ = new THREE.CylinderGeometry(
    radius * outlineScale,
    radius * outlineScale,
    railLength,
    14,
  );
  rimGeoZ.rotateX(Math.PI / 2);
  disposables.push(railGeoX, railGeoZ, rimGeoX, rimGeoZ);

  const addRail = (
    geo: THREE.BufferGeometry,
    rimGeo: THREE.BufferGeometry,
    x: number,
    z: number,
  ) => {
    const rail = new THREE.Mesh(geo, railMat);
    rail.position.set(x, yFrame, z);
    const rim = new THREE.Mesh(rimGeo, outlineMat);
    rim.position.set(x, yFrame, z);
    group.add(rail, rim);
  };

  addRail(railGeoX, rimGeoX, 0, -centerOffset);
  addRail(railGeoX, rimGeoX, 0, centerOffset);
  addRail(railGeoZ, rimGeoZ, -centerOffset, 0);
  addRail(railGeoZ, rimGeoZ, centerOffset, 0);

  // Dark corner L-elbows
  const cornerGeo = new THREE.SphereGeometry(radius * 1.38, 12, 10);
  disposables.push(cornerGeo);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const c = new THREE.Mesh(cornerGeo, tickMat);
      c.position.set(sx * centerOffset, yFrame, sz * centerOffset);
      group.add(c);
    }
  }

  // 0.5 m minor, 1.0 m major (10%, aligned with 10x10 grid), and 5.0 m center black graduation collars along each 10 m rail
  const minorTickGeoX = new THREE.CylinderGeometry(radius * 1.12, radius * 1.12, 0.024, 10);
  minorTickGeoX.rotateZ(Math.PI / 2);
  const minorTickGeoZ = new THREE.CylinderGeometry(radius * 1.12, radius * 1.12, 0.024, 10);
  minorTickGeoZ.rotateX(Math.PI / 2);
  const tickGeoX = new THREE.CylinderGeometry(radius * 1.16, radius * 1.16, 0.048, 12);
  tickGeoX.rotateZ(Math.PI / 2);
  const tickGeoZ = new THREE.CylinderGeometry(radius * 1.16, radius * 1.16, 0.048, 12);
  tickGeoZ.rotateX(Math.PI / 2);
  const midTickGeoX = new THREE.CylinderGeometry(radius * 1.22, radius * 1.22, 0.078, 12);
  midTickGeoX.rotateZ(Math.PI / 2);
  const midTickGeoZ = new THREE.CylinderGeometry(radius * 1.22, radius * 1.22, 0.078, 12);
  midTickGeoZ.rotateX(Math.PI / 2);
  disposables.push(minorTickGeoX, minorTickGeoZ, tickGeoX, tickGeoZ, midTickGeoX, midTickGeoZ);

  for (let i = 1; i <= 19; i++) {
    const p = -halfInner + (i / 20) * (halfInner * 2);
    const isMid = i === 10;
    const isMajor = i % 2 === 0;
    const geoX = isMid ? midTickGeoX : isMajor ? tickGeoX : minorTickGeoX;
    const geoZ = isMid ? midTickGeoZ : isMajor ? tickGeoZ : minorTickGeoZ;
    for (const sz of [-1, 1]) {
      const m = new THREE.Mesh(geoX, tickMat);
      m.position.set(p, yFrame, sz * centerOffset);
      group.add(m);
    }
    for (const sx of [-1, 1]) {
      const m = new THREE.Mesh(geoZ, tickMat);
      m.position.set(sx * centerOffset, yFrame, p);
      group.add(m);
    }
  }

  // Upper 10 x 10 m parallax sighting ring 2.5 m directly above the lower frame (identical ±centerOffset).
  // When horizontal panning aligns an upper rail directly onto its lower rail, the observer is plumb underneath that boundary.
  const upperRadius = radius * 0.72;
  const upperRailGeoX = new THREE.CylinderGeometry(upperRadius, upperRadius, railLength, 12);
  upperRailGeoX.rotateZ(Math.PI / 2);
  const upperRailGeoZ = new THREE.CylinderGeometry(upperRadius, upperRadius, railLength, 12);
  upperRailGeoZ.rotateX(Math.PI / 2);
  const upperRimGeoX = new THREE.CylinderGeometry(
    upperRadius * outlineScale,
    upperRadius * outlineScale,
    railLength,
    12,
  );
  upperRimGeoX.rotateZ(Math.PI / 2);
  const upperRimGeoZ = new THREE.CylinderGeometry(
    upperRadius * outlineScale,
    upperRadius * outlineScale,
    railLength,
    12,
  );
  upperRimGeoZ.rotateX(Math.PI / 2);
  const upperCornerGeo = new THREE.SphereGeometry(upperRadius * 1.42, 10, 8);
  const upperMinorTickGeoX = new THREE.CylinderGeometry(upperRadius * 1.15, upperRadius * 1.15, 0.032, 10);
  upperMinorTickGeoX.rotateZ(Math.PI / 2);
  const upperMinorTickGeoZ = new THREE.CylinderGeometry(upperRadius * 1.15, upperRadius * 1.15, 0.032, 10);
  upperMinorTickGeoZ.rotateX(Math.PI / 2);
  const upperMajorTickGeoX = new THREE.CylinderGeometry(upperRadius * 1.2, upperRadius * 1.2, 0.058, 10);
  upperMajorTickGeoX.rotateZ(Math.PI / 2);
  const upperMajorTickGeoZ = new THREE.CylinderGeometry(upperRadius * 1.2, upperRadius * 1.2, 0.058, 10);
  upperMajorTickGeoZ.rotateX(Math.PI / 2);
  const upperMidTickGeoX = new THREE.CylinderGeometry(upperRadius * 1.26, upperRadius * 1.26, 0.088, 10);
  upperMidTickGeoX.rotateZ(Math.PI / 2);
  const upperMidTickGeoZ = new THREE.CylinderGeometry(upperRadius * 1.26, upperRadius * 1.26, 0.088, 10);
  upperMidTickGeoZ.rotateX(Math.PI / 2);
  disposables.push(
    upperRailGeoX,
    upperRailGeoZ,
    upperRimGeoX,
    upperRimGeoZ,
    upperCornerGeo,
    upperMinorTickGeoX,
    upperMinorTickGeoZ,
    upperMajorTickGeoX,
    upperMajorTickGeoZ,
    upperMidTickGeoX,
    upperMidTickGeoZ,
  );

  const addUpperRail = (
    geo: THREE.BufferGeometry,
    rimGeo: THREE.BufferGeometry,
    x: number,
    z: number,
  ) => {
    const rail = new THREE.Mesh(geo, upperRailMat);
    rail.position.set(x, yUpper, z);
    const rim = new THREE.Mesh(rimGeo, upperOutlineMat);
    rim.position.set(x, yUpper, z);
    upperRingGroup.add(rail, rim);
  };

  addUpperRail(upperRailGeoX, upperRimGeoX, 0, -centerOffset);
  addUpperRail(upperRailGeoX, upperRimGeoX, 0, centerOffset);
  addUpperRail(upperRailGeoZ, upperRimGeoZ, -centerOffset, 0);
  addUpperRail(upperRailGeoZ, upperRimGeoZ, centerOffset, 0);

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const uc = new THREE.Mesh(upperCornerGeo, tickMat);
      uc.position.set(sx * centerOffset, yUpper, sz * centerOffset);
      upperRingGroup.add(uc);
    }
  }
  // Matching 0.5 m minor, 1.0 m major, and 5.0 m center black bands aligned vertically with the lower frame
  for (let i = 1; i <= 19; i++) {
    const p = -halfInner + (i / 20) * (halfInner * 2);
    const isMid = i === 10;
    const isMajor = i % 2 === 0;
    const geoX = isMid ? upperMidTickGeoX : isMajor ? upperMajorTickGeoX : upperMinorTickGeoX;
    const geoZ = isMid ? upperMidTickGeoZ : isMajor ? upperMajorTickGeoZ : upperMinorTickGeoZ;
    for (const sz of [-1, 1]) {
      const m = new THREE.Mesh(geoX, tickMat);
      m.position.set(p, yUpper, sz * centerOffset);
      upperRingGroup.add(m);
    }
    for (const sx of [-1, 1]) {
      const m = new THREE.Mesh(geoZ, tickMat);
      m.position.set(sx * centerOffset, yUpper, p);
      upperRingGroup.add(m);
    }
  }

  // Subtle vertical orthographic projection guide rays rising straight up from the 4 inner corners of the 10x10 m frame
  const guideTopY = 25.0;
  const guideVerts: number[] = [];
  const dashStep = 0.9;
  const dashLen = 0.48;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const gx = sx * halfInner;
      const gz = sz * halfInner;
      for (let y = yFrame; y < guideTopY; y += dashStep) {
        const yEnd = Math.min(guideTopY, y + dashLen);
        guideVerts.push(gx, y, gz, gx, yEnd, gz);
      }
    }
  }
  const orthoGuideGeo = new THREE.BufferGeometry();
  orthoGuideGeo.setAttribute('position', new THREE.Float32BufferAttribute(guideVerts, 3));
  disposables.push(orthoGuideGeo);

  const orthoGuideMat = new THREE.LineBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const orthoGuideLines = new THREE.LineSegments(orthoGuideGeo, orthoGuideMat);
  orthoGuideLines.visible = false;
  orthoGuideLines.frustumCulled = false;
  group.add(orthoGuideLines);

  return {
    group,
    upperRingGroup,
    railMat,
    outlineMat,
    upperRailMat,
    upperOutlineMat,
    tickMat,
    orthoGuideMat,
    orthoGuideLines,
    dispose: () => {
      for (const g of disposables) g.dispose();
      railMat.dispose();
      outlineMat.dispose();
      upperRailMat.dispose();
      upperOutlineMat.dispose();
      tickMat.dispose();
      orthoGuideMat.dispose();
    },
  };
}

export const CanopyViewport: React.FC<CanopyViewportProps> = ({
  sceneData,
  displayMode,
  onDisplayModeChange,
  breezeEnabled,
  onBreezeToggle,
  isSubmitted,
  showGrid10x10,
  onToggleGrid10x10,
  t,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState(false);
  const [isOffCenter, setIsOffCenter] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [orthoColorMask, setOrthoColorMask] = useState(false);
  const [viewportAspect, setViewportAspect] = useState<number>(CANOPY_ASPECT);

  const stateRef = useRef({
    displayMode,
    breezeEnabled,
    isSubmitted,
    showGrid10x10,
    isOffCenter,
    orthoColorMask,
  });
  stateRef.current = {
    displayMode,
    breezeEnabled,
    isSubmitted,
    showGrid10x10,
    isOffCenter,
    orthoColorMask,
  };

  // Dynamic camera state (always interactive):
  // - Left-drag tilts gaze: lookRight > 0 looks toward screen-right (-X); lookUp > 0 looks toward screen-up (-Z)
  // - Right-drag moves observer horizontally (posX, posZ) on the exact same eye-level plane (y = CANOPY_EYE_HEIGHT_M)
  const viewRef = useRef({
    targetRight: 0,
    targetUp: 0,
    curRight: 0,
    curUp: 0,
    targetZoom: 1,
    curZoom: 1,
    targetPosX: 0,
    targetPosZ: 0,
    curPosX: 0,
    curPosZ: 0,
  });
  const dragRef = useRef<{
    active: boolean;
    mode: 'look' | 'pan';
    lastX: number;
    lastY: number;
  }>({
    active: false,
    mode: 'look',
    lastX: 0,
    lastY: 0,
  });

  const controllerRef = useRef<{
    applySceneData: (data: GeneratedCanopyScene | null) => void;
    applyVisualState: () => void;
    requestRender: () => void;
  } | null>(null);

  // Automatically recenter to straight-up Zenith alignment at plot center on submit for 10x10 grid review
  useEffect(() => {
    if (isSubmitted) {
      setIsOffCenter(false);
      viewRef.current.targetRight = 0;
      viewRef.current.targetUp = 0;
      viewRef.current.targetZoom = 1;
      viewRef.current.targetPosX = 0;
      viewRef.current.targetPosZ = 0;
      controllerRef.current?.requestRender();
    }
  }, [isSubmitted]);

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
    renderer.toneMappingExposure = 1.1;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    renderer.setSize(width, height, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => e.preventDefault();
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const scene = new THREE.Scene();
    const skyTex = createSkyDomeTexture();
    const silhouetteBg = new THREE.Color(0xf8f9fa);
    const layerBg = new THREE.Color(0xedf1f4);
    scene.background = skyTex;

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    // Forest sunlight from high above tall mature canopy + warm/cool hemisphere fill
    const sunLight = new THREE.DirectionalLight(0xfff5dc, 2.15);
    sunLight.position.set(8.0, 28.0, 6.0);
    scene.add(sunLight);

    const hemiLight = new THREE.HemisphereLight(0xd7ecff, 0x5c6e46, 1.15);
    scene.add(hemiLight);

    const bounceLight = new THREE.DirectionalLight(0xdbe8c8, 0.42);
    bounceLight.position.set(-4, -5, -4);
    scene.add(bounceLight);

    const textures = createProceduralTextures(renderer.capabilities.getMaxAnisotropy());
    const canopyGroup = new THREE.Group();
    scene.add(canopyGroup);

    // Physical 3D 10 x 10 m white PVC overhead survey frame suspended in mid-air beneath the canopy
    const canopyFrame = buildCanopyQuadratFrameGroup();
    scene.add(canopyFrame.group);

    // Full-bleed Forest Floor camera: eye height 1.55 m, straight up (+Y), true viewport aspect
    const initAspect = width / height;
    let observeFovDeg = computeObserveFovDeg(initAspect);
    let reviewFovDeg = computeReviewFovDeg(initAspect);
    setViewportAspect(initAspect);

    const initFov = stateRef.current.isSubmitted ? reviewFovDeg : observeFovDeg;
    const camera = new THREE.PerspectiveCamera(initFov, initAspect, 0.1, 120);
    camera.position.set(0, CANOPY_EYE_HEIGHT_M, 0);
    camera.up.set(0, 0, -1);
    camera.lookAt(0, CANOPY_EYE_HEIGHT_M + 10, 0);
    // Capture canonical zenith orientation once for twist-free parallel-transport tilting
    const zenithQuat = camera.quaternion.clone();
    const zenithVec = new THREE.Vector3(0, 1, 0);
    const lookDirVec = new THREE.Vector3();
    const tiltQuat = new THREE.Quaternion();

    const windUniforms: WindUniforms = {
      uTime: { value: 0 },
      uWindStrength: { value: stateRef.current.breezeEnabled ? 1.0 : 0.0 },
    };

    const orthoMaskUniforms: CanopyOrthoMaskUniforms = {
      uOrthoMaskStrength: { value: stateRef.current.orthoColorMask ? 1.0 : 0.0 },
      uOrthoHalfSize: { value: CANOPY_PLOT_SIZE_M * 0.5 },
    };

    let treeBindings: TreeMeshBinding[] = [];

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

    const getTargetFovDeg = () => {
      const baseDeg = stateRef.current.isSubmitted ? reviewFovDeg : observeFovDeg;
      const maxFov = Math.min(122, Math.max(114, reviewFovDeg * 1.12));
      return Math.max(32, Math.min(maxFov, baseDeg * viewRef.current.curZoom));
    };

    const shouldKeepLooping = () => {
      const wantWind = stateRef.current.breezeEnabled && !stateRef.current.isSubmitted;
      const windSettling =
        Math.abs(windUniforms.uWindStrength.value - (wantWind ? 1.0 : 0.0)) > 0.004;
      const maskSettling =
        Math.abs(
          orthoMaskUniforms.uOrthoMaskStrength.value -
            (stateRef.current.orthoColorMask ? 1.0 : 0.0),
        ) > 0.004;
      const viewSettling =
        Math.abs(viewRef.current.curRight - viewRef.current.targetRight) > 0.0015 ||
        Math.abs(viewRef.current.curUp - viewRef.current.targetUp) > 0.0015 ||
        Math.abs(viewRef.current.curZoom - viewRef.current.targetZoom) > 0.0015 ||
        Math.abs(viewRef.current.curPosX - viewRef.current.targetPosX) > 0.002 ||
        Math.abs(viewRef.current.curPosZ - viewRef.current.targetPosZ) > 0.002 ||
        Math.abs(camera.fov - getTargetFovDeg()) > 0.08;
      return wantWind || windSettling || maskSettling || viewSettling;
    };

    const stepAndRender = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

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

      // Smoothly transition vertical orthographic projection color/B&W mask & vertical corner guides
      const targetOrthoMask = stateRef.current.orthoColorMask ? 1.0 : 0.0;
      const nextMask = THREE.MathUtils.damp(
        orthoMaskUniforms.uOrthoMaskStrength.value,
        targetOrthoMask,
        11.0,
        dt,
      );
      orthoMaskUniforms.uOrthoMaskStrength.value =
        Math.abs(nextMask - targetOrthoMask) < 0.002 ? targetOrthoMask : nextMask;
      const maskVal = orthoMaskUniforms.uOrthoMaskStrength.value;
      canopyFrame.orthoGuideLines.visible = maskVal > 0.005;
      canopyFrame.orthoGuideMat.opacity = maskVal * (stateRef.current.displayMode === 'silhouette' ? 0.55 : 0.45);
      canopyFrame.orthoGuideMat.color.setHex(
        stateRef.current.displayMode === 'silhouette' ? 0x2c3630 : 0xffffff,
      );

      // Smooth damped screen-aligned look, zoom & horizontal floor walking (same eye-level plane)
      const v = viewRef.current;
      v.curRight = THREE.MathUtils.damp(v.curRight, v.targetRight, 9.5, dt);
      v.curUp = THREE.MathUtils.damp(v.curUp, v.targetUp, 9.5, dt);
      v.curZoom = THREE.MathUtils.damp(v.curZoom, v.targetZoom, 9.5, dt);
      v.curPosX = THREE.MathUtils.damp(v.curPosX, v.targetPosX, 10.5, dt);
      v.curPosZ = THREE.MathUtils.damp(v.curPosZ, v.targetPosZ, 10.5, dt);

      const targetFov = getTargetFovDeg();
      const nextFov = THREE.MathUtils.damp(camera.fov, targetFov, 9.5, dt);
      if (Math.abs(camera.fov - nextFov) > 0.008) {
        camera.fov = nextFov;
        camera.updateProjectionMatrix();
      }

      // Convert (curRight, curUp) to a spherical unit direction around zenith (+Y)
      // At canonical zenith with up=(0,0,-1): screenRight = (-1,0,0), screenUp = (0,0,-1)
      const tiltMag = Math.hypot(v.curRight, v.curUp);
      if (tiltMag < 1e-5) {
        camera.position.set(v.curPosX, CANOPY_EYE_HEIGHT_M, v.curPosZ);
        camera.quaternion.copy(zenithQuat);
      } else {
        const sinT = Math.sin(tiltMag);
        const cosT = Math.cos(tiltMag);
        const dirR = v.curRight / tiltMag;
        const dirU = v.curUp / tiltMag;

        // World look direction: +dirR -> -X (screen right), +dirU -> -Z (screen up)
        lookDirVec.set(-dirR * sinT, cosT, -dirU * sinT).normalize();
        tiltQuat.setFromUnitVectors(zenithVec, lookDirVec);
        camera.quaternion.copy(tiltQuat).multiply(zenithQuat);

        // Gentle head-turn parallax relative to current horizontal standing position
        const parallaxStepM = Math.min(0.45, tiltMag * 0.45);
        camera.position.set(
          v.curPosX + dirR * parallaxStepM,
          CANOPY_EYE_HEIGHT_M,
          v.curPosZ + dirU * parallaxStepM,
        );
      }

      renderer.render(scene, camera);
    };

    const tick = () => {
      if (isDisposed) return;
      stepAndRender(performance.now());
      if (shouldKeepLooping()) {
        continuousRunning = true;
        if (isSoftwareGl) afterDraw(tick);
        else frameId = requestAnimationFrame(tick);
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

    const clearTrees = () => {
      for (const b of treeBindings) {
        canopyGroup.remove(b.woodMesh);
        canopyGroup.remove(b.leafMesh);
        b.materials.dispose();
      }
      treeBindings = [];
    };

    const applyVisualState = () => {
      const { displayMode: mode, isSubmitted: submitted, showGrid10x10: gridOn, isOffCenter: offCenter } =
        stateRef.current;

      // Hide the upper parallax ring only during locked centered 10x10 grid answer review
      canopyFrame.upperRingGroup.visible = !(submitted && gridOn && !offCenter);

      if (mode === 'natural') {
        scene.background = skyTex;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        canopyFrame.railMat.color.setHex(0xf7f5ef);
        canopyFrame.railMat.emissive.setHex(0xd4d9dc);
        canopyFrame.railMat.emissiveIntensity = 0.42;
        canopyFrame.outlineMat.opacity = 0.34;
        canopyFrame.upperRailMat.color.setHex(0xeef7f2);
        canopyFrame.upperRailMat.emissive.setHex(0xc8dcd4);
        canopyFrame.upperRailMat.emissiveIntensity = 0.46;
        canopyFrame.upperOutlineMat.opacity = 0.28;
      } else if (mode === 'silhouette') {
        scene.background = silhouetteBg;
        renderer.toneMapping = THREE.NoToneMapping;
        canopyFrame.railMat.color.setHex(0xd4d2c8);
        canopyFrame.railMat.emissive.setHex(0x626864);
        canopyFrame.railMat.emissiveIntensity = 0.36;
        canopyFrame.outlineMat.opacity = 0.48;
        canopyFrame.upperRailMat.color.setHex(0xbfc4c0);
        canopyFrame.upperRailMat.emissive.setHex(0x525a56);
        canopyFrame.upperRailMat.emissiveIntensity = 0.34;
        canopyFrame.upperOutlineMat.opacity = 0.4;
      } else {
        scene.background = layerBg;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        canopyFrame.railMat.color.setHex(0xf7f5ef);
        canopyFrame.railMat.emissive.setHex(0xd4d9dc);
        canopyFrame.railMat.emissiveIntensity = 0.42;
        canopyFrame.outlineMat.opacity = 0.36;
        canopyFrame.upperRailMat.color.setHex(0xeef7f2);
        canopyFrame.upperRailMat.emissive.setHex(0xc8dcd4);
        canopyFrame.upperRailMat.emissiveIntensity = 0.46;
        canopyFrame.upperOutlineMat.opacity = 0.3;
      }

      for (const b of treeBindings) {
        if (mode === 'natural') {
          b.woodMesh.material = b.materials.naturalWood;
          b.leafMesh.material = b.materials.naturalLeaf;
        } else if (mode === 'silhouette') {
          b.woodMesh.material = b.materials.silhouette;
          b.leafMesh.material = b.materials.silhouette;
        } else {
          b.woodMesh.material = b.materials.layerWood;
          b.leafMesh.material = b.materials.layerLeaf;
        }
      }

      requestRender();
    };

    const applySceneData = (data: GeneratedCanopyScene | null) => {
      clearTrees();
      if (!data) {
        requestRender();
        return;
      }

      for (const tr of data.trees) {
        const isOak = tr.foliageType === 'oak';
        const leafTex =
          tr.foliageType === 'conifer'
            ? textures.canopyConiferNeedleMap
            : isOak
              ? textures.canopyOakLeafMap
              : textures.canopyLeafBacklitMap;
        const barkAlbedo = isOak ? textures.oakBarkAlbedoMap : textures.barkAlbedoMap;
        const barkBump = isOak ? textures.oakBarkBumpMap : textures.barkBumpMap;
        const mats = createCanopyTreeMaterialSet(
          leafTex,
          barkAlbedo,
          barkBump,
          tr.treeColorHex,
          windUniforms,
          isOak ? 0.072 : 0.032,
          orthoMaskUniforms,
        );
        const woodMesh = new THREE.Mesh(tr.woodGeometry, mats.naturalWood);
        woodMesh.frustumCulled = false;
        const leafMesh = new THREE.Mesh(tr.leafGeometry, mats.naturalLeaf);
        leafMesh.frustumCulled = false;

        canopyGroup.add(woodMesh, leafMesh);
        treeBindings.push({ woodMesh, leafMesh, materials: mats });
      }

      applyVisualState();
    };

    controllerRef.current = {
      applySceneData,
      applyVisualState,
      requestRender,
    };

    if (sceneData) {
      applySceneData(sceneData);
    } else {
      requestRender();
    }

    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || isDisposed) return;
      const w = Math.max(1, Math.floor(entry.contentRect.width));
      const h = Math.max(1, Math.floor(entry.contentRect.height));
      const nextAspect = w / h;
      observeFovDeg = computeObserveFovDeg(nextAspect);
      reviewFovDeg = computeReviewFovDeg(nextAspect);
      setViewportAspect(nextAspect);
      camera.aspect = nextAspect;
      camera.fov = getTargetFovDeg();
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
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      clearTrees();
      canopyFrame.dispose();
      skyTex.dispose();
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

  useEffect(() => {
    setIsOffCenter(false);
    viewRef.current.targetRight = 0;
    viewRef.current.targetUp = 0;
    viewRef.current.targetZoom = 1;
    viewRef.current.targetPosX = 0;
    viewRef.current.targetPosZ = 0;
    controllerRef.current?.applySceneData(sceneData);
  }, [sceneData]);

  useEffect(() => {
    controllerRef.current?.applyVisualState();
  }, [displayMode, breezeEnabled, isSubmitted, showGrid10x10, isOffCenter, orthoColorMask]);

  const handleRecenterView = () => {
    setIsOffCenter(false);
    viewRef.current.targetRight = 0;
    viewRef.current.targetUp = 0;
    viewRef.current.targetZoom = 1;
    viewRef.current.targetPosX = 0;
    viewRef.current.targetPosZ = 0;
    controllerRef.current?.requestRender();
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const isPan = e.button === 2 || e.button === 1 || (e.button === 0 && e.shiftKey);
    dragRef.current = {
      active: true,
      mode: isPan ? 'pan' : 'look',
      lastX: e.clientX,
      lastY: e.clientY,
    };
    if (isPan) setIsPanning(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.lastX;
    const dy = e.clientY - dragRef.current.lastY;
    if (!stateRef.current.isOffCenter && Math.hypot(dx, dy) < 3) return;
    if (!stateRef.current.isOffCenter) {
      setIsOffCenter(true);
    }
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;

    if (dragRef.current.mode === 'pan') {
      // Right-click (or middle/Shift-drag) pans observer horizontally on the same eye-level plane (y = 1.55 m)
      const vpH = Math.max(300, mountRef.current?.clientHeight ?? 700);
      const panSens = (10.0 * viewRef.current.curZoom) / vpH;
      const maxOffset = CANOPY_PLOT_SIZE_M * 0.75; // ±7.5 m horizontal travel across & around the 10 x 10 m plot
      viewRef.current.targetPosX = Math.max(
        -maxOffset,
        Math.min(maxOffset, viewRef.current.targetPosX + dx * panSens),
      );
      viewRef.current.targetPosZ = Math.max(
        -maxOffset,
        Math.min(maxOffset, viewRef.current.targetPosZ - dy * panSens),
      );
      controllerRef.current?.requestRender();
      return;
    }

    // Left-drag look-around: canopy follows cursor on BOTH X and Y axes, scaled by current zoom
    const sens = 0.0032 * viewRef.current.curZoom;
    let nextRight = viewRef.current.targetRight - dx * sens;
    let nextUp = viewRef.current.targetUp + dy * sens;

    // Circular cone clamp (max 60° from zenith) so user can inspect all 4 corners of the 10 x 10 m frame
    const maxTilt = 1.05;
    const mag = Math.hypot(nextRight, nextUp);
    if (mag > maxTilt) {
      const s = maxTilt / mag;
      nextRight *= s;
      nextUp *= s;
    }

    viewRef.current.targetRight = nextRight;
    viewRef.current.targetUp = nextUp;
    controllerRef.current?.requestRender();
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
    setIsPanning(false);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!stateRef.current.isOffCenter) {
      setIsOffCenter(true);
    }
    const nextZoom = Math.max(
      0.55,
      Math.min(1.42, viewRef.current.targetZoom + e.deltaY * 0.00065),
    );
    viewRef.current.targetZoom = nextZoom;
    controllerRef.current?.requestRender();
  };

  const handleDoubleClick = () => {
    handleRecenterView();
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

  const { widthFrac, heightFrac } = computeCanopyFrameFracs(viewportAspect);
  const gridWidthPct = widthFrac * 100;
  const gridHeightPct = heightFrac * 100;

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#C7DFF2]">
      {/* Full-bleed edge-to-edge 3D forest canopy matching QuadratViewport, with 3D white PVC overhead survey frame */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onContextMenu={(e) => e.preventDefault()}
        onWheel={handleWheel}
        onDoubleClick={handleDoubleClick}
        className={`relative h-full w-full ${
          isPanning ? 'cursor-move' : 'cursor-grab active:cursor-grabbing'
        }`}
      >
        <div ref={mountRef} className="h-full w-full" />

        {/* 10 x 10 Equal-Area Viewport Pixel Grid (aligned 1:1 to inner edge & graduation collars of the 3D white PVC frame) */}
        {isSubmitted && showGrid10x10 && !isOffCenter && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              style={{ width: `${gridWidthPct}%`, height: `${gridHeightPct}%` }}
              aria-hidden="true"
            >
              {Array.from({ length: 9 }, (_, i) => {
                const pos = (i + 1) * 10;
                const isMid = pos === 50;
                const stroke =
                  displayMode === 'silhouette'
                    ? isMid
                      ? 'rgba(28,36,32,0.68)'
                      : 'rgba(28,36,32,0.34)'
                    : isMid
                      ? 'rgba(255,255,255,0.88)'
                      : 'rgba(255,255,255,0.52)';
                return (
                  <React.Fragment key={pos}>
                    <line
                      x1={pos}
                      y1={0}
                      x2={pos}
                      y2={100}
                      stroke={stroke}
                      strokeWidth={isMid ? 0.45 : 0.25}
                      strokeDasharray={isMid ? '2 1.2' : undefined}
                    />
                    <line
                      x1={0}
                      y1={pos}
                      x2={100}
                      y2={pos}
                      stroke={stroke}
                      strokeWidth={isMid ? 0.45 : 0.25}
                      strokeDasharray={isMid ? '2 1.2' : undefined}
                    />
                  </React.Fragment>
                );
              })}
            </svg>
          </div>
        )}
      </div>

      {/* Top-left scale & measurement frame note */}
      <div className="pointer-events-none absolute top-3.5 left-4 z-10 flex flex-col gap-1">
        <span className="inline-block w-fit rounded-lg border border-white/75 bg-white/76 px-2.5 py-1 text-xs font-medium text-[#1C2420] shadow-[0_4px_14px_-4px_rgba(18,32,24,0.14),inset_0_1px_0_rgba(255,255,255,0.92)] ring-1 ring-[#1C2420]/[0.05] backdrop-blur-lg backdrop-saturate-150">
          {t.canopyScaleLabel}
        </span>
        {isSubmitted && (
          <span className="inline-block w-fit rounded-lg bg-[#2D6A4F]/90 px-2.5 py-1 text-[11px] font-medium text-white shadow-xs backdrop-blur-md">
            {t.restPoseNotice}
          </span>
        )}
      </div>

      {/* Bottom Ergonomic Control Dock (Liquid Glass translucent surface) */}
      <div className="pointer-events-none absolute right-3 bottom-3 left-3 z-10 flex justify-center">
        <div className="pointer-events-auto relative flex flex-wrap items-center justify-center gap-2 overflow-hidden rounded-2xl border border-white/75 bg-gradient-to-b from-white/84 via-white/72 to-white/64 px-3 py-2 shadow-[0_10px_30px_-8px_rgba(18,32,24,0.22),0_2px_6px_rgba(18,32,24,0.08),inset_0_1.5px_1px_rgba(255,255,255,0.95),inset_0_-1px_1px_rgba(18,32,24,0.07)] ring-1 ring-[#1C2420]/[0.06] backdrop-blur-xl backdrop-saturate-180">
          {/* Subtle top specular glass glint */}
          <div
            className="pointer-events-none absolute inset-x-4 top-0 h-px bg-gradient-to-r from-transparent via-white to-transparent opacity-90"
            aria-hidden="true"
          />

          {/* Compact Recenter to Zenith button (dynamic drag/zoom is always active) */}
          <button
            type="button"
            onClick={handleRecenterView}
            className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              isOffCenter
                ? 'border-[#2D6A4F]/35 bg-[#2D6A4F]/14 text-[#1E4F3A] shadow-[inset_0_1px_0_rgba(255,255,255,0.55)] hover:bg-[#2D6A4F]/22'
                : 'border-white/75 bg-white/60 text-[#2C3731] shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] hover:bg-white/82 hover:text-[#1C2420]'
            }`}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {t.canopyRecenterView}
          </button>

          <div className="hidden h-5 w-px bg-[#1C2420]/12 sm:block" />

          {/* Display Mode Switcher (Natural / Silhouette / Canopy Strata Color) */}
          <div className="flex items-center gap-1 rounded-xl bg-[#1C2420]/[0.065] p-0.5 shadow-[inset_0_1px_2px_rgba(18,32,24,0.06)]">
            {(
              [
                ['natural', t.modeNatural],
                ['silhouette', t.modeSilhouette],
                ['speciesColor', t.modeCanopyLayers],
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

          {/* Vertical Orthographic Projection Scope Toggle (Color Inside 10x10 m, B&W Outside) */}
          <button
            type="button"
            onClick={() => setOrthoColorMask((prev) => !prev)}
            title={t.canopyOrthoMaskTooltip}
            className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              orthoColorMask
                ? 'border-[#2D6A4F]/40 bg-[#2D6A4F]/92 text-white shadow-[0_1px_4px_rgba(45,106,79,0.32),inset_0_1px_0_rgba(255,255,255,0.22)]'
                : 'border-white/75 bg-white/60 text-[#2C3731] shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] hover:bg-white/82 hover:text-[#1C2420]'
            }`}
          >
            <Focus className="h-3.5 w-3.5" />
            {orthoColorMask ? t.canopyOrthoMaskOn : t.canopyOrthoMaskOff}
          </button>

          {/* Breeze toggle */}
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

          {/* 10x10 Grid Toggle (Answer Review) */}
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
