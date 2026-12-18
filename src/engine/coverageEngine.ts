import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type {
  CalibrationBenchmarkResult,
  CanopyAnalysisResult,
  CanopyTreeEntry,
  CoverageAnalysisResult,
  PlantPrototypeId,
  ResolutionConvergenceRow,
  SpeciesCoverageMetric,
  SpeciesRenderEntry,
} from '../types/plant';
import { PLANT_MORPHOLOGY_LIBRARY } from './morphologyLibrary';
import { buildSpecimenPortraitGeometry } from './plantGeometryGenerator';
import {
  createProceduralTextures,
  type ProceduralTextureBundle,
} from './proceduralTextures';
import {
  attachStaticLeafEdgeShader,
  createAnalysisMaskMaterial,
  createStaticCanopyBacklitLeafMaterial,
} from './windMaterial';

/** Shared canonical 10 x 10 m Forest Canopy survey geometry ensuring viewer === analyzer 1:1 */
export const CANOPY_PLOT_SIZE_M = 10.0;
export const CANOPY_FOV_DEG = 98;
export const CANOPY_ASPECT = 1;
export const CANOPY_EYE_HEIGHT_M = 1.55;
/** Physical height of the suspended 10 x 10 m white PVC survey frame (~5.90 m mid-air, below lowest boughs) */
export const CANOPY_FRAME_HEIGHT_M =
  CANOPY_EYE_HEIGHT_M +
  (CANOPY_PLOT_SIZE_M * 0.5) / Math.tan(THREE.MathUtils.degToRad(CANOPY_FOV_DEG * 0.5));

export interface AnalysisSpeciesInput {
  index: number;
  code: string;
  prototypeId: PlantPrototypeId;
  speciesColorHex: string;
  leafGeometry: THREE.BufferGeometry;
  stemGeometry: THREE.BufferGeometry | null;
}

/**
 * Unified GPU Offscreen Coverage Calculation Engine for both:
 * 1) Herbaceous Quadrat Mode: Orthographic [-0.5, 0.5] x [-0.5, 0.5] m top-down pixel counting.
 * 2) Forest Canopy Mode: Fixed-FOV (65°, 4:3) upward perspective sky-occlusion pixel counting.
 *
 * Always evaluates exact Rest Pose (zero wind) into non-antialiased (samples=0) RenderTargets.
 */
export class CoverageAnalysisEngine {
  private renderer: THREE.WebGLRenderer;
  private orthoCam: THREE.OrthographicCamera;
  private canopyCam: THREE.PerspectiveCamera;
  private maskMaterial: THREE.MeshBasicMaterial;
  private renderTargets: Map<string, THREE.WebGLRenderTarget> = new Map();
  private readBuffers: Map<string, Uint8Array> = new Map();
  private textures: ProceduralTextureBundle;
  private envTexture: THREE.Texture;
  private reusableCanvas: HTMLCanvasElement;
  private reusableCtx: CanvasRenderingContext2D;

  constructor() {
    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      alpha: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    this.renderer.setPixelRatio(1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;

    // Herbaceous camera: strict 1.00 x 1.00 m orthographic looking straight down (-Y)
    this.orthoCam = new THREE.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0.01, 6.0);
    this.orthoCam.position.set(0, 3.0, 0);
    this.orthoCam.up.set(0, 0, -1);
    this.orthoCam.lookAt(0, 0, 0);
    this.orthoCam.updateProjectionMatrix();
    this.orthoCam.updateMatrixWorld();

    // Canopy camera: standing on forest floor (1.55 m) looking straight up (+Y) through exact 10x10 m frame
    this.canopyCam = new THREE.PerspectiveCamera(CANOPY_FOV_DEG, CANOPY_ASPECT, 0.1, 120);
    this.canopyCam.position.set(0, CANOPY_EYE_HEIGHT_M, 0);
    this.canopyCam.up.set(0, 0, -1);
    this.canopyCam.lookAt(0, CANOPY_EYE_HEIGHT_M + 10, 0);
    this.canopyCam.updateProjectionMatrix();
    this.canopyCam.updateMatrixWorld();

    this.maskMaterial = createAnalysisMaskMaterial();
    this.textures = createProceduralTextures(this.renderer.capabilities.getMaxAnisotropy());

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.reusableCanvas = document.createElement('canvas');
    this.reusableCtx = this.reusableCanvas.getContext('2d')!;
  }

  private getTargetAndBuffer(
    width: number,
    height: number,
  ): {
    target: THREE.WebGLRenderTarget;
    buffer: Uint8Array;
  } {
    const key = `${width}x${height}`;
    let target = this.renderTargets.get(key);
    if (!target) {
      target = new THREE.WebGLRenderTarget(width, height, {
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
        format: THREE.RGBAFormat,
        type: THREE.UnsignedByteType,
        depthBuffer: true,
        stencilBuffer: false,
        samples: 0,
      });
      this.renderTargets.set(key, target);
    }
    let buffer = this.readBuffers.get(key);
    if (!buffer) {
      buffer = new Uint8Array(width * height * 4);
      this.readBuffers.set(key, buffer);
    }
    return { target, buffer };
  }

  /**
   * Core binary coverage counter shared by both Herbaceous (orthoCam) and Canopy (canopyCam).
   * Renders geometries as pure white on black with samples=0 and counts exact occupied pixels.
   */
  private measureGeometriesWithCamera(
    geometries: THREE.BufferGeometry[],
    camera: THREE.Camera,
    width: number,
    height: number,
  ): { pixels: number; totalPixels: number; percent: number; buffer: Uint8Array } {
    const { target, buffer } = this.getTargetAndBuffer(width, height);
    const scene = new THREE.Scene();

    for (const geo of geometries) {
      const posAttr = geo.getAttribute('position');
      if (!posAttr || posAttr.count === 0) continue;
      const mesh = new THREE.Mesh(geo, this.maskMaterial);
      mesh.frustumCulled = false;
      scene.add(mesh);
    }

    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setRenderTarget(target);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear(true, true, false);
    this.renderer.render(scene, camera);
    this.renderer.readRenderTargetPixels(target, 0, 0, width, height, buffer);
    this.renderer.setRenderTarget(null);

    let covered = 0;
    const len = buffer.length;
    for (let i = 0; i < len; i += 4) {
      if (buffer[i] > 127) covered++;
    }
    const totalPixels = width * height;
    return {
      pixels: covered,
      totalPixels,
      percent: (covered / totalPixels) * 100,
      buffer,
    };
  }

  measureQuickUnionCover(species: AnalysisSpeciesInput[], probeResolution = 256): number {
    const allGeos: THREE.BufferGeometry[] = [];
    for (const sp of species) {
      allGeos.push(sp.leafGeometry);
      if (sp.stemGeometry) allGeos.push(sp.stemGeometry);
    }
    return this.measureGeometriesWithCamera(
      allGeos,
      this.orthoCam,
      probeResolution,
      probeResolution,
    ).percent;
  }

  private measureCanopyEntries(
    trees: CanopyTreeEntry[],
    width: number,
    height: number,
    woodOnly = false,
  ): { pixels: number; totalPixels: number; percent: number; buffer: Uint8Array } {
    const geos: THREE.BufferGeometry[] = [];
    for (const tr of trees) {
      geos.push(tr.woodGeometry);
      if (!woodOnly) geos.push(tr.leafGeometry);
    }
    return this.measureGeometriesWithCamera(geos, this.canopyCam, width, height);
  }

  measureQuickCanopyCover(
    trees: CanopyTreeEntry[],
    probeWidth = 256,
    probeHeight = 256,
  ): number {
    return this.measureCanopyEntries(trees, probeWidth, probeHeight, false).percent;
  }

  /**
   * Converts a WebGL binary readback buffer (bottom-up) into a top-down 2D canvas data URL.
   */
  private maskBufferToDataUrl(
    srcBuffer: Uint8Array,
    srcW: number,
    srcH: number,
    outW: number,
    outH: number,
    mode: 'binary' | 'tinted',
    tintHex?: string,
    alphaVal = 195,
  ): string {
    this.reusableCanvas.width = outW;
    this.reusableCanvas.height = outH;
    const imgData = this.reusableCtx.createImageData(outW, outH);
    const dst = imgData.data;

    let tr = 24;
    let tg = 32;
    let tb = 28;
    if (mode === 'tinted' && tintHex) {
      const c = new THREE.Color(tintHex);
      tr = Math.round(c.r * 255);
      tg = Math.round(c.g * 255);
      tb = Math.round(c.b * 255);
    }

    const scaleX = srcW / outW;
    const scaleY = srcH / outH;
    for (let y = 0; y < outH; y++) {
      const srcY = Math.min(srcH - 1, Math.floor((outH - 1 - y) * scaleY));
      const srcRowOffset = srcY * srcW * 4;
      const dstRowOffset = y * outW * 4;

      for (let x = 0; x < outW; x++) {
        const srcX = Math.min(srcW - 1, Math.floor(x * scaleX));
        const covered = srcBuffer[srcRowOffset + srcX * 4] > 127;
        const di = dstRowOffset + x * 4;

        if (mode === 'binary') {
          dst[di] = covered ? 18 : 250;
          dst[di + 1] = covered ? 24 : 251;
          dst[di + 2] = covered ? 21 : 252;
          dst[di + 3] = 255;
        } else if (covered) {
          dst[di] = tr;
          dst[di + 1] = tg;
          dst[di + 2] = tb;
          dst[di + 3] = alphaVal;
        } else {
          dst[di] = 0;
          dst[di + 1] = 0;
          dst[di + 2] = 0;
          dst[di + 3] = 0;
        }
      }
    }

    this.reusableCtx.putImageData(imgData, 0, 0);
    return this.reusableCanvas.toDataURL('image/png');
  }

  private renderOrthoVisualSnapshot(
    species: AnalysisSpeciesInput[],
    mode: 'natural' | 'silhouette' | 'speciesColor',
    outRes = 512,
  ): string {
    const { target, buffer } = this.getTargetAndBuffer(outRes, outRes);
    const scene = new THREE.Scene();
    const disposables: THREE.Material[] = [];

    if (mode === 'natural' || mode === 'speciesColor') {
      scene.environment = this.envTexture;
      const sun = new THREE.DirectionalLight(0xfff7e6, 2.2);
      sun.position.set(1.4, 3.2, 1.1);
      scene.add(sun);
      const hemi = new THREE.HemisphereLight(0xdbeafe, 0x8c7b65, 1.1);
      scene.add(hemi);
    }

    const groundGeo = new THREE.PlaneGeometry(1.04, 1.04);
    groundGeo.rotateX(-Math.PI / 2);
    const groundMat =
      mode === 'silhouette'
        ? new THREE.MeshBasicMaterial({ color: 0xf8f7f3 })
        : new THREE.MeshStandardMaterial({
            map: this.textures.soilAlbedoMap,
            roughnessMap: this.textures.soilRoughnessMap,
            roughness: 0.94,
            metalness: 0.0,
          });
    disposables.push(groundMat);
    const groundMesh = new THREE.Mesh(groundGeo, groundMat);
    groundMesh.position.y = -0.002;
    scene.add(groundMesh);

    for (const sp of species) {
      const bp = PLANT_MORPHOLOGY_LIBRARY[sp.prototypeId];
      let leafMat: THREE.Material;
      let stemMat: THREE.Material;

      if (mode === 'silhouette') {
        leafMat = new THREE.MeshBasicMaterial({ color: 0x151a17, side: THREE.DoubleSide });
        stemMat = leafMat;
        disposables.push(leafMat);
      } else if (mode === 'speciesColor') {
        leafMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(sp.speciesColorHex),
          roughness: 0.72,
          metalness: 0.0,
          side: THREE.DoubleSide,
        });
        attachStaticLeafEdgeShader(leafMat, 0.28);
        stemMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(sp.speciesColorHex).multiplyScalar(0.82),
          roughness: 0.82,
          metalness: 0.0,
        });
        disposables.push(leafMat, stemMat);
      } else {
        leafMat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map:
            sp.prototypeId === 'graminoid'
              ? this.textures.grassBladeMap
              : this.textures.leafVeinMap,
          vertexColors: true,
          roughness: bp.roughness,
          metalness: 0.0,
          side: THREE.DoubleSide,
        });
        attachStaticLeafEdgeShader(leafMat, 0.42);
        stemMat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          vertexColors: true,
          roughness: Math.min(0.92, bp.roughness + 0.16),
          metalness: 0.0,
        });
        disposables.push(leafMat, stemMat);
      }

      if (sp.leafGeometry.getAttribute('position')?.count) {
        const lm = new THREE.Mesh(sp.leafGeometry, leafMat);
        lm.frustumCulled = false;
        scene.add(lm);
      }
      if (sp.stemGeometry && sp.stemGeometry.getAttribute('position')?.count) {
        const sm = new THREE.Mesh(sp.stemGeometry, stemMat);
        sm.frustumCulled = false;
        scene.add(sm);
      }
    }

    this.renderer.toneMapping =
      mode === 'silhouette' ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setRenderTarget(target);
    this.renderer.setClearColor(mode === 'silhouette' ? 0xf8f7f3 : 0x9d8e7a, 1);
    this.renderer.clear(true, true, false);
    this.renderer.render(scene, this.orthoCam);
    this.renderer.readRenderTargetPixels(target, 0, 0, outRes, outRes, buffer);
    this.renderer.setRenderTarget(null);

    this.reusableCanvas.width = outRes;
    this.reusableCanvas.height = outRes;
    const imgData = this.reusableCtx.createImageData(outRes, outRes);
    const dst = imgData.data;
    const rowBytes = outRes * 4;
    for (let y = 0; y < outRes; y++) {
      const srcOffset = (outRes - 1 - y) * rowBytes;
      dst.set(buffer.subarray(srcOffset, srcOffset + rowBytes), y * rowBytes);
    }
    this.reusableCtx.putImageData(imgData, 0, 0);
    const url = this.reusableCanvas.toDataURL('image/png');

    groundGeo.dispose();
    for (const m of disposables) m.dispose();
    return url;
  }

  /**
   * Renders an upward zenith perspective visual snapshot of the forest canopy
   * matching the exact 65° FOV 4:3 view used for coverage calculation.
   */
  private renderCanopyVisualSnapshot(
    trees: CanopyTreeEntry[],
    mode: 'natural' | 'silhouette' | 'speciesColor',
    outW = 512,
    outH = 512,
  ): string {
    const { target, buffer } = this.getTargetAndBuffer(outW, outH);
    const scene = new THREE.Scene();
    const disposables: THREE.Material[] = [];

    if (mode !== 'silhouette') {
      scene.environment = this.envTexture;
      const sun = new THREE.DirectionalLight(0xfff7e6, 2.2);
      sun.position.set(8, 28, 6);
      scene.add(sun);
      // Warm bounced understory light + crisp sky skylight so leaf undersides read naturally
      const hemi = new THREE.HemisphereLight(0xd7ecff, 0x6f8256, 1.35);
      scene.add(hemi);
    }

    for (const tr of trees) {
      let woodMat: THREE.Material;
      let leafMat: THREE.Material;

      if (mode === 'silhouette') {
        woodMat = new THREE.MeshBasicMaterial({ color: 0x121714, side: THREE.DoubleSide });
        leafMat = woodMat;
        disposables.push(woodMat);
      } else if (mode === 'speciesColor') {
        woodMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(tr.treeColorHex).multiplyScalar(0.65),
          roughness: 0.85,
          metalness: 0.0,
        });
        leafMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(tr.treeColorHex),
          roughness: 0.72,
          metalness: 0.0,
          side: THREE.DoubleSide,
        });
        disposables.push(woodMat, leafMat);
      } else {
        const isOak = tr.foliageType === 'oak';
        woodMat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: isOak ? this.textures.oakBarkAlbedoMap : this.textures.barkAlbedoMap,
          bumpMap: isOak ? this.textures.oakBarkBumpMap : this.textures.barkBumpMap,
          bumpScale: isOak ? 0.072 : 0.032,
          vertexColors: true,
          roughness: 0.92,
          metalness: 0.0,
        });
        leafMat = createStaticCanopyBacklitLeafMaterial(
          tr.foliageType === 'conifer'
            ? this.textures.canopyConiferNeedleMap
            : isOak
              ? this.textures.canopyOakLeafMap
              : this.textures.canopyLeafBacklitMap,
        );
        disposables.push(woodMat, leafMat);
      }

      if (tr.woodGeometry.getAttribute('position')?.count) {
        const wm = new THREE.Mesh(tr.woodGeometry, woodMat);
        wm.frustumCulled = false;
        scene.add(wm);
      }
      if (tr.leafGeometry.getAttribute('position')?.count) {
        const lm = new THREE.Mesh(tr.leafGeometry, leafMat);
        lm.frustumCulled = false;
        scene.add(lm);
      }
    }

    const skyClear =
      mode === 'silhouette' ? 0xf8f9fa : mode === 'speciesColor' ? 0xedf1f4 : 0xbdd9f2;
    this.renderer.toneMapping =
      mode === 'silhouette' ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.setRenderTarget(target);
    this.renderer.setClearColor(skyClear, 1);
    this.renderer.clear(true, true, false);
    this.renderer.render(scene, this.canopyCam);
    this.renderer.readRenderTargetPixels(target, 0, 0, outW, outH, buffer);
    this.renderer.setRenderTarget(null);

    this.reusableCanvas.width = outW;
    this.reusableCanvas.height = outH;
    const imgData = this.reusableCtx.createImageData(outW, outH);
    const dst = imgData.data;
    const rowBytes = outW * 4;
    for (let y = 0; y < outH; y++) {
      const srcOffset = (outH - 1 - y) * rowBytes;
      dst.set(buffer.subarray(srcOffset, srcOffset + rowBytes), y * rowBytes);
    }
    this.reusableCtx.putImageData(imgData, 0, 0);
    const url = this.reusableCanvas.toDataURL('image/png');

    for (const m of disposables) m.dispose();
    return url;
  }

  /**
   * Full Herbaceous Quadrat 1024x1024 isolated per-species + union coverage calculation.
   */
  analyzeQuadrat(
    species: AnalysisSpeciesInput[],
    resolution = 1024,
  ): CoverageAnalysisResult {
    const t0 = performance.now();
    const outVizRes = 512;

    const speciesMetrics: SpeciesCoverageMetric[] = [];
    const overlayCanvas = document.createElement('canvas');
    overlayCanvas.width = outVizRes;
    overlayCanvas.height = outVizRes;
    const overlayCtx = overlayCanvas.getContext('2d')!;
    const overlayPixels = overlayCtx.createImageData(outVizRes, outVizRes);
    const compData = overlayPixels.data;

    let sumOfSpeciesCover = 0;
    const allGeos: THREE.BufferGeometry[] = [];

    for (const sp of species) {
      const spGeos: THREE.BufferGeometry[] = [sp.leafGeometry];
      if (sp.stemGeometry) spGeos.push(sp.stemGeometry);
      allGeos.push(...spGeos);

      const raw = this.measureGeometriesWithCamera(
        spGeos,
        this.orthoCam,
        resolution,
        resolution,
      );
      sumOfSpeciesCover += raw.percent;

      const binaryMaskUrl = this.maskBufferToDataUrl(
        raw.buffer,
        resolution,
        resolution,
        outVizRes,
        outVizRes,
        'binary',
      );
      const tintedMaskUrl = this.maskBufferToDataUrl(
        raw.buffer,
        resolution,
        resolution,
        outVizRes,
        outVizRes,
        'tinted',
        sp.speciesColorHex,
      );

      const col = new THREE.Color(sp.speciesColorHex);
      const cr = Math.round(col.r * 255);
      const cg = Math.round(col.g * 255);
      const cb = Math.round(col.b * 255);
      const scale = resolution / outVizRes;

      for (let y = 0; y < outVizRes; y++) {
        const srcY = Math.min(resolution - 1, Math.floor((outVizRes - 1 - y) * scale));
        const srcRow = srcY * resolution * 4;
        const dstRow = y * outVizRes * 4;
        for (let x = 0; x < outVizRes; x++) {
          const srcX = Math.min(resolution - 1, Math.floor(x * scale));
          if (raw.buffer[srcRow + srcX * 4] > 127) {
            const di = dstRow + x * 4;
            if (compData[di + 3] === 0) {
              compData[di] = cr;
              compData[di + 1] = cg;
              compData[di + 2] = cb;
              compData[di + 3] = 175;
            } else {
              compData[di] = Math.round(compData[di] * 0.5 + cr * 0.5);
              compData[di + 1] = Math.round(compData[di + 1] * 0.5 + cg * 0.5);
              compData[di + 2] = Math.round(compData[di + 2] * 0.5 + cb * 0.5);
              compData[di + 3] = Math.min(225, compData[di + 3] + 35);
            }
          }
        }
      }

      speciesMetrics.push({
        speciesIndex: sp.index,
        code: sp.code,
        prototypeId: sp.prototypeId,
        speciesColorHex: sp.speciesColorHex,
        actualCover: raw.percent,
        coveredPixels: raw.pixels,
        binaryMaskUrl,
        tintedMaskUrl,
      });
    }

    const unionRaw = this.measureGeometriesWithCamera(
      allGeos,
      this.orthoCam,
      resolution,
      resolution,
    );
    const unionBinaryMaskUrl = this.maskBufferToDataUrl(
      unionRaw.buffer,
      resolution,
      resolution,
      outVizRes,
      outVizRes,
      'binary',
    );

    overlayCtx.putImageData(overlayPixels, 0, 0);
    const compositeOverlayUrl = overlayCanvas.toDataURL('image/png');

    const orthoNaturalUrl = this.renderOrthoVisualSnapshot(species, 'natural', outVizRes);
    const orthoSilhouetteUrl = this.renderOrthoVisualSnapshot(
      species,
      'silhouette',
      outVizRes,
    );
    const orthoSpeciesColorUrl = this.renderOrthoVisualSnapshot(
      species,
      'speciesColor',
      outVizRes,
    );

    const computeTimeMs = performance.now() - t0;

    return {
      resolution,
      totalPixels: unionRaw.totalPixels,
      unionCover: unionRaw.percent,
      unionPixels: unionRaw.pixels,
      sumOfSpeciesCover,
      speciesMetrics,
      orthoNaturalUrl,
      orthoSilhouetteUrl,
      orthoSpeciesColorUrl,
      unionBinaryMaskUrl,
      compositeOverlayUrl,
      computeTimeMs,
    };
  }

  /**
   * Full Forest Canopy 1024x1024 fixed-FOV (65°, 1:1 square) sky-occlusion calculation.
   * Counts exact foliage + branch pixels against open sky pixels (strictly deducting all internal gaps).
   */
  analyzeCanopy(
    trees: CanopyTreeEntry[],
    width = 1024,
    height = 1024,
  ): CanopyAnalysisResult {
    const t0 = performance.now();
    const outW = 512;
    const outH = 512;

    const totalRaw = this.measureCanopyEntries(trees, width, height, false);
    const woodRaw = this.measureCanopyEntries(trees, width, height, true);

    const binaryMaskUrl = this.maskBufferToDataUrl(
      totalRaw.buffer,
      width,
      height,
      outW,
      outH,
      'binary',
    );
    const overlayMaskUrl = this.maskBufferToDataUrl(
      totalRaw.buffer,
      width,
      height,
      outW,
      outH,
      'tinted',
      '#1F7A5C',
      170,
    );

    const zenithNaturalUrl = this.renderCanopyVisualSnapshot(trees, 'natural', outW, outH);
    const zenithSilhouetteUrl = this.renderCanopyVisualSnapshot(trees, 'silhouette', outW, outH);
    const zenithColorUrl = this.renderCanopyVisualSnapshot(trees, 'speciesColor', outW, outH);

    const computeTimeMs = performance.now() - t0;

    return {
      width,
      height,
      totalPixels: totalRaw.totalPixels,
      canopyCover: totalRaw.percent,
      occludedPixels: totalRaw.pixels,
      skyGapPercent: Math.max(0, 100 - totalRaw.percent),
      woodOnlyCover: woodRaw.percent,
      zenithNaturalUrl,
      zenithSilhouetteUrl,
      zenithColorUrl,
      binaryMaskUrl,
      overlayMaskUrl,
      computeTimeMs,
    };
  }

  renderSpeciesThumbnail(prototypeId: PlantPrototypeId, seed: number): string {
    const res = 192;
    const { target, buffer } = this.getTargetAndBuffer(res, res);
    const { leafGeometry, stemGeometry } = buildSpecimenPortraitGeometry(prototypeId, seed);
    const bp = PLANT_MORPHOLOGY_LIBRARY[prototypeId];

    const scene = new THREE.Scene();
    scene.environment = this.envTexture;

    const key = new THREE.DirectionalLight(0xfff6e5, 2.3);
    key.position.set(1.2, 2.4, 1.5);
    scene.add(key);
    const hemi = new THREE.HemisphereLight(0xeef6ff, 0x9c8e78, 1.15);
    scene.add(hemi);

    const leafMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map:
        prototypeId === 'graminoid'
          ? this.textures.grassBladeMap
          : this.textures.leafVeinMap,
      vertexColors: true,
      roughness: bp.roughness,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    attachStaticLeafEdgeShader(leafMat, 0.38);
    const stemMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.82,
      metalness: 0.0,
    });

    const group = new THREE.Group();
    group.add(new THREE.Mesh(leafGeometry, leafMat));
    if (stemGeometry) {
      group.add(new THREE.Mesh(stemGeometry, stemMat));
    }
    scene.add(group);

    const box = new THREE.Box3().setFromObject(group);
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);
    const maxDim = Math.max(size.x, size.y, size.z, 0.08);

    const cam = new THREE.PerspectiveCamera(34, 1, 0.01, 10);
    const dist = maxDim * 1.85;
    const elev = prototypeId === 'basalRosette' || prototypeId === 'prostrateCreeper' ? 0.95 : 0.62;
    cam.position.set(
      center.x + dist * Math.cos(elev) * 0.72,
      center.y + dist * Math.sin(elev),
      center.z + dist * Math.cos(elev) * 0.72,
    );
    cam.lookAt(center);

    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setRenderTarget(target);
    this.renderer.setClearColor(0xf4f2eb, 1);
    this.renderer.clear(true, true, false);
    this.renderer.render(scene, cam);
    this.renderer.readRenderTargetPixels(target, 0, 0, res, res, buffer);
    this.renderer.setRenderTarget(null);

    this.reusableCanvas.width = res;
    this.reusableCanvas.height = res;
    const imgData = this.reusableCtx.createImageData(res, res);
    const dst = imgData.data;
    const rowBytes = res * 4;
    for (let y = 0; y < res; y++) {
      const srcOffset = (res - 1 - y) * rowBytes;
      dst.set(buffer.subarray(srcOffset, srcOffset + rowBytes), y * rowBytes);
    }
    this.reusableCtx.putImageData(imgData, 0, 0);
    const url = this.reusableCanvas.toDataURL('image/png');

    leafGeometry.dispose();
    stemGeometry?.dispose();
    leafMat.dispose();
    stemMat.dispose();
    return url;
  }

  /**
   * 5 synthetic Herbaceous orthographic benchmarks (1024 x 1024).
   */
  runSyntheticBenchmarks(resolution = 1024): CalibrationBenchmarkResult[] {
    const results: CalibrationBenchmarkResult[] = [];
    const tolerance = 0.15;

    // 1. 0.50 x 0.50 m square => 25.00%
    {
      const g = new THREE.PlaneGeometry(0.5, 0.5);
      g.rotateX(-Math.PI / 2);
      g.translate(0, 0.05, 0);
      const m = this.measureGeometriesWithCamera([g], this.orthoCam, resolution, resolution);
      g.dispose();
      const expected = 25.0;
      const err = m.percent - expected;
      results.push({
        id: 'rect25',
        expectedCover: expected,
        measuredCover: m.percent,
        errorPp: err,
        tolerancePp: tolerance,
        passed: Math.abs(err) <= tolerance,
      });
    }

    // 2. r = 0.30 m disk => 28.2743%
    {
      const g = new THREE.CircleGeometry(0.3, 128);
      g.rotateX(-Math.PI / 2);
      g.translate(0, 0.05, 0);
      const m = this.measureGeometriesWithCamera([g], this.orthoCam, resolution, resolution);
      g.dispose();
      const expected = Math.PI * 0.3 * 0.3 * 100;
      const err = m.percent - expected;
      results.push({
        id: 'circle',
        expectedCover: expected,
        measuredCover: m.percent,
        errorPp: err,
        tolerancePp: tolerance,
        passed: Math.abs(err) <= tolerance,
      });
    }

    // 3. Same-species 50% overlap union => 37.50%
    {
      const g1 = new THREE.PlaneGeometry(0.5, 0.5);
      g1.rotateX(-Math.PI / 2);
      g1.translate(-0.125, 0.05, 0);
      const g2 = new THREE.PlaneGeometry(0.5, 0.5);
      g2.rotateX(-Math.PI / 2);
      g2.translate(0.125, 0.08, 0);
      const m = this.measureGeometriesWithCamera([g1, g2], this.orthoCam, resolution, resolution);
      g1.dispose();
      g2.dispose();
      const expected = 37.5;
      const err = m.percent - expected;
      results.push({
        id: 'overlapUnion',
        expectedCover: expected,
        measuredCover: m.percent,
        errorPp: err,
        tolerancePp: tolerance,
        passed: Math.abs(err) <= tolerance,
      });
    }

    // 4. Boundary clipping => 12.50%
    {
      const g = new THREE.PlaneGeometry(0.5, 0.5);
      g.rotateX(-Math.PI / 2);
      g.translate(0.5, 0.05, 0);
      const m = this.measureGeometriesWithCamera([g], this.orthoCam, resolution, resolution);
      g.dispose();
      const expected = 12.5;
      const err = m.percent - expected;
      results.push({
        id: 'boundaryClip',
        expectedCover: expected,
        measuredCover: m.percent,
        errorPp: err,
        tolerancePp: tolerance,
        passed: Math.abs(err) <= tolerance,
      });
    }

    // 5. Occluded understory species B => 25.00%
    {
      const gA = new THREE.PlaneGeometry(0.6, 0.6);
      gA.rotateX(-Math.PI / 2);
      gA.translate(0, 0.22, 0);
      const gB = new THREE.PlaneGeometry(0.5, 0.5);
      gB.rotateX(-Math.PI / 2);
      gB.translate(0, 0.04, 0);

      const mA = this.measureGeometriesWithCamera([gA], this.orthoCam, resolution, resolution);
      const mB = this.measureGeometriesWithCamera([gB], this.orthoCam, resolution, resolution);
      const mUnion = this.measureGeometriesWithCamera(
        [gA, gB],
        this.orthoCam,
        resolution,
        resolution,
      );
      gA.dispose();
      gB.dispose();

      const expectedB = 25.0;
      const err = mB.percent - expectedB;
      const sum = mA.percent + mB.percent;
      results.push({
        id: 'occludedSpeciesB',
        expectedCover: expectedB,
        measuredCover: mB.percent,
        errorPp: err,
        tolerancePp: tolerance,
        passed:
          Math.abs(err) <= tolerance &&
          Math.abs(mA.percent - 36.0) <= tolerance &&
          Math.abs(mUnion.percent - 36.0) <= tolerance,
        extraNote: `A=${mA.percent.toFixed(2)}% · B=${mB.percent.toFixed(2)}% · Union=${mUnion.percent.toFixed(2)}% · Sum=${sum.toFixed(2)}%`,
      });
    }

    return results;
  }

  /**
   * 2 synthetic Canopy upward-perspective benchmarks (1024 x 1024, FOV 65°):
   * proves exact half-sky occlusion (50.00%) and internal sky-gap deduction (64% outer - 25% hole = 39.00%).
   */
  runCanopySyntheticBenchmarks(width = 1024, height = 1024): CalibrationBenchmarkResult[] {
    const results: CalibrationBenchmarkResult[] = [];
    const tolerance = 0.15;
    const distAboveEye = 10.0;
    const yPlane = CANOPY_EYE_HEIGHT_M + distAboveEye;
    const frustumH = 2 * distAboveEye * Math.tan(THREE.MathUtils.degToRad(CANOPY_FOV_DEG * 0.5));
    const frustumW = frustumH * CANOPY_ASPECT;

    // 1. Half-sky occlusion plane covering x in [-frustumW/2, 0] => 50.00%
    {
      const g = new THREE.PlaneGeometry(frustumW * 0.5, frustumH * 1.1);
      g.rotateX(Math.PI / 2);
      g.translate(-frustumW * 0.25, yPlane, 0);
      const m = this.measureGeometriesWithCamera([g], this.canopyCam, width, height);
      g.dispose();
      const expected = 50.0;
      const err = m.percent - expected;
      results.push({
        id: 'canopyHalfSky',
        expectedCover: expected,
        measuredCover: m.percent,
        errorPp: err,
        tolerancePp: tolerance,
        passed: Math.abs(err) <= tolerance,
      });
    }

    // 2. Hollow crown frame: outer 0.8W x 0.8H (64% screen area) minus inner 0.5W x 0.5H sky gap (25%) => 39.00%
    {
      const outerW = frustumW * 0.8;
      const outerH = frustumH * 0.8;
      const innerW = frustumW * 0.5;
      const innerH = frustumH * 0.5;

      const shape = new THREE.Shape();
      shape.moveTo(-outerW / 2, -outerH / 2);
      shape.lineTo(outerW / 2, -outerH / 2);
      shape.lineTo(outerW / 2, outerH / 2);
      shape.lineTo(-outerW / 2, outerH / 2);
      shape.closePath();

      const hole = new THREE.Path();
      hole.moveTo(-innerW / 2, -innerH / 2);
      hole.lineTo(innerW / 2, -innerH / 2);
      hole.lineTo(innerW / 2, innerH / 2);
      hole.lineTo(-innerW / 2, innerH / 2);
      hole.closePath();
      shape.holes.push(hole);

      const g = new THREE.ShapeGeometry(shape);
      g.rotateX(Math.PI / 2);
      g.translate(0, yPlane, 0);
      const m = this.measureGeometriesWithCamera([g], this.canopyCam, width, height);
      g.dispose();
      const expected = 39.0;
      const err = m.percent - expected;
      results.push({
        id: 'canopyHollowFrame',
        expectedCover: expected,
        measuredCover: m.percent,
        errorPp: err,
        tolerancePp: tolerance,
        passed: Math.abs(err) <= tolerance,
      });
    }

    return results;
  }

  runResolutionConvergence(species: SpeciesRenderEntry[]): ResolutionConvergenceRow[] {
    const resolutions = [256, 512, 1024, 2048];
    const rawRows: Array<{
      resolutionLabel: string;
      resolution: number;
      unionCover: number;
      speciesCovers: number[];
      computeTimeMs: number;
    }> = [];

    const allGeos: THREE.BufferGeometry[] = [];
    for (const sp of species) {
      allGeos.push(sp.leafGeometry);
      if (sp.stemGeometry) allGeos.push(sp.stemGeometry);
    }

    for (const res of resolutions) {
      const t0 = performance.now();
      const unionRes = this.measureGeometriesWithCamera(allGeos, this.orthoCam, res, res);
      const spCovers = species.map((sp) => {
        const geos = sp.stemGeometry ? [sp.leafGeometry, sp.stemGeometry] : [sp.leafGeometry];
        return this.measureGeometriesWithCamera(geos, this.orthoCam, res, res).percent;
      });
      const dt = performance.now() - t0;
      rawRows.push({
        resolutionLabel: `${res} × ${res}`,
        resolution: res,
        unionCover: unionRes.percent,
        speciesCovers: spCovers,
        computeTimeMs: dt,
      });
    }

    const refUnion = rawRows[rawRows.length - 1].unionCover;
    return rawRows.map((row) => ({
      ...row,
      deltaFromMaxPp: row.unionCover - refUnion,
    }));
  }

  runCanopyResolutionConvergence(trees: CanopyTreeEntry[]): ResolutionConvergenceRow[] {
    const pairs: Array<[number, number]> = [
      [256, 256],
      [512, 512],
      [1024, 1024],
      [2048, 2048],
    ];

    const rawRows = pairs.map(([w, h]) => {
      const t0 = performance.now();
      const res = this.measureCanopyEntries(trees, w, h, false);
      const dt = performance.now() - t0;
      return {
        resolutionLabel: `${w} × ${h}`,
        resolution: w,
        unionCover: res.percent,
        speciesCovers: [] as number[],
        computeTimeMs: dt,
      };
    });

    const refCover = rawRows[rawRows.length - 1].unionCover;
    return rawRows.map((row) => ({
      ...row,
      deltaFromMaxPp: row.unionCover - refCover,
    }));
  }

  dispose(): void {
    for (const rt of this.renderTargets.values()) {
      rt.dispose();
    }
    this.renderTargets.clear();
    this.readBuffers.clear();
    this.maskMaterial.dispose();
    this.textures.dispose();
    this.envTexture.dispose();
    this.renderer.dispose();
  }
}

let sharedEngine: CoverageAnalysisEngine | null = null;

export function getSharedCoverageEngine(): CoverageAnalysisEngine {
  if (!sharedEngine) {
    sharedEngine = new CoverageAnalysisEngine();
  }
  return sharedEngine;
}
