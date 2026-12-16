import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Compass, Eye, Grid3X3, Wind } from 'lucide-react';
import type { TranslationDictionary } from '../i18n/translations';
import type { DisplayMode, GeneratedCanopyScene } from '../types/plant';
import {
  CANOPY_ASPECT,
  CANOPY_EYE_HEIGHT_M,
  CANOPY_FOV_DEG,
} from '../engine/coverageEngine';
import { createProceduralTextures } from '../engine/proceduralTextures';
import {
  createCanopyTreeMaterialSet,
  type CanopyMaterialSet,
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
  const [tiltInspect, setTiltInspect] = useState(false);

  const stateRef = useRef({
    displayMode,
    breezeEnabled,
    isSubmitted,
    tiltInspect,
  });
  stateRef.current = {
    displayMode,
    breezeEnabled,
    isSubmitted,
    tiltInspect,
  };

  // Drag-tilt angles (radians) when user enables Tilt Inspect Mode
  const tiltRef = useRef({ targetX: 0, targetZ: 0, curX: 0, curZ: 0 });
  const dragRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });

  const controllerRef = useRef<{
    applySceneData: (data: GeneratedCanopyScene | null) => void;
    applyVisualState: () => void;
    requestRender: () => void;
  } | null>(null);

  // Automatically snap back to exact Zenith measurement view on submit
  useEffect(() => {
    if (isSubmitted) {
      setTiltInspect(false);
      tiltRef.current.targetX = 0;
      tiltRef.current.targetZ = 0;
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

    // Forest sunlight from above + warm/cool hemisphere fill so dark branches contrast crisply with luminous backlit leaves
    const sunLight = new THREE.DirectionalLight(0xfff5dc, 2.15);
    sunLight.position.set(6.5, 18, 5.2);
    scene.add(sunLight);

    const hemiLight = new THREE.HemisphereLight(0xd7ecff, 0x5c6e46, 1.15);
    scene.add(hemiLight);

    const bounceLight = new THREE.DirectionalLight(0xdbe8c8, 0.42);
    bounceLight.position.set(-4, -5, -4);
    scene.add(bounceLight);

    const textures = createProceduralTextures(renderer.capabilities.getMaxAnisotropy());
    const canopyGroup = new THREE.Group();
    scene.add(canopyGroup);

    // Exact canonical Forest Canopy camera: eye height 1.6 m, straight up (+Y), FOV 65°, 4:3 aspect
    const camera = new THREE.PerspectiveCamera(CANOPY_FOV_DEG, CANOPY_ASPECT, 0.1, 80);
    camera.position.set(0, CANOPY_EYE_HEIGHT_M, 0);
    camera.up.set(0, 0, -1);
    camera.lookAt(0, CANOPY_EYE_HEIGHT_M + 10, 0);

    const windUniforms: WindUniforms = {
      uTime: { value: 0 },
      uWindStrength: { value: stateRef.current.breezeEnabled ? 1.0 : 0.0 },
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

    const shouldKeepLooping = () => {
      const wantWind = stateRef.current.breezeEnabled && !stateRef.current.isSubmitted;
      const windSettling =
        Math.abs(windUniforms.uWindStrength.value - (wantWind ? 1.0 : 0.0)) > 0.004;
      const tiltSettling =
        Math.abs(tiltRef.current.curX - tiltRef.current.targetX) > 0.002 ||
        Math.abs(tiltRef.current.curZ - tiltRef.current.targetZ) > 0.002;
      return wantWind || windSettling || tiltSettling;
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

      // Smooth damped tilt inspection around zenith
      tiltRef.current.curX = THREE.MathUtils.damp(
        tiltRef.current.curX,
        tiltRef.current.targetX,
        8.0,
        dt,
      );
      tiltRef.current.curZ = THREE.MathUtils.damp(
        tiltRef.current.curZ,
        tiltRef.current.targetZ,
        8.0,
        dt,
      );

      camera.position.set(0, CANOPY_EYE_HEIGHT_M, 0);
      camera.up.set(0, 0, -1);
      camera.lookAt(
        Math.sin(tiltRef.current.curX) * 10,
        CANOPY_EYE_HEIGHT_M + Math.cos(tiltRef.current.curX) * Math.cos(tiltRef.current.curZ) * 10,
        Math.sin(tiltRef.current.curZ) * 10,
      );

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
      const { displayMode: mode } = stateRef.current;

      if (mode === 'natural') {
        scene.background = skyTex;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
      } else if (mode === 'silhouette') {
        scene.background = silhouetteBg;
        renderer.toneMapping = THREE.NoToneMapping;
      } else {
        scene.background = layerBg;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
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
      camera.aspect = CANOPY_ASPECT; // Strictly locked to 4:3 container aspect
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
    controllerRef.current?.applySceneData(sceneData);
  }, [sceneData]);

  useEffect(() => {
    controllerRef.current?.applyVisualState();
  }, [displayMode, breezeEnabled, isSubmitted]);

  const handleToggleTilt = () => {
    const next = !tiltInspect;
    setTiltInspect(next);
    if (!next) {
      tiltRef.current.targetX = 0;
      tiltRef.current.targetZ = 0;
      controllerRef.current?.requestRender();
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!tiltInspect || isSubmitted) return;
    dragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active || !tiltInspect || isSubmitted) return;
    const dx = e.clientX - dragRef.current.lastX;
    const dy = e.clientY - dragRef.current.lastY;
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;
    const maxTilt = 0.36; // +-20.6 degrees for inspecting vertical strata depth
    tiltRef.current.targetX = Math.max(
      -maxTilt,
      Math.min(maxTilt, tiltRef.current.targetX - dx * 0.0032),
    );
    tiltRef.current.targetZ = Math.max(
      -maxTilt,
      Math.min(maxTilt, tiltRef.current.targetZ - dy * 0.0032),
    );
    controllerRef.current?.requestRender();
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  if (webglError) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#ECEAE2] p-8 text-center">
        <div className="max-w-md border border-[#E0DDD4] bg-white p-6">
          <h3 className="text-base font-semibold text-[#1C2420]">
            {t.webglUnavailableTitle}
          </h3>
          <p className="mt-2 text-sm text-[#4D5952]">{t.webglUnavailableDesc}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex h-full w-full flex-col items-center justify-center overflow-hidden bg-[#E9ECE6] px-4 pt-12 pb-20">
      {/* Top-left scale & measurement frame note */}
      <div className="pointer-events-none absolute top-3.5 left-4 z-10 flex flex-col gap-1">
        <span className="inline-block w-fit rounded border border-[#E0DDD4] bg-white/92 px-2.5 py-1 text-xs font-medium text-[#1C2420] shadow-xs">
          {t.canopyScaleLabel}
        </span>
        {isSubmitted && (
          <span className="inline-block w-fit rounded bg-[#2D6A4F]/95 px-2.5 py-1 text-[11px] font-medium text-white shadow-xs">
            {t.restPoseNotice}
          </span>
        )}
        {tiltInspect && !isSubmitted && (
          <span className="inline-block w-fit rounded bg-[#B45309]/95 px-2.5 py-1 text-[11px] font-medium text-white shadow-xs">
            {t.canopyTiltWarning}
          </span>
        )}
      </div>

      {/* Exact 4:3 Optical Viewfinder matching the 1024x768 GPU analysis frustum 1:1 */}
      <div
        className="relative flex max-h-full max-w-full items-center justify-center"
        style={{
          aspectRatio: '4 / 3',
          width: 'min(100%, calc((100vh - 180px) * 1.3333))',
        }}
      >
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={`relative h-full w-full overflow-hidden rounded-lg border-2 shadow-sm transition-colors ${
            tiltInspect && !isSubmitted
              ? 'cursor-grab border-[#B45309] active:cursor-grabbing'
              : 'border-[#2C3630]/80'
          }`}
        >
          <div ref={mountRef} className="h-full w-full" />

          {/* Corner optical frame reticles */}
          <div className="pointer-events-none absolute inset-0">
            <span className="absolute top-2 left-2 h-3 w-3 border-t-2 border-l-2 border-white/75" />
            <span className="absolute top-2 right-2 h-3 w-3 border-t-2 border-r-2 border-white/75" />
            <span className="absolute bottom-2 left-2 h-3 w-3 border-b-2 border-l-2 border-white/75" />
            <span className="absolute right-2 bottom-2 h-3 w-3 border-r-2 border-b-2 border-white/75" />
          </div>

          {/* 10 x 10 Equal-Area Viewport Pixel Grid (unlocked during Answer Review) */}
          {isSubmitted && showGrid10x10 && (
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 h-full w-full"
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
          )}
        </div>
      </div>

      {/* Bottom Ergonomic Control Dock (zero backdrop-filter over WebGL) */}
      <div className="pointer-events-none absolute right-3 bottom-3 left-3 z-10 flex justify-center">
        <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2 rounded-xl border border-[#D8D4C9] bg-[#FFFFFF]/95 px-3 py-2 shadow-sm">
          {/* Zenith / Tilt Inspect toggle */}
          <div className="flex items-center gap-1 rounded-lg bg-[#F2F0E9] p-0.5">
            <button
              type="button"
              onClick={() => {
                setTiltInspect(false);
                tiltRef.current.targetX = 0;
                tiltRef.current.targetZ = 0;
                controllerRef.current?.requestRender();
              }}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                !tiltInspect
                  ? 'bg-white text-[#1C2420] shadow-xs'
                  : 'text-[#4D5952] hover:text-[#1C2420]'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              {t.canopyZenithView}
            </button>
            <button
              type="button"
              onClick={handleToggleTilt}
              disabled={isSubmitted}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                isSubmitted
                  ? 'cursor-not-allowed text-[#98A29C]'
                  : tiltInspect
                    ? 'cursor-pointer bg-white text-[#B45309] shadow-xs'
                    : 'cursor-pointer text-[#4D5952] hover:text-[#1C2420]'
              }`}
            >
              <Compass className="h-3.5 w-3.5" />
              {t.canopyTiltInspect}
            </button>
          </div>

          <div className="hidden h-5 w-px bg-[#E0DDD4] sm:block" />

          {/* Display Mode Switcher (Natural / Silhouette / Canopy Strata Color) */}
          <div className="flex items-center gap-1 rounded-lg bg-[#F2F0E9] p-0.5">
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
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  displayMode === mode
                    ? 'bg-[#2D6A4F] text-white shadow-xs'
                    : 'text-[#4D5952] hover:text-[#1C2420]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="hidden h-5 w-px bg-[#E0DDD4] sm:block" />

          {/* Breeze toggle */}
          <button
            type="button"
            onClick={onBreezeToggle}
            disabled={isSubmitted}
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              isSubmitted
                ? 'cursor-not-allowed border-[#E0DDD4] bg-[#F5F4EF] text-[#98A29C]'
                : breezeEnabled
                  ? 'cursor-pointer border-[#2D6A4F]/30 bg-[#2D6A4F]/10 text-[#2D6A4F]'
                  : 'cursor-pointer border-[#E0DDD4] bg-white text-[#4D5952] hover:text-[#1C2420]'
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
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                showGrid10x10
                  ? 'border-[#2D6A4F] bg-[#2D6A4F] text-white'
                  : 'border-[#E0DDD4] bg-white text-[#4D5952] hover:text-[#1C2420]'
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
