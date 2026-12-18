import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type {
  CanopyFoliageType,
  CanopyTreeEntry,
  DifficultyLevel,
  GeneratedCanopyScene,
} from '../types/plant';
import {
  CANOPY_ASPECT,
  CANOPY_FOV_DEG,
  getSharedCoverageEngine,
} from './coverageEngine';
import { SeededRNG } from './prng';

const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scaleVec = new THREE.Vector3(1, 1, 1);
const _posVec = new THREE.Vector3();
const _tmpColA = new THREE.Color();
const _tmpColB = new THREE.Color();
const _tmpMid = new THREE.Color();
const _upVec = new THREE.Vector3(0, 1, 0);

/** Distinct stratum/tree palette for Canopy Layer Color Mode */
const STRATUM_COLORS: Record<0 | 1 | 2, string[]> = {
  0: ['#0F9488', '#0284C7'], // Sub-canopy: Teal / Cerulean
  1: ['#D96B27', '#C99700', '#B83280'], // Main canopy: Amber / Ochre / Magenta
  2: ['#4F46E5', '#7C3AED'], // Emergent canopy: Indigo / Violet
};

interface BranchSegmentSpec {
  id: number;
  parentId: number | null;
  points: THREE.Vector3[];
  rStart: number;
  rEnd: number;
  order: number; // 0 = trunk, 1 = primary bough, 2 = secondary, 3 = tertiary, 4 = terminal twig/rachis
  /** Continuous macro wind flexibility inherited from parent branch at attachment point */
  flexStart: number;
  flexEnd: number;
  /** Shared per-tree wind phase so connected joints always move synchronously */
  windPhase: number;
  /** Subtle bark darkening factor (lower shaded limbs darker than sunlit upper twigs) */
  shadeFactor: number;
  /** Optional sculptural bark fluting amplitude (used for deeply furrowed ancient oak trunks/boughs) */
  fluteDepth?: number;
  /** Optional circumferential bark ridge frequency for fluted trunks/boughs */
  ridgeFreq?: number;
}

interface FoliageShootSpec {
  parentBranchId: number;
  /** Terminal twig curve control points (order 4 shoot physically carrying the leaves) */
  points: THREE.Vector3[];
  rStart: number;
  rEnd: number;
  leafScale: number;
  foliageType: CanopyFoliageType;
  /** Continuous macro wind flexibility inherited from parent branch */
  flexStart: number;
  flexEnd: number;
  /** Local tip-flutter amplitude multiplier for leaves/needles on this shoot */
  windFlex: number;
  /** Shared per-tree wind phase */
  windPhase: number;
  seed: number;
  /** Crown exposure (0 = shaded inner crown, 1 = bright outer crown edge) for realistic AO & backlit warmth */
  exposure: number;
  /** Priority rank (0..1) so calibration trims outer/finer shoots smoothly and deterministically */
  priority: number;
  /** Rare botanical Easter egg: whether this shoot bears a small species-appropriate fruit cluster */
  hasFruit?: boolean;
  /** Fruit color tone for rare fruiting trees */
  fruitTone?: 'red' | 'orange' | 'brown';
}

interface UprightConeSpec {
  parentBranchId: number;
  pos: THREE.Vector3;
  radius: number;
  height: number;
  windFlex: number;
  windPhase: number;
  seed: number;
}

interface TreeSkeletonBlueprint {
  index: number;
  stratum: 0 | 1 | 2;
  foliageType: CanopyFoliageType;
  treeColorHex: string;
  crownHeightM: number;
  baseLeafColor: THREE.Color;
  tipLeafColor: THREE.Color;
  barkColor: THREE.Color;
  twigColor: THREE.Color;
  branches: BranchSegmentSpec[];
  shoots: FoliageShootSpec[];
  /** Optional sparse upright Abies cones perched atop upper-whorl boughs */
  uprightCones?: UprightConeSpec[];
}

function getBranchTubularSegs(order: number, fluteDepth?: number): number {
  const isSculpted = (fluteDepth ?? 0) > 0.05;
  if (order === 0) return isSculpted ? 14 : 10;
  if (order === 1) return isSculpted ? 13 : 10;
  if (order === 2) return isSculpted ? 9 : 8;
  if (order === 3) return 6;
  return 5;
}

/**
 * Exact piecewise-linear centerline matching the rendered rings of `buildBranchTube`.
 * Sampling child branches, shoots, petioles, needles, and fruits on `BranchSpine` instead of
 * the smooth CatmullRomCurve3 eliminates chord-to-curve sagitta gaps on curved branches/twigs.
 */
class BranchSpine {
  private readonly nodes: THREE.Vector3[];
  private readonly segs: number;
  private totalLength = -1;

  constructor(points: THREE.Vector3[], order: number, fluteDepth?: number) {
    this.segs = getBranchTubularSegs(order, fluteDepth);
    const curve = new THREE.CatmullRomCurve3(points);
    this.nodes = new Array(this.segs + 1);
    for (let i = 0; i <= this.segs; i++) {
      this.nodes[i] = curve.getPointAt(i / this.segs);
    }
  }

  getPointAt(t: number, target = new THREE.Vector3()): THREE.Vector3 {
    const tc = Math.max(0, Math.min(1, t));
    const f = tc * this.segs;
    const i0 = Math.min(this.segs - 1, Math.floor(f));
    const alpha = f - i0;
    return target.copy(this.nodes[i0]).lerp(this.nodes[i0 + 1], alpha);
  }

  getTangentAt(t: number, target = new THREE.Vector3()): THREE.Vector3 {
    const tc = Math.max(0, Math.min(1, t));
    const f = tc * this.segs;
    const i0 = Math.min(this.segs - 1, Math.floor(f));
    target.subVectors(this.nodes[i0 + 1], this.nodes[i0]);
    if (target.lengthSq() < 1e-8) {
      return target.set(0, 1, 0);
    }
    return target.normalize();
  }

  getLength(): number {
    if (this.totalLength < 0) {
      let sum = 0;
      for (let i = 0; i < this.segs; i++) {
        sum += this.nodes[i].distanceTo(this.nodes[i + 1]);
      }
      this.totalLength = sum;
    }
    return this.totalLength;
  }
}

function sampleTaperedRadius(rStart: number, rEnd: number, t: number): number {
  const tc = Math.max(0, Math.min(1, t));
  return rStart + (rEnd - rStart) * Math.pow(tc, 0.88);
}

function sampleLinearFlex(flexStart: number, flexEnd: number, t: number): number {
  const tc = Math.max(0, Math.min(1, t));
  return flexStart + (flexEnd - flexStart) * tc;
}

/**
 * Builds a smooth, organic tapered woody branch tube with matching vertex attributes
 * (position, normal, uv, color, aWindParam[vec3]) and subtle longitudinal bark shading.
 */
function buildBranchTube(
  spec: BranchSegmentSpec,
  barkColor: THREE.Color,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(spec.points);
  const isSculpted = (spec.fluteDepth ?? 0) > 0.05;
  const tubularSegs = getBranchTubularSegs(spec.order, spec.fluteDepth);
  const radialSegs =
    spec.order === 0
      ? isSculpted
        ? 12
        : 10
      : spec.order === 1
        ? isSculpted
          ? 10
          : 8
        : spec.order === 2
          ? isSculpted
            ? 7
            : 6
          : spec.order === 3
            ? 5
            : 4;

  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const hasEndCap = spec.rEnd >= 0.005;
  const ringVertCount = (tubularSegs + 1) * (radialSegs + 1);
  const vertCount = ringVertCount + (hasEndCap ? 1 : 0);
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);
  const windParams = new Float32Array(vertCount * 3);

  const P = new THREE.Vector3();
  const N = new THREE.Vector3();
  const B = new THREE.Vector3();

  const approxLen = curve.getLength();
  const vRepeat = Math.max(
    1.0,
    approxLen * (spec.order <= 1 ? (isSculpted ? 1.85 : 1.4) : 2.2),
  );
  const fluteAmp = spec.fluteDepth ?? (spec.order <= 1 ? 0.045 : 0);
  const ridgeFreq = spec.ridgeFreq ?? 3;

  let vIdx = 0;
  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    curve.getPointAt(t, P);
    N.copy(frames.normals[i]);
    B.copy(frames.binormals[i]);

    // Natural root flare near trunk base + smooth power taper along limbs
    const flare =
      spec.order === 0 && t < 0.24
        ? 1 + (isSculpted ? 0.36 : 0.28) * Math.pow(1 - t / 0.24, 2)
        : 1;
    const rad = sampleTaperedRadius(spec.rStart, spec.rEnd, t) * flare;
    const flex = sampleLinearFlex(spec.flexStart, spec.flexEnd, t);
    const barkShade = spec.shadeFactor * (0.76 + 0.28 * t);

    for (let j = 0; j <= radialSegs; j++) {
      const v = (j / radialSegs) * Math.PI * 2;
      const sinV = Math.sin(v);
      const cosV = -Math.cos(v);
      // Organic sculptural bark fluting & deep crevice shading on trunks & main boughs
      let flute = 1;
      let creviceShade = 1;
      if (fluteAmp > 0) {
        const wave = isSculpted
          ? 0.65 * Math.sin(v * ridgeFreq + t * 4.2 + spec.windPhase) +
            0.35 * Math.cos(v * (ridgeFreq + 2) - t * 2.8 + spec.windPhase * 0.7)
          : Math.sin(v * ridgeFreq + t * 5.0 + spec.windPhase);
        flute = 1 + fluteAmp * wave;
        if (isSculpted) {
          creviceShade = 0.88 + 0.16 * (wave * 0.5 + 0.5);
        }
      }
      const rEff = rad * flute;

      positions[vIdx * 3] = P.x + rEff * (cosV * N.x + sinV * B.x);
      positions[vIdx * 3 + 1] = P.y + rEff * (cosV * N.y + sinV * B.y);
      positions[vIdx * 3 + 2] = P.z + rEff * (cosV * N.z + sinV * B.z);

      uvs[vIdx * 2] = j / radialSegs;
      uvs[vIdx * 2 + 1] = t * vRepeat;

      const finalShade = barkShade * creviceShade;
      colors[vIdx * 3] = Math.min(1, barkColor.r * finalShade);
      colors[vIdx * 3 + 1] = Math.min(1, barkColor.g * finalShade);
      colors[vIdx * 3 + 2] = Math.min(1, barkColor.b * finalShade);

      windParams[vIdx * 3] = flex;
      windParams[vIdx * 3 + 1] = spec.windPhase;
      windParams[vIdx * 3 + 2] = 0.0;
      vIdx++;
    }
  }

  const indices: number[] = [];
  const stride = radialSegs + 1;
  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  // Smooth rounded apex cap on thick trunk/limb ends so crotches never show open hollow pipes
  if (hasEndCap) {
    const tipTan = frames.tangents[tubularSegs];
    const capLift = spec.rEnd * 0.42;
    positions[vIdx * 3] = P.x + tipTan.x * capLift;
    positions[vIdx * 3 + 1] = P.y + tipTan.y * capLift;
    positions[vIdx * 3 + 2] = P.z + tipTan.z * capLift;
    uvs[vIdx * 2] = 0.5;
    uvs[vIdx * 2 + 1] = vRepeat;
    const endShade = spec.shadeFactor * 1.02;
    colors[vIdx * 3] = Math.min(1, barkColor.r * endShade);
    colors[vIdx * 3 + 1] = Math.min(1, barkColor.g * endShade);
    colors[vIdx * 3 + 2] = Math.min(1, barkColor.b * endShade);
    windParams[vIdx * 3] = spec.flexEnd;
    windParams[vIdx * 3 + 1] = spec.windPhase;
    windParams[vIdx * 3 + 2] = 0.0;

    const lastRingOffset = tubularSegs * stride;
    for (let j = 0; j < radialSegs; j++) {
      indices.push(lastRingOffset + j, vIdx, lastRingOffset + j + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aWindParam', new THREE.BufferAttribute(windParams, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a sleek 3-sided tapered petiole connecting a twig node directly to a leaf base,
 * inset slightly at both ends so the petiole sockets solidly into both twig and blade midrib.
 */
function buildPetiolePrism(
  start: THREE.Vector3,
  end: THREE.Vector3,
  rStart: number,
  rEnd: number,
  twigColor: THREE.Color,
  flexStart: number,
  flexEnd: number,
  windPhase: number,
): THREE.BufferGeometry {
  const dir = end.clone().sub(start);
  const len = dir.length();
  if (len < 1e-4) {
    dir.set(0, 0, 1);
  } else {
    dir.divideScalar(len);
  }

  // Slight positive overlap into both parent twig and child blade/fruit base
  const pStart = start.clone().addScaledVector(dir, -0.0025);
  const pEnd = end.clone().addScaledVector(dir, 0.0025);

  const refAxis = Math.abs(dir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : _upVec;
  const sideA = new THREE.Vector3().crossVectors(dir, refAxis).normalize();
  const sideB = new THREE.Vector3().crossVectors(dir, sideA).normalize();

  const positions = new Float32Array(6 * 3);
  const uvs = new Float32Array(6 * 2);
  const colors = new Float32Array(6 * 3);
  const windParams = new Float32Array(6 * 3);

  for (let ring = 0; ring < 2; ring++) {
    const p = ring === 0 ? pStart : pEnd;
    const r = ring === 0 ? rStart : rEnd;
    const w = ring === 0 ? flexStart : flexEnd;
    const shade = ring === 0 ? 0.85 : 1.02;

    for (let k = 0; k < 3; k++) {
      const ang = (k / 3) * Math.PI * 2;
      const ca = Math.cos(ang) * r;
      const sa = Math.sin(ang) * r;
      const idx = ring * 3 + k;

      positions[idx * 3] = p.x + sideA.x * ca + sideB.x * sa;
      positions[idx * 3 + 1] = p.y + sideA.y * ca + sideB.y * sa;
      positions[idx * 3 + 2] = p.z + sideA.z * ca + sideB.z * sa;

      uvs[idx * 2] = k / 3;
      uvs[idx * 2 + 1] = ring;

      colors[idx * 3] = Math.min(1, twigColor.r * shade);
      colors[idx * 3 + 1] = Math.min(1, twigColor.g * shade);
      colors[idx * 3 + 2] = Math.min(1, twigColor.b * shade);

      windParams[idx * 3] = w;
      windParams[idx * 3 + 1] = windPhase;
      windParams[idx * 3 + 2] = 0.0;
    }
  }

  const indices = [
    0, 3, 1, 1, 3, 4,
    1, 4, 2, 2, 4, 5,
    2, 5, 0, 0, 5, 3,
  ];

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aWindParam', new THREE.BufferAttribute(windParams, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * High-resolution curved ovate/elliptic broadleaf tree blade (Camphor / Beech / Birch / Laurel):
 * 7 longitudinal rows x 3 cols (21 vertices) with fine sawtooth serrations, acuminate drip tip,
 * natural midrib V-cupping, asymmetric lateral curve, and smooth chlorophyll gradient.
 */
function buildDetailedBroadleaf(
  length: number,
  maxHalfWidth: number,
  arch: number,
  lateralCurve: number,
  serrateDepth: number,
  baseColor: THREE.Color,
  tipColor: THREE.Color,
  baseMacroFlex: number,
  tipFlutterAmp: number,
  windPhase: number,
  seed: number,
): THREE.BufferGeometry {
  const lSegs = 6;
  const wCols = 3; // left margin, midrib, right margin
  const vertCount = (lSegs + 1) * wCols;

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);
  const windParams = new Float32Array(vertCount * 3);

  const uVals = [-1, 0, 1];
  let vIdx = 0;

  for (let iy = 0; iy <= lSegs; iy++) {
    const t = iy / lSegs;
    // Graceful ovate-acuminate botanical silhouette (full lower-mid belly + slender drip tip)
    let wProfile =
      t <= 0 || t >= 1
        ? 0.012
        : Math.pow(t, 0.54) * Math.pow(1 - t, 1.05) * 2.75;
    if (t > 0.78 && t < 0.99) {
      // Fine acuminate drip tip
      wProfile *= 0.85 + 0.15 * Math.cos(((t - 0.78) / 0.22) * Math.PI);
    }
    // Crisp botanical serration along mid-blade
    if (serrateDepth > 0 && t > 0.14 && t < 0.88) {
      const tooth = (iy % 2 === 0 ? 1 : -0.65) * serrateDepth;
      wProfile *= 1 + tooth;
    }

    const halfW = maxHalfWidth * Math.max(0.01, wProfile);
    const archY = Math.sin(t * Math.PI * 0.78) * length * 0.12 - t * t * arch * length * 0.36;
    const xDrift = t * t * lateralCurve * length * 0.22;
    const zPos = t * length;

    _tmpMid.copy(baseColor).lerp(tipColor, Math.pow(t, 0.85));
    const macroFlex = baseMacroFlex + 0.05 * t;
    const tipFlutter = tipFlutterAmp * Math.pow(t, 1.35);

    for (let ix = 0; ix < wCols; ix++) {
      const u = uVals[ix];
      const absU = Math.abs(u);
      // Natural midrib V-cupping + slight margin wave
      const cupY =
        absU * maxHalfWidth * 0.24 +
        (absU > 0.5 ? Math.sin(t * Math.PI * 4 + seed + u) * maxHalfWidth * 0.05 : 0);

      positions[vIdx * 3] = xDrift + u * halfW;
      positions[vIdx * 3 + 1] = archY + cupY;
      positions[vIdx * 3 + 2] = zPos;

      uvs[vIdx * 2] = (u + 1) * 0.5;
      uvs[vIdx * 2 + 1] = t;

      // Subtle midrib darkening for backlit contrast & luminous leaf margin
      const veinShade = absU < 0.1 ? 0.9 : 1.05;
      colors[vIdx * 3] = Math.min(1, _tmpMid.r * veinShade);
      colors[vIdx * 3 + 1] = Math.min(1, _tmpMid.g * veinShade);
      colors[vIdx * 3 + 2] = Math.min(1, _tmpMid.b * veinShade);

      windParams[vIdx * 3] = macroFlex;
      windParams[vIdx * 3 + 1] = windPhase;
      windParams[vIdx * 3 + 2] = tipFlutter;
      vIdx++;
    }
  }

  const indices: number[] = [];
  for (let iy = 0; iy < lSegs; iy++) {
    for (let ix = 0; ix < wCols - 1; ix++) {
      const a = iy * wCols + ix;
      const b = a + 1;
      const c = (iy + 1) * wCols + ix;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aWindParam', new THREE.BufferAttribute(windParams, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * High-resolution 3D-sculpted Quercus robur (European / Pedunculate Oak) leaf:
 * 16 longitudinal rows x 5 transverse columns (80 vertices) forming:
 * - Authentic narrow auriculate ("eared") base hugging the short sessile petiole
 * - 4–5 asymmetric smoothly rounded sinuate lobe pairs with deep U-shaped sinuses
 * - Concave central midrib furrow, plump convex leathery lobe domes (u = ±0.5),
 *   and gently undulating recurved margins (u = ±1.0) catching overhead & backlit light.
 */
function buildDetailedOakLeaf(
  length: number,
  maxHalfWidth: number,
  arch: number,
  baseColor: THREE.Color,
  tipColor: THREE.Color,
  baseMacroFlex: number,
  tipFlutterAmp: number,
  windPhase: number,
  seed: number,
): THREE.BufferGeometry {
  const lSegs = 15;
  const wCols = 5;
  const vertCount = (lSegs + 1) * wCols;

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);
  const windParams = new Float32Array(vertCount * 3);

  // Authentic Quercus robur left/right lobe stagger & gentle blade sweep
  const leftPhase = 0.16 * Math.sin(seed * 1.3);
  const rightPhase = -0.16 * Math.cos(seed * 1.9);
  const lateralCurve = 0.085 * Math.sin(seed * 2.1);
  const lobeFreq = 4.35 + 0.45 * Math.sin(seed * 0.77);

  const sampleOakSideWidth = (t: number, sidePhase: number, sideSeed: number): number => {
    if (t <= 0.001) return 0.032;
    if (t >= 0.999) return 0.024;

    // Characteristic Quercus robur auriculate ("eared") basal flare near t = 0.03–0.11
    const auricle =
      t < 0.13
        ? Math.sin(Math.min(1, t / 0.13) * Math.PI) * 0.14
        : 0;

    // Classic obovate Quercus robur macro-envelope: narrow auriculate base -> widest at upper 2/3 -> broad rounded apex
    const macro = Math.pow(t, 0.58) * Math.pow(1 - t * 0.91, 0.42) * 1.66;

    // Broadly rounded terminal apical lobe (t > 0.85)
    if (t > 0.85) {
      const uTip = (t - 0.85) / 0.15;
      const tipCap = Math.sqrt(Math.max(0.002, 1 - uTip * uTip));
      return Math.max(0.024, 0.39 * tipCap * (0.93 + 0.12 * Math.sin(sideSeed)));
    }

    // 4–5 smooth rounded sinuate lobe pairs separated by deep curved U-shaped sinuses
    const waveArg = (t - 0.1 + sidePhase * 0.065) * Math.PI * 2 * lobeFreq;
    const sinWave = Math.sin(waveArg);
    const smoothLobe = Math.pow(Math.max(0, sinWave * 0.5 + 0.5), 0.7);

    const lobeStrength = Math.min(1, Math.max(0, (t - 0.07) / 0.13));
    const sinusFloor = 0.31;
    const lobeFactor =
      (1 - lobeStrength) * 0.52 + lobeStrength * (sinusFloor + (1 - sinusFloor) * smoothLobe);
    const organicJitter = 0.91 + 0.16 * Math.sin(t * 16.0 + sideSeed);

    return Math.min(1.08, Math.max(0.032, macro * lobeFactor * organicJitter + auricle));
  };

  const uVals = [-1, -0.5, 0, 0.5, 1];
  let vIdx = 0;

  for (let iy = 0; iy <= lSegs; iy++) {
    const t = iy / lSegs;
    const leftHalfW = maxHalfWidth * sampleOakSideWidth(t, leftPhase, seed + 3.1);
    const rightHalfW = maxHalfWidth * sampleOakSideWidth(t, rightPhase, seed + 8.7);
    const archY =
      Math.sin(t * Math.PI * 0.78) * length * 0.115 - t * t * arch * length * 0.31;
    const xDrift = t * t * lateralCurve * length;
    const zPos = t * length;

    _tmpMid.copy(baseColor).lerp(tipColor, Math.pow(t, 0.78));
    const macroFlex = baseMacroFlex + 0.05 * t;
    const tipFlutter = tipFlutterAmp * Math.pow(t, 1.35);

    for (let ix = 0; ix < wCols; ix++) {
      const u = uVals[ix];
      const absU = Math.abs(u);
      const halfW = u < 0 ? leftHalfW : u > 0 ? rightHalfW : 0;

      // Sculpted 5-column leathery Quercus robur cross-section:
      // concave midrib channel (u=0) -> plump convex lobe dome (u=±0.5) -> undulating margin (u=±1)
      let crossY = 0;
      if (absU < 0.1) {
        crossY = -maxHalfWidth * 0.045;
      } else if (absU < 0.75) {
        crossY = maxHalfWidth * 0.135;
      } else {
        const lobeRipple =
          Math.sin(t * Math.PI * 8.5 + seed + u * 1.2) * maxHalfWidth * 0.068;
        crossY = maxHalfWidth * 0.105 + lobeRipple;
      }

      positions[vIdx * 3] = xDrift + u * halfW;
      positions[vIdx * 3 + 1] = archY + crossY;
      positions[vIdx * 3 + 2] = zPos;

      // Map UV proportionally to actual lobe width so craspedodromous lateral veins hit each lobe tip
      const uvHalf =
        u < 0 ? u * (leftHalfW / maxHalfWidth) : u > 0 ? u * (rightHalfW / maxHalfWidth) : 0;
      uvs[vIdx * 2] = Math.max(0.01, Math.min(0.99, 0.5 + uvHalf * 0.49));
      uvs[vIdx * 2 + 1] = t;

      // Deep shadowed midrib furrow -> rich leathery mid-blade -> luminous sunlit lobe rims
      const marginBoost = absU < 0.1 ? 0.89 : absU < 0.75 ? 1.0 : 1.11;
      colors[vIdx * 3] = Math.min(1, _tmpMid.r * marginBoost);
      colors[vIdx * 3 + 1] = Math.min(1, _tmpMid.g * marginBoost);
      colors[vIdx * 3 + 2] = Math.min(1, _tmpMid.b * marginBoost);

      windParams[vIdx * 3] = macroFlex;
      windParams[vIdx * 3 + 1] = windPhase;
      windParams[vIdx * 3 + 2] = tipFlutter;
      vIdx++;
    }
  }

  const indices: number[] = [];
  for (let iy = 0; iy < lSegs; iy++) {
    for (let ix = 0; ix < wCols - 1; ix++) {
      const a = iy * wCols + ix;
      const b = a + 1;
      const c = (iy + 1) * wCols + ix;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aWindParam', new THREE.BufferAttribute(windParams, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * High-resolution 5-lobed Palmate Maple / Sweetgum leaf (Acer / Liquidambar):
 * Built with 2 radial rings and 35 angular samples creating smooth curved sinuses,
 * sharp acuminate lobe tips, secondary shoulder teeth, and graceful palmate cupping.
 */
function buildDetailedPalmateLeaf(
  radius: number,
  arch: number,
  baseColor: THREE.Color,
  tipColor: THREE.Color,
  baseMacroFlex: number,
  tipFlutterAmp: number,
  windPhase: number,
  seed: number,
): THREE.BufferGeometry {
  const lobeCount = 5;
  const radialSteps = 2;
  const angularSteps = lobeCount * 7; // 35 crisp steps around 5 lobes + deep curved sinuses
  const fanSpan = Math.PI * 1.56;
  const startAngle = -fanSpan * 0.5;

  const lobeScales = [0.64, 0.92, 1.06, 0.92, 0.64].map(
    (s, idx) => s * (0.94 + 0.12 * Math.abs(Math.sin(seed + idx * 1.7))),
  );

  const vertCount = 1 + radialSteps * (angularSteps + 1);
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);
  const windParams = new Float32Array(vertCount * 3);

  // Center petiole attachment vertex: strictly locked to petiole tip (tipFlutter = 0)
  positions[0] = 0;
  positions[1] = 0;
  positions[2] = 0;
  uvs[0] = 0.5;
  uvs[1] = 0.14;
  colors[0] = baseColor.r * 0.92;
  colors[1] = baseColor.g * 0.92;
  colors[2] = baseColor.b * 0.92;
  windParams[0] = baseMacroFlex;
  windParams[1] = windPhase;
  windParams[2] = 0.0;

  let vIdx = 1;
  for (let rStep = 1; rStep <= radialSteps; rStep++) {
    const rFrac = rStep / radialSteps; // 0.5, 1.0
    _tmpMid.copy(baseColor).lerp(tipColor, Math.pow(rFrac, 0.85));
    const macroFlex = baseMacroFlex + 0.05 * rFrac;
    const tipFlutter = tipFlutterAmp * Math.pow(rFrac, 1.35);

    for (let aStep = 0; aStep <= angularSteps; aStep++) {
      const aFrac = aStep / angularSteps;
      const angle = startAngle + aFrac * fanSpan;

      const lobePos = aFrac * lobeCount;
      const lobeIdx = Math.min(lobeCount - 1, Math.floor(lobePos));
      const localPhase = lobePos - lobeIdx; // 0..1 across one lobe

      // Crisp curved maple lobe envelope with deep U-sinus + subtle side-shoulder serration
      const lobeSin = Math.sin(localPhase * Math.PI);
      const sharpTip = Math.pow(Math.max(0, lobeSin), 0.58);
      const shoulderTooth =
        Math.sin(localPhase * Math.PI * 3) * 0.08 * Math.pow(Math.max(0, lobeSin), 1.4);
      const outerR = radius * lobeScales[lobeIdx] * (0.28 + 0.72 * sharpTip + shoulderTooth);

      const r = outerR * rFrac;
      const x = Math.sin(angle) * r;
      const z = Math.cos(angle) * r;
      // Gentle palmate cupping + slight downward tip droop
      const y =
        Math.sin(rFrac * Math.PI * 0.75) * radius * 0.09 -
        rFrac * rFrac * arch * radius * 0.24 -
        (1 - sharpTip) * radius * 0.025 * rFrac;

      positions[vIdx * 3] = x;
      positions[vIdx * 3 + 1] = y;
      positions[vIdx * 3 + 2] = z;

      uvs[vIdx * 2] = Math.max(0.02, Math.min(0.98, 0.5 + x / (radius * 2.15)));
      uvs[vIdx * 2 + 1] = Math.max(0.02, Math.min(0.98, 0.22 + (z / (radius * 1.55)) * 0.72));

      // Slightly brighter tips, crisp palmate primary veins darkened slightly at center
      const shade = 0.96 + 0.09 * rFrac * sharpTip;
      colors[vIdx * 3] = Math.min(1, _tmpMid.r * shade);
      colors[vIdx * 3 + 1] = Math.min(1, _tmpMid.g * shade);
      colors[vIdx * 3 + 2] = Math.min(1, _tmpMid.b * shade);

      windParams[vIdx * 3] = macroFlex;
      windParams[vIdx * 3 + 1] = windPhase;
      windParams[vIdx * 3 + 2] = tipFlutter;
      vIdx++;
    }
  }

  const indices: number[] = [];
  const ringStride = angularSteps + 1;
  // Center fan -> inner ring
  for (let a = 0; a < angularSteps; a++) {
    indices.push(0, 1 + a, 1 + a + 1);
  }
  // Inner ring -> outer ring
  for (let a = 0; a < angularSteps; a++) {
    const i0 = 1 + a;
    const i1 = 1 + a + 1;
    const o0 = 1 + ringStride + a;
    const o1 = 1 + ringStride + a + 1;
    indices.push(i0, o0, i1, i1, o0, o1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aWindParam', new THREE.BufferAttribute(windParams, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Slender curved lanceolate leaflet for Pinnate-Compound tree crowns (Ash / Acacia / Golden Rain Tree).
 */
function buildCompoundLeaflet(
  length: number,
  maxHalfWidth: number,
  arch: number,
  baseColor: THREE.Color,
  tipColor: THREE.Color,
  baseMacroFlex: number,
  tipFlutterAmp: number,
  windPhase: number,
): THREE.BufferGeometry {
  const lSegs = 4;
  const wCols = 3;
  const vertCount = (lSegs + 1) * wCols;

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);
  const windParams = new Float32Array(vertCount * 3);

  const uVals = [-1, 0, 1];
  let vIdx = 0;

  for (let iy = 0; iy <= lSegs; iy++) {
    const t = iy / lSegs;
    const profile =
      t <= 0 || t >= 1 ? 0.015 : Math.pow(t, 0.56) * Math.pow(1 - t, 1.15) * 2.9;
    const halfW = maxHalfWidth * profile;
    const archY = Math.sin(t * Math.PI * 0.72) * length * 0.09 - t * t * arch * length * 0.28;
    const zPos = t * length;

    _tmpMid.copy(baseColor).lerp(tipColor, t);
    const macroFlex = baseMacroFlex + 0.045 * t;
    const tipFlutter = tipFlutterAmp * Math.pow(t, 1.3);

    for (let ix = 0; ix < wCols; ix++) {
      const u = uVals[ix];
      const absU = Math.abs(u);
      positions[vIdx * 3] = u * halfW;
      positions[vIdx * 3 + 1] = archY + absU * maxHalfWidth * 0.22;
      positions[vIdx * 3 + 2] = zPos;

      uvs[vIdx * 2] = (u + 1) * 0.5;
      uvs[vIdx * 2 + 1] = t;

      const shade = absU < 0.1 ? 0.9 : 1.05;
      colors[vIdx * 3] = Math.min(1, _tmpMid.r * shade);
      colors[vIdx * 3 + 1] = Math.min(1, _tmpMid.g * shade);
      colors[vIdx * 3 + 2] = Math.min(1, _tmpMid.b * shade);

      windParams[vIdx * 3] = macroFlex;
      windParams[vIdx * 3 + 1] = windPhase;
      windParams[vIdx * 3 + 2] = tipFlutter;
      vIdx++;
    }
  }

  const indices: number[] = [];
  for (let iy = 0; iy < lSegs; iy++) {
    for (let ix = 0; ix < wCols - 1; ix++) {
      const a = iy * wCols + ix;
      const b = a + 1;
      const c = (iy + 1) * wCols + ix;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aWindParam', new THREE.BufferAttribute(windParams, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

const _needleRight = new THREE.Vector3();
const _needleUp = new THREE.Vector3();
const _needleFwd = new THREE.Vector3();

/**
 * High-speed batched builder for slender flat linear Abies (Fir / 冷杉) needles:
 * Packs hundreds of ultra-fine, densely crowded needles per shoot directly into one
 * BufferGeometry (4 vertices / 2 triangles per needle) so a single fir tree can render
 * 35,000+ crisp individual needles effortlessly at 60 FPS with zero GC overhead.
 */
class FirNeedleBatcher {
  private readonly positions: Float32Array;
  private readonly normals: Float32Array;
  private readonly uvs: Float32Array;
  private readonly colors: Float32Array;
  private readonly windParams: Float32Array;
  private readonly indices: Uint32Array;
  private vCount = 0;
  private iCount = 0;
  private readonly maxNeedles: number;

  constructor(maxNeedles: number) {
    this.maxNeedles = maxNeedles;
    const maxVerts = maxNeedles * 4;
    this.positions = new Float32Array(maxVerts * 3);
    this.normals = new Float32Array(maxVerts * 3);
    this.uvs = new Float32Array(maxVerts * 2);
    this.colors = new Float32Array(maxVerts * 3);
    this.windParams = new Float32Array(maxVerts * 3);
    this.indices = new Uint32Array(maxNeedles * 6);
  }

  addNeedle(
    origin: THREE.Vector3,
    pitch: number,
    yaw: number,
    roll: number,
    length: number,
    halfWidth: number,
    arch: number,
    baseColor: THREE.Color,
    tipColor: THREE.Color,
    baseMacroFlex: number,
    tipFlutterAmp: number,
    windPhase: number,
  ): void {
    if (this.vCount / 4 >= this.maxNeedles) return;

    _euler.set(pitch, yaw, roll, 'YXZ');
    _quat.setFromEuler(_euler);

    _needleRight.set(1, 0, 0).applyQuaternion(_quat);
    _needleUp.set(0, 1, 0).applyQuaternion(_quat);
    _needleFwd.set(0, 0, 1).applyQuaternion(_quat);

    const baseHW = halfWidth * 0.62;
    const tipHW = halfWidth * 0.88;
    const tipLift = length * arch * 0.14;

    // Seat needle base 2.5 mm inside the twig spine so needles emerge cleanly from the bark
    const embed = 0.0025;
    const ox = origin.x - _needleFwd.x * embed;
    const oy = origin.y - _needleFwd.y * embed;
    const oz = origin.z - _needleFwd.z * embed;

    const tipX = origin.x + _needleFwd.x * length + _needleUp.x * tipLift;
    const tipY = origin.y + _needleFwd.y * length + _needleUp.y * tipLift;
    const tipZ = origin.z + _needleFwd.z * length + _needleUp.z * tipLift;

    const rx = _needleRight.x;
    const ry = _needleRight.y;
    const rz = _needleRight.z;
    const nx = _needleUp.x;
    const ny = _needleUp.y;
    const nz = _needleUp.z;

    const v0 = this.vCount;
    const p = this.positions;
    const n = this.normals;
    const u = this.uvs;
    const c = this.colors;
    const w = this.windParams;

    // v0: base-left (strictly anchored to twig macroFlex with 0 tipFlutter)
    let o3 = v0 * 3;
    let o2 = v0 * 2;
    p[o3] = ox - rx * baseHW;
    p[o3 + 1] = oy - ry * baseHW;
    p[o3 + 2] = oz - rz * baseHW;
    n[o3] = nx;
    n[o3 + 1] = ny;
    n[o3 + 2] = nz;
    u[o2] = 0;
    u[o2 + 1] = 0;
    c[o3] = Math.min(1, baseColor.r);
    c[o3 + 1] = Math.min(1, baseColor.g);
    c[o3 + 2] = Math.min(1, baseColor.b);
    w[o3] = baseMacroFlex;
    w[o3 + 1] = windPhase;
    w[o3 + 2] = 0.0;

    // v1: base-right
    o3 += 3;
    o2 += 2;
    p[o3] = ox + rx * baseHW;
    p[o3 + 1] = oy + ry * baseHW;
    p[o3 + 2] = oz + rz * baseHW;
    n[o3] = nx;
    n[o3 + 1] = ny;
    n[o3 + 2] = nz;
    u[o2] = 1;
    u[o2 + 1] = 0;
    c[o3] = Math.min(1, baseColor.r);
    c[o3 + 1] = Math.min(1, baseColor.g);
    c[o3 + 2] = Math.min(1, baseColor.b);
    w[o3] = baseMacroFlex;
    w[o3 + 1] = windPhase;
    w[o3 + 2] = 0.0;

    // v2: tip-left (blunt Abies apex)
    o3 += 3;
    o2 += 2;
    p[o3] = tipX - rx * tipHW;
    p[o3 + 1] = tipY - ry * tipHW;
    p[o3 + 2] = tipZ - rz * tipHW;
    n[o3] = nx;
    n[o3 + 1] = ny;
    n[o3 + 2] = nz;
    u[o2] = 0;
    u[o2 + 1] = 1;
    c[o3] = Math.min(1, tipColor.r);
    c[o3 + 1] = Math.min(1, tipColor.g);
    c[o3 + 2] = Math.min(1, tipColor.b);
    w[o3] = baseMacroFlex + 0.03;
    w[o3 + 1] = windPhase;
    w[o3 + 2] = tipFlutterAmp * 0.45;

    // v3: tip-right (blunt Abies apex)
    o3 += 3;
    o2 += 2;
    p[o3] = tipX + rx * tipHW;
    p[o3 + 1] = tipY + ry * tipHW;
    p[o3 + 2] = tipZ + rz * tipHW;
    n[o3] = nx;
    n[o3 + 1] = ny;
    n[o3 + 2] = nz;
    u[o2] = 1;
    u[o2 + 1] = 1;
    c[o3] = Math.min(1, tipColor.r);
    c[o3 + 1] = Math.min(1, tipColor.g);
    c[o3 + 2] = Math.min(1, tipColor.b);
    w[o3] = baseMacroFlex + 0.03;
    w[o3 + 1] = windPhase;
    w[o3 + 2] = tipFlutterAmp * 0.45;

    const idx = this.indices;
    const io = this.iCount;
    idx[io] = v0;
    idx[io + 1] = v0 + 2;
    idx[io + 2] = v0 + 1;
    idx[io + 3] = v0 + 1;
    idx[io + 4] = v0 + 2;
    idx[io + 5] = v0 + 3;

    this.vCount += 4;
    this.iCount += 6;
  }

  toBufferGeometry(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.positions.subarray(0, this.vCount * 3), 3),
    );
    geo.setAttribute(
      'normal',
      new THREE.BufferAttribute(this.normals.subarray(0, this.vCount * 3), 3),
    );
    geo.setAttribute(
      'uv',
      new THREE.BufferAttribute(this.uvs.subarray(0, this.vCount * 2), 2),
    );
    geo.setAttribute(
      'color',
      new THREE.BufferAttribute(this.colors.subarray(0, this.vCount * 3), 3),
    );
    geo.setAttribute(
      'aWindParam',
      new THREE.BufferAttribute(this.windParams.subarray(0, this.vCount * 3), 3),
    );
    geo.setIndex(new THREE.BufferAttribute(this.indices.subarray(0, this.iCount), 1));
    return geo;
  }
}

/**
 * Helper: builds a compact lathed botanical fruit/cone solid aligned along +Y (or -Y when hanging)
 * with matching vertex attributes (position, normal, uv, color, aWindParam[vec3]).
 */
function buildLathedFruitSolid(
  rings: Array<{ y: number; r: number; color: THREE.Color; spikeRatio?: number }>,
  radialSegs: number,
  macroFlex: number,
  windPhase: number,
): THREE.BufferGeometry {
  const ringCount = rings.length;
  const stride = radialSegs + 1;
  const vertCount = ringCount * stride;

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);
  const windParams = new Float32Array(vertCount * 3);

  let vIdx = 0;
  for (let i = 0; i < ringCount; i++) {
    const ring = rings[i];
    const vFrac = i / Math.max(1, ringCount - 1);
    const spike = ring.spikeRatio ?? 1.0;

    for (let j = 0; j <= radialSegs; j++) {
      const uFrac = j / radialSegs;
      const ang = uFrac * Math.PI * 2;
      // Alternating subtle spikes for Sweetgum fruiting capsules (Liquidambar)
      const rEff =
        spike > 1.0 && (j + i) % 2 === 0 ? ring.r * spike : ring.r;

      positions[vIdx * 3] = Math.cos(ang) * rEff;
      positions[vIdx * 3 + 1] = ring.y;
      positions[vIdx * 3 + 2] = Math.sin(ang) * rEff;

      uvs[vIdx * 2] = uFrac;
      uvs[vIdx * 2 + 1] = vFrac;

      const shade = 0.9 + 0.14 * Math.cos(ang + i * 0.7);
      colors[vIdx * 3] = Math.min(1, ring.color.r * shade);
      colors[vIdx * 3 + 1] = Math.min(1, ring.color.g * shade);
      colors[vIdx * 3 + 2] = Math.min(1, ring.color.b * shade);

      windParams[vIdx * 3] = macroFlex;
      windParams[vIdx * 3 + 1] = windPhase;
      windParams[vIdx * 3 + 2] = 0.0;
      vIdx++;
    }
  }

  const indices: number[] = [];
  const yAscending = rings.length >= 2 && rings[rings.length - 1].y >= rings[0].y;
  for (let i = 0; i < ringCount - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      if (yAscending) {
        indices.push(a, b, d, b, c, d);
      } else {
        indices.push(a, d, b, b, d, c);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aWindParam', new THREE.BufferAttribute(windParams, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Authentic Abies upright cylindrical barrel-shaped fir cone (直立圓筒狀冷杉毬果),
 * perched strictly vertically upward atop upper-whorl boughs with its peduncle seated into the bark.
 */
function buildUprightFirConeGeometry(spec: UprightConeSpec): THREE.BufferGeometry {
  const rng = new SeededRNG(spec.seed);
  const cDark = new THREE.Color('#4B3236').offsetHSL(
    rng.range(-0.02, 0.02),
    rng.range(-0.05, 0.05),
    rng.range(-0.04, 0.04),
  );
  const cMid = new THREE.Color('#6F483E').offsetHSL(
    rng.range(-0.02, 0.02),
    rng.range(-0.04, 0.05),
    rng.range(-0.03, 0.04),
  );
  const cTip = new THREE.Color('#8E6246');

  const h = spec.height;
  const r = spec.radius;
  const cone = buildLathedFruitSolid(
    [
      { y: -0.008, r: r * 0.24, color: cDark },
      { y: h * 0.14, r: r * 0.92, color: cDark },
      { y: h * 0.34, r: r * 1.04, color: cMid, spikeRatio: 1.07 },
      { y: h * 0.56, r: r * 0.98, color: cMid, spikeRatio: 1.07 },
      { y: h * 0.78, r: r * 0.86, color: cTip, spikeRatio: 1.05 },
      { y: h * 0.93, r: r * 0.52, color: cTip },
      { y: h, r: r * 0.12, color: cDark },
    ],
    6,
    spec.windFlex,
    spec.windPhase,
  );

  // Subtle natural near-vertical posture (Abies cones stand almost strictly upright)
  _euler.set(rng.range(-0.1, 0.1), rng.range(0, Math.PI * 2), rng.range(-0.1, 0.1), 'YXZ');
  _quat.setFromEuler(_euler);
  _mat4.compose(spec.pos, _quat, _scaleVec);
  cone.applyMatrix4(_mat4);
  return cone;
}

/**
 * Adds a small, sparse, botanically authentic fruit cluster to a shoot (rare Easter egg).
 * Sized small (~2.2–3.4 cm) so canopy cover estimation is unaffected while rewarding close inspection.
 */
function attachRareShootFruit(
  foliageType: CanopyFoliageType,
  fruitTone: 'red' | 'orange' | 'brown',
  attachPos: THREE.Vector3,
  twigColor: THREE.Color,
  baseMacroFlex: number,
  windPhase: number,
  rng: SeededRNG,
  outWood: THREE.BufferGeometry[],
  outLeaves: THREE.BufferGeometry[],
): void {
  const tipMacroFlex = baseMacroFlex + 0.035;

  // 1. PALMATE (Sweetgum / Liquidambar): spiky russet-brown globose capsule on a slender dangling stalk
  if (foliageType === 'palmate') {
    const stalkLen = rng.range(0.075, 0.115);
    const tip = attachPos
      .clone()
      .add(new THREE.Vector3(rng.range(-0.025, 0.025), -stalkLen, rng.range(-0.025, 0.025)));
    outWood.push(
      buildPetiolePrism(
        attachPos,
        tip,
        0.0024,
        0.0018,
        twigColor,
        baseMacroFlex,
        tipMacroFlex,
        windPhase,
      ),
    );

    const r = rng.range(0.027, 0.034);
    const cDark = new THREE.Color('#6C4226').offsetHSL(0, 0, rng.range(-0.04, 0.04));
    const cWarm = new THREE.Color(fruitTone === 'orange' ? '#B86A30' : '#965A32');
    const ball = buildLathedFruitSolid(
      [
        { y: r, r: r * 0.2, color: cDark },
        { y: r * 0.55, r: r * 0.86, color: cWarm, spikeRatio: 1.32 },
        { y: 0, r: r * 1.0, color: cWarm, spikeRatio: 1.35 },
        { y: -r * 0.55, r: r * 0.86, color: cDark, spikeRatio: 1.32 },
        { y: -r, r: r * 0.2, color: cDark },
      ],
      6,
      tipMacroFlex,
      windPhase,
    );
    _posVec.copy(tip).add(new THREE.Vector3(0, -r * 0.85, 0));
    _euler.set(0, rng.range(0, Math.PI * 2), 0);
    _quat.setFromEuler(_euler);
    _mat4.compose(_posVec, _quat, _scaleVec);
    ball.applyMatrix4(_mat4);
    outWood.push(ball);
    return;
  }

  // 2. QUERCUS ROBUR (Pedunculate Oak): 1–2 acorns dangling from a signature long slender peduncle (stalk)
  if (foliageType === 'oak') {
    const acornCount = rng.chance(0.68) ? 2 : 1;
    const cupLight = new THREE.Color('#9A8C70');
    const cupDark = new THREE.Color('#665B46');
    const nutBase = new THREE.Color(fruitTone === 'orange' ? '#BE6F2B' : '#9E5924');
    const nutGlow = new THREE.Color('#DFA052');
    const mucroDark = new THREE.Color('#3C281A');

    // Signature long slender Quercus robur peduncle descending cleanly before forking to paired acorns
    const mainPeduncleLen = rng.range(0.055, 0.088);
    const peduncleMid = attachPos
      .clone()
      .add(new THREE.Vector3(rng.range(-0.014, 0.014), -mainPeduncleLen, rng.range(-0.014, 0.014)));
    const midFlex = baseMacroFlex + 0.025;
    outWood.push(
      buildPetiolePrism(
        attachPos,
        peduncleMid,
        0.0028,
        0.0022,
        twigColor,
        baseMacroFlex,
        midFlex,
        windPhase,
      ),
    );

    for (let a = 0; a < acornCount; a++) {
      const forkDrop = rng.range(0.016, 0.032);
      const spread = acornCount > 1 ? (a === 0 ? -1 : 1) * rng.range(0.02, 0.032) : 0;
      const tip = peduncleMid
        .clone()
        .add(
          new THREE.Vector3(
            spread + rng.range(-0.008, 0.008),
            -forkDrop,
            rng.range(-0.014, 0.014),
          ),
        );
      outWood.push(
        buildPetiolePrism(
          peduncleMid,
          tip,
          0.0024,
          0.0021,
          twigColor,
          midFlex,
          tipMacroFlex,
          windPhase,
        ),
      );

      const r = rng.range(0.021, 0.026);
      const len = r * 2.45;
      const acorn = buildLathedFruitSolid(
        [
          { y: 0.003, r: r * 0.34, color: cupDark },
          { y: -len * 0.14, r: r * 0.98, color: cupLight, spikeRatio: 1.16 },
          { y: -len * 0.3, r: r * 1.14, color: cupLight, spikeRatio: 1.18 },
          { y: -len * 0.4, r: r * 1.02, color: cupDark },
          { y: -len * 0.45, r: r * 0.86, color: nutBase },
          { y: -len * 0.72, r: r * 0.92, color: nutGlow },
          { y: -len * 0.92, r: r * 0.56, color: nutBase },
          { y: -len, r: r * 0.09, color: mucroDark },
        ],
        8,
        tipMacroFlex,
        windPhase,
      );
      _euler.set(rng.range(-0.28, 0.28), rng.range(0, Math.PI * 2), rng.range(-0.28, 0.28), 'YXZ');
      _quat.setFromEuler(_euler);
      _mat4.compose(tip, _quat, _scaleVec);
      acorn.applyMatrix4(_mat4);
      outWood.push(acorn);
    }
    return;
  }

  // 3. BROADLEAF (Cherry / Drupe) & PINNATE (Warm Berry / Capsule): 1–2 tiny hanging crimson-red or warm orange drupes
  const berryCount = rng.chance(0.55) ? 2 : 1;
  const colBase =
    fruitTone === 'red'
      ? new THREE.Color('#B5201E')
      : fruitTone === 'orange'
        ? new THREE.Color('#CF5C1A')
        : new THREE.Color('#8A4A24');
  const colHighlight =
    fruitTone === 'red'
      ? new THREE.Color('#EA4B38')
      : fruitTone === 'orange'
        ? new THREE.Color('#F28F32')
        : new THREE.Color('#B56D38');

  for (let b = 0; b < berryCount; b++) {
    const stalkLen = rng.range(0.055, 0.095);
    const spread = berryCount > 1 ? (b === 0 ? -1 : 1) * rng.range(0.018, 0.032) : 0;
    const tip = attachPos
      .clone()
      .add(
        new THREE.Vector3(
          spread + rng.range(-0.012, 0.012),
          -stalkLen,
          rng.range(-0.018, 0.018),
        ),
      );
    outWood.push(
      buildPetiolePrism(
        attachPos,
        tip,
        0.0022,
        0.0016,
        twigColor,
        baseMacroFlex,
        tipMacroFlex,
        windPhase,
      ),
    );

    const r = rng.range(0.02, 0.026);
    const berry = buildLathedFruitSolid(
      [
        { y: r * 0.95, r: r * 0.22, color: colBase },
        { y: r * 0.45, r: r * 0.92, color: colBase },
        { y: -r * 0.1, r: r * 1.0, color: colHighlight },
        { y: -r * 0.72, r: r * 0.74, color: colHighlight },
        { y: -r * 1.08, r: r * 0.16, color: colBase },
      ],
      6,
      tipMacroFlex,
      windPhase,
    );
    _posVec.copy(tip).add(new THREE.Vector3(0, -r * 0.86, 0));
    _euler.set(0, rng.range(0, Math.PI * 2), 0);
    _quat.setFromEuler(_euler);
    _mat4.compose(_posVec, _quat, _scaleVec);
    berry.applyMatrix4(_mat4);

    // Warm translucent red/orange cherries go into leafParts to glow delicately against sunlit sky;
    // woody brown capsules go into woodParts for matte textured finish
    if (fruitTone === 'brown') {
      outWood.push(berry);
    } else {
      outLeaves.push(berry);
    }
  }
}

/**
 * Compiles one complete 4th-order terminal woody shoot with physically attached petioles/rachises
 * and botanically arranged leaves (alternate, opposite, or compound pinnate fronds).
 * ZERO floating leaves: every single blade attaches directly via a visible petiole to the twig.
 */
function buildFoliageShoot(
  shoot: FoliageShootSpec,
  baseLeafColor: THREE.Color,
  tipLeafColor: THREE.Color,
  twigColor: THREE.Color,
  outWood: THREE.BufferGeometry[],
  outLeaves: THREE.BufferGeometry[],
): void {
  const rng = new SeededRNG(shoot.seed);

  // 1. Add the slender 4th-order terminal woody twig carrying the leaves
  outWood.push(
    buildBranchTube(
      {
        id: -1,
        parentId: shoot.parentBranchId,
        points: shoot.points,
        rStart: shoot.rStart,
        rEnd: shoot.rEnd,
        order: 4,
        flexStart: shoot.flexStart,
        flexEnd: shoot.flexEnd,
        windPhase: shoot.windPhase,
        shadeFactor: 0.78 + shoot.exposure * 0.25,
      },
      twigColor,
    ),
  );

  // Exact polygonal centerline matching buildBranchTube(order: 4) so zero chord-sagitta gaps occur
  const twigSpine = new BranchSpine(shoot.points, 4);
  // Subtle crown-exposure luminance (inner crown leaves richer & deeper, sunlit outer crown brighter)
  const expLight = (shoot.exposure - 0.5) * 0.1;

  // --- CONIFER SHOOT (Abies / Taiwan Fir 冷杉: dense planar herringbone sub-twigs + fine crowded pectinate needles) ---
  if (shoot.foliageType === 'conifer') {
    // Pre-allocate single batched needle buffer for ~310 fine needles on this shoot
    const batcher = new FirNeedleBatcher(340);
    const upperOffsetPos = new THREE.Vector3();

    const populateFirTwigNeedles = (
      spine: BranchSpine,
      rStart: number,
      rEnd: number,
      flexStart: number,
      flexEnd: number,
      needleLenBase: number,
      needleHalfW: number,
      pairCount: number,
      includeUpperRank: boolean,
      apicalCount: number,
    ) => {
      for (let i = 0; i < pairCount; i++) {
        const nt = 0.05 + (i / Math.max(1, pairCount - 1)) * 0.91;
        const nodePos = spine.getPointAt(nt);
        const tangent = spine.getTangentAt(nt);
        const baseYaw = Math.atan2(tangent.x, tangent.z);
        const nodeFlex = sampleLinearFlex(flexStart, flexEnd, nt);
        const localR = sampleTaperedRadius(rStart, rEnd, nt);

        // Lush tapered feather silhouette (shorter at very base & apex, full along mid-shoot)
        const env = 0.6 + 0.46 * Math.sin(nt * Math.PI * 0.88 + 0.16);
        // Sweeps progressively more forward toward the shoot tip (classic Abies comb geometry)
        const lateralSpread = 1.28 - nt * 0.52;

        for (const side of [-1, 1]) {
          _tmpColA
            .copy(baseLeafColor)
            .offsetHSL(
              rng.range(-0.01, 0.012),
              rng.range(-0.03, 0.04),
              expLight + rng.range(-0.03, 0.03),
            );
          _tmpColB
            .copy(tipLeafColor)
            .offsetHSL(
              rng.range(-0.01, 0.014),
              rng.range(-0.03, 0.04),
              expLight + rng.range(-0.02, 0.04),
            );

          const nLen = needleLenBase * env * rng.range(0.88, 1.14);
          const yaw = baseYaw + side * (lateralSpread + rng.range(-0.08, 0.08));
          const pitch = rng.range(-0.18, 0.18);
          const roll = side * rng.range(0.05, 0.24);

          batcher.addNeedle(
            nodePos,
            pitch,
            yaw,
            roll,
            nLen,
            needleHalfW * rng.range(0.9, 1.08),
            rng.range(-0.06, 0.22),
            _tmpColA,
            _tmpColB,
            nodeFlex,
            shoot.windFlex,
            shoot.windPhase,
          );
        }

        // Dense shorter forward-swept upper V-rank needles parting over the buff-brown twig spine
        if (includeUpperRank && i % 2 === 0 && nt < 0.9) {
          upperOffsetPos.copy(nodePos);
          upperOffsetPos.y += Math.min(0.0018, localR * 0.45);
          for (const side of [-1, 1]) {
            _tmpColA.copy(baseLeafColor).offsetHSL(0, 0.01, expLight + 0.02);
            _tmpColB.copy(tipLeafColor).offsetHSL(0.006, 0.02, expLight + 0.045);
            const uLen = needleLenBase * env * 0.68 * rng.range(0.88, 1.1);
            const uYaw = baseYaw + side * rng.range(0.36, 0.64);
            batcher.addNeedle(
              upperOffsetPos,
              rng.range(-0.38, -0.16),
              uYaw,
              side * 0.28,
              uLen,
              needleHalfW * 0.9,
              rng.range(0.08, 0.28),
              _tmpColA,
              _tmpColB,
              nodeFlex,
              shoot.windFlex,
              shoot.windPhase,
            );
          }
        }
      }

      // Crisp radiating apical needle fan capping the twig tip
      const tipPos = spine.getPointAt(0.99);
      const tipTan = spine.getTangentAt(0.99);
      const tipYaw = Math.atan2(tipTan.x, tipTan.z);
      const tipFlex = sampleLinearFlex(flexStart, flexEnd, 0.99);
      const apexAngles =
        apicalCount >= 5 ? [-0.56, -0.28, 0.0, 0.28, 0.56] : [-0.38, 0.0, 0.38];
      for (const angOff of apexAngles) {
        _tmpColA.copy(baseLeafColor).offsetHSL(0, 0.02, expLight + 0.03);
        _tmpColB.copy(tipLeafColor).offsetHSL(0.01, 0.03, expLight + 0.06);
        batcher.addNeedle(
          tipPos,
          rng.range(-0.16, 0.12),
          tipYaw + angOff,
          0,
          needleLenBase * (angOff === 0 ? 0.68 : 0.58),
          needleHalfW * 0.9,
          0.14,
          _tmpColA,
          _tmpColB,
          tipFlex,
          shoot.windFlex,
          shoot.windPhase,
        );
      }
    };

    const mainLen = twigSpine.getLength();
    const needleLenBase = shoot.leafScale; // ~0.08–0.115 m slender fir needles
    // Ultra-fine linear Abies needle proportion (~1 : 10.4 width-to-length ratio)
    const needleHalfW = needleLenBase * 0.048;

    // 1. Main central fir shoot densely packed with 24 opposite lateral pairs + 12 upper V-pairs + 5 apical
    populateFirTwigNeedles(
      twigSpine,
      shoot.rStart,
      shoot.rEnd,
      shoot.flexStart,
      shoot.flexEnd,
      needleLenBase,
      needleHalfW,
      24,
      true,
      5,
    );

    // 2. Three opposite pairs of flat planar herringbone lateral sub-twigs packed with fine crowded needles
    const subPairs = [
      { t: 0.20, lenFrac: 0.62, pairs: 16, spread: 0.90, upper: true },
      { t: 0.48, lenFrac: 0.48, pairs: 13, spread: 0.82, upper: true },
      { t: 0.74, lenFrac: 0.32, pairs: 9, spread: 0.70, upper: false },
    ];
    for (let sp = 0; sp < subPairs.length; sp++) {
      const cfg = subPairs[sp];
      const origin = twigSpine.getPointAt(cfg.t);
      const tan = twigSpine.getTangentAt(cfg.t);
      const baseYaw = Math.atan2(tan.x, tan.z);
      const subFlexStart = sampleLinearFlex(shoot.flexStart, shoot.flexEnd, cfg.t);
      const subFlexEnd = subFlexStart + 0.08;
      const subRStart = Math.min(
        0.0036,
        sampleTaperedRadius(shoot.rStart, shoot.rEnd, cfg.t) * 0.95,
      );

      for (const side of [-1, 1]) {
        const sYaw = baseYaw + side * (cfg.spread + rng.range(-0.08, 0.08));
        const sLen = mainLen * cfg.lenFrac * rng.range(0.9, 1.1);
        const sDir = new THREE.Vector3(
          Math.sin(sYaw),
          tan.y * 0.55 + rng.range(-0.04, 0.09),
          Math.cos(sYaw),
        ).normalize();
        const sMid = origin
          .clone()
          .addScaledVector(sDir, sLen * 0.52)
          .add(new THREE.Vector3(0, -sLen * 0.03, 0));
        const sTip = origin
          .clone()
          .addScaledVector(sDir, sLen)
          .add(new THREE.Vector3(0, sLen * 0.04, 0));

        outWood.push(
          buildBranchTube(
            {
              id: -1,
              parentId: shoot.parentBranchId,
              points: [origin, sMid, sTip],
              rStart: subRStart,
              rEnd: 0.0018,
              order: 4,
              flexStart: subFlexStart,
              flexEnd: subFlexEnd,
              windPhase: shoot.windPhase,
              shadeFactor: 0.9,
            },
            twigColor,
          ),
        );

        const subSpine = new BranchSpine([origin, sMid, sTip], 4);
        populateFirTwigNeedles(
          subSpine,
          subRStart,
          0.0018,
          subFlexStart,
          subFlexEnd,
          needleLenBase * (sp === 0 ? 0.94 : sp === 1 ? 0.86 : 0.78),
          needleHalfW * 0.94,
          cfg.pairs,
          cfg.upper,
          3,
        );
      }
    }

    outLeaves.push(batcher.toBufferGeometry());
    return;
  }

  // --- PINNATE COMPOUND SHOOT (Ash / Acacia / Golden Rain Tree) ---
  if (shoot.foliageType === 'pinnate') {
    const frondNodes = [0.24, 0.48, 0.72, 0.95];
    const leafFwd = new THREE.Vector3();
    for (let n = 0; n < frondNodes.length; n++) {
      const nodeT = frondNodes[n];
      const nodePos = twigSpine.getPointAt(nodeT);
      const tangent = twigSpine.getTangentAt(nodeT);
      const baseYaw = Math.atan2(tangent.x, tangent.z);
      const rachisFlexStart = sampleLinearFlex(shoot.flexStart, shoot.flexEnd, nodeT);
      const rachisFlexEnd = rachisFlexStart + 0.09;
      const rachisRStart = Math.min(
        0.0042,
        sampleTaperedRadius(shoot.rStart, shoot.rEnd, nodeT) * 0.95,
      );

      // Opposite pair at lower nodes, terminal frond at apex
      const sides = n === frondNodes.length - 1 ? [0] : [-1, 1];
      for (const side of sides) {
        const frondYaw =
          side === 0
            ? baseYaw + rng.range(-0.22, 0.22)
            : baseYaw + side * rng.range(0.75, 1.25);
        const frondLen = shoot.leafScale * rng.range(2.2, 2.85);
        const frondDir = new THREE.Vector3(
          Math.sin(frondYaw),
          rng.range(0.06, 0.28),
          Math.cos(frondYaw),
        ).normalize();

        // Build curved central rachis (leaf stalk) into wood geometry so dark frond spine reads crisply
        const rMid = nodePos
          .clone()
          .addScaledVector(frondDir, frondLen * 0.52)
          .add(new THREE.Vector3(0, frondLen * 0.06, 0));
        const rTip = nodePos
          .clone()
          .addScaledVector(frondDir, frondLen)
          .add(new THREE.Vector3(0, -frondLen * 0.09, 0));

        outWood.push(
          buildBranchTube(
            {
              id: -1,
              parentId: shoot.parentBranchId,
              points: [nodePos, rMid, rTip],
              rStart: rachisRStart,
              rEnd: 0.0018,
              order: 4,
              flexStart: rachisFlexStart,
              flexEnd: rachisFlexEnd,
              windPhase: shoot.windPhase,
              shadeFactor: 0.92,
            },
            twigColor,
          ),
        );

        const rachisSpine = new BranchSpine([nodePos, rMid, rTip], 4);
        const pairs = rng.int(6, 8);
        const lfLenBase = shoot.leafScale * 0.78;

        for (let p = 0; p < pairs; p++) {
          const lt = 0.2 + (p / pairs) * 0.72;
          const pt = rachisSpine.getPointAt(lt);
          const rtang = rachisSpine.getTangentAt(lt);
          const rYaw = Math.atan2(rtang.x, rtang.z);
          const env = Math.sin(lt * Math.PI * 0.92 + 0.12);
          const lfMacroFlex = sampleLinearFlex(rachisFlexStart, rachisFlexEnd, lt);

          for (const lSide of [-1, 1]) {
            _tmpColA
              .copy(baseLeafColor)
              .offsetHSL(rng.range(-0.014, 0.014), rng.range(-0.04, 0.04), expLight + rng.range(-0.03, 0.04));
            _tmpColB
              .copy(tipLeafColor)
              .offsetHSL(rng.range(-0.014, 0.018), rng.range(-0.03, 0.05), expLight + rng.range(-0.02, 0.05));

            const lfLen = lfLenBase * env * rng.range(0.86, 1.12);
            const leaf = buildCompoundLeaflet(
              lfLen,
              lfLen * 0.21,
              rng.range(0.16, 0.34),
              _tmpColA,
              _tmpColB,
              lfMacroFlex,
              shoot.windFlex * 0.75,
              shoot.windPhase,
            );
            const yaw = rYaw + lSide * (Math.PI * 0.42 + rng.range(-0.1, 0.1));
            _euler.set(rng.range(-0.18, 0.22), yaw, lSide * rng.range(-0.15, 0.18), 'YXZ');
            _quat.setFromEuler(_euler);
            leafFwd.set(0, 0, 1).applyQuaternion(_quat);
            _posVec.copy(pt).addScaledVector(leafFwd, -0.003);
            _mat4.compose(_posVec, _quat, _scaleVec);
            leaf.applyMatrix4(_mat4);
            outLeaves.push(leaf);
          }
        }

        // Terminal apical leaflet at tip of rachis
        _tmpColA.copy(baseLeafColor).offsetHSL(0, 0, expLight);
        _tmpColB.copy(tipLeafColor).offsetHSL(0, 0, expLight + 0.03);
        const termLeaf = buildCompoundLeaflet(
          lfLenBase * 0.72,
          lfLenBase * 0.16,
          0.22,
          _tmpColA,
          _tmpColB,
          rachisFlexEnd,
          shoot.windFlex * 0.75,
          shoot.windPhase,
        );
        _euler.set(rng.range(-0.12, 0.24), frondYaw, rng.range(-0.12, 0.12), 'YXZ');
        _quat.setFromEuler(_euler);
        leafFwd.set(0, 0, 1).applyQuaternion(_quat);
        _posVec.copy(rachisSpine.getPointAt(1.0)).addScaledVector(leafFwd, -0.003);
        _mat4.compose(_posVec, _quat, _scaleVec);
        termLeaf.applyMatrix4(_mat4);
        outLeaves.push(termLeaf);
      }
    }
    if (shoot.hasFruit) {
      const ft = rng.range(0.45, 0.78);
      attachRareShootFruit(
        'pinnate',
        shoot.fruitTone ?? 'orange',
        twigSpine.getPointAt(ft),
        twigColor,
        sampleLinearFlex(shoot.flexStart, shoot.flexEnd, ft),
        shoot.windPhase,
        rng,
        outWood,
        outLeaves,
      );
    }
    return;
  }

  // --- PALMATE MAPLE / SWEETGUM SHOOT (Opposite paired phyllotaxis + long slender petioles) ---
  if (shoot.foliageType === 'palmate') {
    const nodeCount = rng.int(4, 5);
    for (let n = 0; n < nodeCount; n++) {
      const nt = 0.22 + (n / Math.max(1, nodeCount - 1)) * 0.75;
      const nodePos = twigSpine.getPointAt(nt);
      const tangent = twigSpine.getTangentAt(nt);
      const baseYaw = Math.atan2(tangent.x, tangent.z);
      const petFlexStart = sampleLinearFlex(shoot.flexStart, shoot.flexEnd, nt);
      const petFlexEnd = petFlexStart + 0.035;

      // Opposite pairs along twig + small apical fan
      const offsets =
        n === nodeCount - 1
          ? [-0.55, 0.0, 0.55]
          : n % 2 === 0
            ? [-1.18, 1.18]
            : [-0.88, 0.88];

      for (let k = 0; k < offsets.length; k++) {
        const yaw = baseYaw + offsets[k] + rng.range(-0.22, 0.22);
        const petioleLen = shoot.leafScale * rng.range(0.42, 0.65);
        const petDir = new THREE.Vector3(
          Math.sin(yaw),
          rng.range(0.08, 0.34),
          Math.cos(yaw),
        ).normalize();
        const bladeBase = nodePos.clone().addScaledVector(petDir, petioleLen);

        outWood.push(
          buildPetiolePrism(
            nodePos,
            bladeBase,
            0.0038,
            0.0022,
            twigColor,
            petFlexStart,
            petFlexEnd,
            shoot.windPhase,
          ),
        );

        _tmpColA
          .copy(baseLeafColor)
          .offsetHSL(rng.range(-0.018, 0.018), rng.range(-0.05, 0.05), expLight + rng.range(-0.04, 0.04));
        _tmpColB
          .copy(tipLeafColor)
          .offsetHSL(rng.range(-0.018, 0.018), rng.range(-0.04, 0.05), expLight + rng.range(-0.03, 0.05));

        const rLeaf = shoot.leafScale * rng.range(0.78, 1.05);
        const leaf = buildDetailedPalmateLeaf(
          rLeaf,
          rng.range(0.14, 0.36),
          _tmpColA,
          _tmpColB,
          petFlexEnd,
          shoot.windFlex * 0.85,
          shoot.windPhase,
          shoot.seed + n * 17 + k * 5,
        );

        // Phototropic leaf-mosaic orientation (blades spread nearly horizontal facing sky)
        _euler.set(rng.range(-0.24, 0.28), yaw, rng.range(-0.22, 0.22), 'YXZ');
        _quat.setFromEuler(_euler);
        _posVec.copy(bladeBase);
        _mat4.compose(_posVec, _quat, _scaleVec);
        leaf.applyMatrix4(_mat4);
        outLeaves.push(leaf);
      }
    }
    if (shoot.hasFruit) {
      const ft = rng.range(0.42, 0.82);
      attachRareShootFruit(
        'palmate',
        shoot.fruitTone ?? 'brown',
        twigSpine.getPointAt(ft),
        twigColor,
        sampleLinearFlex(shoot.flexStart, shoot.flexEnd, ft),
        shoot.windPhase,
        rng,
        outWood,
        outLeaves,
      );
    }
    return;
  }

  // --- QUERCUS ROBUR (European / Pedunculate Oak) SHOOT ---
  // Knobby zig-zag twig + nearly sessile auriculate lateral leaves + dense 5–6-leaf terminal rosette
  // with occasional bright sunlit Lammas-flush young leaves on exposed outer shoots
  const leafFwd = new THREE.Vector3();
  if (shoot.foliageType === 'oak') {
    const lateralCount = rng.int(6, 8);
    const startSide = rng.chance(0.5) ? 1 : -1;
    const isLammasFlush = shoot.exposure > 0.62 && rng.chance(0.32);

    for (let i = 0; i < lateralCount; i++) {
      const nt = 0.22 + (i / Math.max(1, lateralCount)) * 0.64;
      const nodePos = twigSpine.getPointAt(nt);
      const tangent = twigSpine.getTangentAt(nt);
      const baseYaw = Math.atan2(tangent.x, tangent.z);
      const petFlexStart = sampleLinearFlex(shoot.flexStart, shoot.flexEnd, nt);
      const petFlexEnd = petFlexStart + 0.025;

      const side = i % 2 === 0 ? startSide : -startSide;
      const yaw = baseYaw + side * rng.range(0.68, 1.38);
      // Quercus robur leaves are nearly sessile (very short, stout 3–7 mm petioles close to the knobby twig)
      const petioleLen = shoot.leafScale * rng.range(0.055, 0.1);
      const petDir = new THREE.Vector3(
        Math.sin(yaw),
        rng.range(0.02, 0.26),
        Math.cos(yaw),
      ).normalize();
      const bladeBase = nodePos.clone().addScaledVector(petDir, petioleLen);

      outWood.push(
        buildPetiolePrism(
          nodePos,
          bladeBase,
          0.004,
          0.0026,
          twigColor,
          petFlexStart,
          petFlexEnd,
          shoot.windPhase,
        ),
      );

      _tmpColA
        .copy(baseLeafColor)
        .offsetHSL(
          rng.range(-0.015, 0.016),
          rng.range(-0.04, 0.05),
          expLight + rng.range(-0.04, 0.04),
        );
      _tmpColB
        .copy(tipLeafColor)
        .offsetHSL(
          rng.range(-0.015, 0.018),
          rng.range(-0.03, 0.05),
          expLight + rng.range(-0.025, 0.05),
        );

      const leafLen =
        shoot.leafScale * (0.9 + 0.26 * Math.sin(nt * Math.PI)) * rng.range(0.86, 1.16);
      const leaf = buildDetailedOakLeaf(
        leafLen * 1.16,
        leafLen * rng.range(0.42, 0.51),
        rng.range(0.14, 0.32),
        _tmpColA,
        _tmpColB,
        petFlexEnd,
        shoot.windFlex * 0.78,
        shoot.windPhase,
        shoot.seed + i * 19,
      );

      // Natural dome-like phyllotaxis pitch & slight roll so clusters read plush and volumetric from below
      _euler.set(rng.range(-0.28, 0.32), yaw, side * rng.range(-0.24, 0.24), 'YXZ');
      _quat.setFromEuler(_euler);
      leafFwd.set(0, 0, 1).applyQuaternion(_quat);
      _posVec.copy(bladeBase).addScaledVector(leafFwd, -0.004);
      _mat4.compose(_posVec, _quat, _scaleVec);
      leaf.applyMatrix4(_mat4);
      outLeaves.push(leaf);
    }

    // Iconic Quercus robur crowded terminal rosette (5–6 radiating deeply lobed leaves at shoot apex)
    const tipPos = twigSpine.getPointAt(0.97);
    const tipTan = twigSpine.getTangentAt(0.97);
    const tipYaw = Math.atan2(tipTan.x, tipTan.z);
    const tipFlexStart = sampleLinearFlex(shoot.flexStart, shoot.flexEnd, 0.97);
    const tipFlexEnd = tipFlexStart + 0.025;
    const rosetteAngles = rng.chance(0.5)
      ? [-1.8, -1.2, -0.6, 0.0, 0.6, 1.2, 1.8]
      : [-1.62, -0.96, -0.32, 0.32, 0.96, 1.62];

    for (let k = 0; k < rosetteAngles.length; k++) {
      const yaw = tipYaw + rosetteAngles[k] + rng.range(-0.15, 0.15);
      const petioleLen = shoot.leafScale * rng.range(0.048, 0.09);
      const petDir = new THREE.Vector3(Math.sin(yaw), rng.range(0.04, 0.26), Math.cos(yaw)).normalize();
      const bladeBase = tipPos.clone().addScaledVector(petDir, petioleLen);

      outWood.push(
        buildPetiolePrism(
          tipPos,
          bladeBase,
          0.0036,
          0.0023,
          twigColor,
          tipFlexStart,
          tipFlexEnd,
          shoot.windPhase,
        ),
      );

      // Exposed outer shoots occasionally show warm chartreuse-lime Lammas flush young terminal leaves
      const flushHue = isLammasFlush ? -0.022 : 0;
      const flushLight = isLammasFlush ? 0.065 : 0;
      _tmpColA
        .copy(baseLeafColor)
        .offsetHSL(
          flushHue + rng.range(-0.012, 0.015),
          isLammasFlush ? 0.06 : 0.01,
          expLight + flushLight + 0.012 + rng.range(-0.02, 0.03),
        );
      _tmpColB
        .copy(tipLeafColor)
        .offsetHSL(
          flushHue + rng.range(-0.01, 0.016),
          isLammasFlush ? 0.08 : 0.03,
          expLight + flushLight + 0.035 + rng.range(-0.02, 0.03),
        );

      const isCenter = Math.abs(rosetteAngles[k]) < 0.4;
      const leafLen =
        shoot.leafScale * (isCenter ? 1.06 : 0.9) * (isLammasFlush ? 0.92 : 1.0) * rng.range(0.86, 1.14);
      const leaf = buildDetailedOakLeaf(
        leafLen * 1.14,
        leafLen * rng.range(0.41, 0.5),
        rng.range(0.14, 0.3),
        _tmpColA,
        _tmpColB,
        tipFlexEnd,
        shoot.windFlex * 0.78,
        shoot.windPhase,
        shoot.seed + 140 + k * 11,
      );

      _euler.set(rng.range(-0.22, 0.3), yaw, rng.range(-0.24, 0.24), 'YXZ');
      _quat.setFromEuler(_euler);
      leafFwd.set(0, 0, 1).applyQuaternion(_quat);
      _posVec.copy(bladeBase).addScaledVector(leafFwd, -0.004);
      _mat4.compose(_posVec, _quat, _scaleVec);
      leaf.applyMatrix4(_mat4);
      outLeaves.push(leaf);
    }

    if (shoot.hasFruit) {
      const ft = rng.range(0.55, 0.88);
      attachRareShootFruit(
        'oak',
        shoot.fruitTone ?? 'brown',
        twigSpine.getPointAt(ft),
        twigColor,
        sampleLinearFlex(shoot.flexStart, shoot.flexEnd, ft),
        shoot.windPhase,
        rng,
        outWood,
        outLeaves,
      );
    }
    return;
  }

  // --- BROADLEAF (Camphor / Beech) SHOOT ---
  // Dense staggered phyllotaxis along the curved twig + terminal rosette spray
  const lateralNodes = rng.int(10, 13);
  const startSide = rng.chance(0.5) ? 1 : -1;

  for (let i = 0; i < lateralNodes; i++) {
    const nt = 0.14 + (i / Math.max(1, lateralNodes)) * 0.8;
    const nodePos = twigSpine.getPointAt(nt);
    const tangent = twigSpine.getTangentAt(nt);
    const baseYaw = Math.atan2(tangent.x, tangent.z);
    const petFlexStart = sampleLinearFlex(shoot.flexStart, shoot.flexEnd, nt);
    const petFlexEnd = petFlexStart + 0.03;

    const side = i % 2 === 0 ? startSide : -startSide;
    const yaw = baseYaw + side * rng.range(0.62, 1.24);
    const petioleLen = shoot.leafScale * rng.range(0.18, 0.32);
    const petDir = new THREE.Vector3(
      Math.sin(yaw),
      rng.range(0.05, 0.28),
      Math.cos(yaw),
    ).normalize();
    const bladeBase = nodePos.clone().addScaledVector(petDir, petioleLen);

    outWood.push(
      buildPetiolePrism(
        nodePos,
        bladeBase,
        0.0036,
        0.0022,
        twigColor,
        petFlexStart,
        petFlexEnd,
        shoot.windPhase,
      ),
    );

    _tmpColA
      .copy(baseLeafColor)
      .offsetHSL(rng.range(-0.018, 0.018), rng.range(-0.05, 0.05), expLight + rng.range(-0.04, 0.04));
    _tmpColB
      .copy(tipLeafColor)
      .offsetHSL(rng.range(-0.018, 0.018), rng.range(-0.04, 0.05), expLight + rng.range(-0.03, 0.05));

    const sizeEnv = 0.84 + 0.3 * Math.sin(nt * Math.PI * 0.85);
    const leafLen = shoot.leafScale * sizeEnv * rng.range(0.86, 1.18);

    const leaf = buildDetailedBroadleaf(
      leafLen * 1.06,
      leafLen * rng.range(0.32, 0.41),
      rng.range(0.14, 0.38),
      rng.range(-0.18, 0.18),
      0.07,
      _tmpColA,
      _tmpColB,
      petFlexEnd,
      shoot.windFlex * 0.85,
      shoot.windPhase,
      shoot.seed + i * 13,
    );

    _euler.set(rng.range(-0.24, 0.3), yaw, side * rng.range(-0.22, 0.22), 'YXZ');
    _quat.setFromEuler(_euler);
    leafFwd.set(0, 0, 1).applyQuaternion(_quat);
    _posVec.copy(bladeBase).addScaledVector(leafFwd, -0.004);
    _mat4.compose(_posVec, _quat, _scaleVec);
    leaf.applyMatrix4(_mat4);
    outLeaves.push(leaf);
  }

  // Terminal apical fan (3 clustered crown-tip leaves like real camphor/beech shoots)
  const tipPos = twigSpine.getPointAt(0.97);
  const tipTan = twigSpine.getTangentAt(0.97);
  const tipYaw = Math.atan2(tipTan.x, tipTan.z);
  const tipFlexStart = sampleLinearFlex(shoot.flexStart, shoot.flexEnd, 0.97);
  const tipFlexEnd = tipFlexStart + 0.03;
  const apexAngles = [-0.48, 0.0, 0.48];

  for (let k = 0; k < apexAngles.length; k++) {
    const yaw = tipYaw + apexAngles[k] + rng.range(-0.16, 0.16);
    const petioleLen = shoot.leafScale * 0.2;
    const petDir = new THREE.Vector3(Math.sin(yaw), 0.14, Math.cos(yaw)).normalize();
    const bladeBase = tipPos.clone().addScaledVector(petDir, petioleLen);

    outWood.push(
      buildPetiolePrism(
        tipPos,
        bladeBase,
        0.0032,
        0.002,
        twigColor,
        tipFlexStart,
        tipFlexEnd,
        shoot.windPhase,
      ),
    );

    _tmpColA.copy(baseLeafColor).offsetHSL(0, 0, expLight + 0.02);
    _tmpColB.copy(tipLeafColor).offsetHSL(0.01, 0.02, expLight + 0.05);

    const leafLen = shoot.leafScale * (k === 1 ? 0.98 : 0.84) * rng.range(0.9, 1.1);
    const leaf = buildDetailedBroadleaf(
      leafLen,
      leafLen * 0.36,
      0.24,
      rng.range(-0.12, 0.12),
      0.07,
      _tmpColA,
      _tmpColB,
      tipFlexEnd,
      shoot.windFlex * 0.85,
      shoot.windPhase,
      shoot.seed + 100 + k,
    );

    _euler.set(rng.range(-0.18, 0.26), yaw, rng.range(-0.18, 0.18), 'YXZ');
    _quat.setFromEuler(_euler);
    leafFwd.set(0, 0, 1).applyQuaternion(_quat);
    _posVec.copy(bladeBase).addScaledVector(leafFwd, -0.004);
    _mat4.compose(_posVec, _quat, _scaleVec);
    leaf.applyMatrix4(_mat4);
    outLeaves.push(leaf);
  }

  if (shoot.hasFruit) {
    const ft = rng.range(0.38, 0.78);
    attachRareShootFruit(
      shoot.foliageType,
      shoot.fruitTone ?? 'red',
      twigSpine.getPointAt(ft),
      twigColor,
      sampleLinearFlex(shoot.flexStart, shoot.flexEnd, ft),
      shoot.windPhase,
      rng,
      outWood,
      outLeaves,
    );
  }
}

/**
 * Helper to create a gnarled, naturally crooked 4-to-5-point branch path between start and end.
 */
function buildOrganicBranchPoints(
  start: THREE.Vector3,
  end: THREE.Vector3,
  archLift: number,
  kinkAmount: number,
  rng: SeededRNG,
  steps = 4,
): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [start.clone()];
  const span = end.clone().sub(start);
  const horizPerp = new THREE.Vector3(-span.z, 0, span.x);
  if (horizPerp.lengthSq() > 1e-4) horizPerp.normalize();
  else horizPerp.set(1, 0, 0);

  let lateralWander = 0;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    lateralWander += rng.range(-kinkAmount, kinkAmount);
    const pt = start.clone().lerp(end, t);
    pt.addScaledVector(horizPerp, lateralWander * Math.sin(t * Math.PI));
    pt.y += Math.sin(t * Math.PI) * archLift + rng.range(-kinkAmount * 0.45, kinkAmount * 0.45);
    pts.push(pt);
  }
  pts.push(end.clone());
  return pts;
}

/**
 * Helper for iconic Abies (Fir / 冷杉) bough sweep:
 * Departs nearly horizontal, dips gracefully under foliage/snow weight through the mid-span,
 * and curves subtly upward at the sunlit outer tip.
 */
function buildFirBoughPoints(
  start: THREE.Vector3,
  end: THREE.Vector3,
  midSag: number,
  tipLift: number,
  kinkAmount: number,
  rng: SeededRNG,
): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [start.clone()];
  const span = end.clone().sub(start);
  const horizPerp = new THREE.Vector3(-span.z, 0, span.x);
  if (horizPerp.lengthSq() > 1e-4) horizPerp.normalize();
  else horizPerp.set(1, 0, 0);

  const steps = 4;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const pt = start.clone().lerp(end, t);
    // Smooth Abies S-curve: dip at t ~ 0.45, turn softly upward toward tip (t -> 1.0)
    const sagCurve = -Math.sin(t * Math.PI) * midSag + Math.pow(t, 2.2) * tipLift;
    pt.y += sagCurve;
    if (i < steps) {
      pt.addScaledVector(horizPerp, rng.range(-kinkAmount, kinkAmount) * Math.sin(t * Math.PI));
    }
    pts.push(pt);
  }
  return pts;
}

/**
 * Constructs an authentic excurrent whorled Taiwan Fir (Abies kawakamii / 冷杉) tree skeleton:
 * - Straight continuous tapering spire trunk rising to crownHeightM
 * - 5–7 tiered whorls of horizontal-sweeping, gently drooping-then-upturned primary boughs
 * - Conical crown taper from wide lower tiers to slender pointed spire apex
 * - Flat planar herringbone opposite secondary branchlets & feathery pectinate needle sprays
 * - Optional sparse upright violet-brown cylindrical fir cones perched atop upper whorls
 */
function generateConiferTreeSkeleton(
  treeIndex: number,
  stratum: 0 | 1 | 2,
  treeColorHex: string,
  difficulty: DifficultyLevel,
  azimuth: number,
  trunkDistance: number,
  hasRareFruit: boolean,
  rng: SeededRNG,
): TreeSkeletonBlueprint {
  const crownHeightM =
    stratum === 0
      ? rng.range(11.2, 13.8)
      : stratum === 1
        ? rng.range(15.2, 19.2)
        : rng.range(19.6, 23.6);

  const trunkBaseR =
    stratum === 0
      ? rng.range(0.12, 0.17)
      : stratum === 1
        ? rng.range(0.21, 0.30)
        : rng.range(0.29, 0.38);

  const tx = Math.sin(azimuth) * trunkDistance;
  const tz = Math.cos(azimuth) * trunkDistance;
  const inwardAngle = azimuth + Math.PI + rng.range(-0.28, 0.28);
  const inX = Math.sin(inwardAngle);
  const inZ = Math.cos(inwardAngle);

  const windPhase = rng.range(0, Math.PI * 2);
  const branches: BranchSegmentSpec[] = [];
  const shoots: FoliageShootSpec[] = [];
  const uprightCones: UprightConeSpec[] = [];

  // 1. Order 0: Straight continuous excurrent spire trunk (3 smooth connected segments)
  const trunkLean = rng.range(0.14, 0.36);
  const p0 = new THREE.Vector3(tx, 0, tz);
  const p1 = new THREE.Vector3(
    tx + inX * trunkLean * 0.32 + rng.range(-0.04, 0.04),
    crownHeightM * 0.36,
    tz + inZ * trunkLean * 0.32 + rng.range(-0.04, 0.04),
  );
  const p2 = new THREE.Vector3(
    tx + inX * trunkLean * 0.68 + rng.range(-0.04, 0.04),
    crownHeightM * 0.72,
    tz + inZ * trunkLean * 0.68 + rng.range(-0.04, 0.04),
  );
  const p3 = new THREE.Vector3(
    tx + inX * trunkLean,
    crownHeightM,
    tz + inZ * trunkLean,
  );
  const trunkCurve = new THREE.CatmullRomCurve3([p0, p1, p2, p3]);

  const segT = [
    [0.0, 0.36, trunkBaseR, trunkBaseR * 0.68, 0.76],
    [0.35, 0.72, trunkBaseR * 0.69, trunkBaseR * 0.34, 0.84],
    [0.71, 1.0, trunkBaseR * 0.35, 0.022, 0.92],
  ] as const;

  const trunkSegs: Array<{
    id: number;
    tA: number;
    tB: number;
    rA: number;
    rB: number;
    flexA: number;
    flexB: number;
    spine: BranchSpine;
  }> = [];

  for (let si = 0; si < segT.length; si++) {
    const [tA, tB, rA, rB, shade] = segT[si];
    const pts = [
      trunkCurve.getPointAt(tA),
      trunkCurve.getPointAt(tA + (tB - tA) * 0.34),
      trunkCurve.getPointAt(tA + (tB - tA) * 0.68),
      trunkCurve.getPointAt(tB),
    ];
    const flexA = 0.22 * Math.pow(tA, 1.35);
    const flexB = 0.22 * Math.pow(tB, 1.35);
    const id = branches.length;
    branches.push({
      id,
      parentId: si === 0 ? null : trunkSegs[si - 1].id,
      points: pts,
      rStart: rA,
      rEnd: rB,
      order: 0,
      flexStart: flexA,
      flexEnd: flexB,
      windPhase,
      shadeFactor: shade,
    });
    trunkSegs.push({
      id,
      tA,
      tB,
      rA,
      rB,
      flexA,
      flexB,
      spine: new BranchSpine(pts, 0),
    });
  }

  const sampleTrunk = (globalT: number) => {
    const tc = Math.max(0, Math.min(0.99, globalT));
    const seg =
      tc <= trunkSegs[0].tB
        ? trunkSegs[0]
        : tc <= trunkSegs[1].tB
          ? trunkSegs[1]
          : trunkSegs[2];
    const localT = Math.max(0, Math.min(1, (tc - seg.tA) / (seg.tB - seg.tA)));
    return {
      branchId: seg.id,
      pos: seg.spine.getPointAt(localT),
      radius: sampleTaperedRadius(seg.rA, seg.rB, localT),
      flex: sampleLinearFlex(seg.flexA, seg.flexB, localT),
    };
  };

  // Height-aware fir needle length so comb-like fringes read lush and crisp against daylight sky
  const needleScaleBase = rng.range(0.105, 0.13) * (0.76 + (crownHeightM / 13.5) * 0.36);

  // 2. Clean Tiered Whorls of Sweeping Horizontal Primary Boughs (fewer woody whorls, fuller fir fronds)
  const whorlCount =
    stratum === 0 ? 4 : difficulty >= 3 ? rng.int(4, 5) : 4;
  const lowestWhorlT = rng.range(0.44, 0.52);
  const highestWhorlT = 0.93;
  const maxBoughReach = crownHeightM * rng.range(0.4, 0.52);

  for (let w = 0; w < whorlCount; w++) {
    const hFrac = whorlCount > 1 ? w / (whorlCount - 1) : 0; // 0 = bottom whorl -> 1 = top whorl
    const trunkT = lowestWhorlT + hFrac * (highestWhorlT - lowestWhorlT);
    // Conical spire profile: widest at lower whorls, gracefully tapered toward leader apex
    const conicalFactor = Math.pow(1 - hFrac * 0.76, 0.86);
    const boughsInWhorl = hFrac > 0.78 ? 3 : rng.int(3, 4);
    const whorlAzOffset = inwardAngle + w * 0.68 + rng.range(-0.18, 0.18);

    for (let b = 0; b < boughsInWhorl; b++) {
      const bAz =
        whorlAzOffset + (b / boughsInWhorl) * Math.PI * 2 + rng.range(-0.14, 0.14);
      // Slight phototropic reach bias toward the open sky over the understory observation station
      const inwardAlign = Math.cos(bAz - inwardAngle);
      const reachBias = 0.94 + 0.28 * inwardAlign;
      const bReach = maxBoughReach * conicalFactor * reachBias * rng.range(0.88, 1.12);

      // Sample directly on the rendered trunk spine so boughs NEVER float off the leaning spire
      const bTrunkT = Math.max(0.28, Math.min(0.95, trunkT + rng.range(-0.012, 0.012)));
      const trunkAttach = sampleTrunk(bTrunkT);
      const bStart = trunkAttach.pos;

      // Lower boughs depart gently drooping; upper whorl boughs angle slightly upward
      const endDropY = bReach * (hFrac * 0.24 - 0.08);
      const bEnd = new THREE.Vector3(
        bStart.x + Math.sin(bAz) * bReach,
        bStart.y + endDropY,
        bStart.z + Math.cos(bAz) * bReach,
      );

      const midSag = bReach * (0.14 - hFrac * 0.075);
      const tipLift = bReach * (0.06 + hFrac * 0.12);
      const bPts = buildFirBoughPoints(bStart, bEnd, midSag, tipLift, bReach * 0.05, rng);

      const boughR = Math.min(
        trunkAttach.radius * 0.88,
        Math.max(0.016, trunkBaseR * (0.28 - hFrac * 0.16) * rng.range(0.88, 1.12)),
      );
      const boughREnd = Math.max(0.0065, boughR * 0.26);
      const bFlexStart = trunkAttach.flex;
      const bFlexEnd = bFlexStart + 0.22;
      const boughId = branches.length;

      branches.push({
        id: boughId,
        parentId: trunkAttach.branchId,
        points: bPts,
        rStart: boughR,
        rEnd: boughREnd,
        order: 1,
        flexStart: bFlexStart,
        flexEnd: bFlexEnd,
        windPhase,
        shadeFactor: 0.82 + hFrac * 0.12,
      });

      const bSpine = new BranchSpine(bPts, 1);

      // Rare Easter egg: sparse strictly upright cylindrical cones perched snugly atop upper-whorl boughs
      if (hasRareFruit && hFrac >= 0.45 && inwardAlign > -0.25 && rng.chance(0.55)) {
        const coneT = rng.range(0.32, 0.72);
        const localBoughR = sampleTaperedRadius(boughR, boughREnd, coneT);
        const coneBase = bSpine.getPointAt(coneT).add(new THREE.Vector3(0, localBoughR * 0.35, 0));
        uprightCones.push({
          parentBranchId: boughId,
          pos: coneBase,
          radius: rng.range(0.032, 0.041),
          height: rng.range(0.105, 0.135),
          windFlex: sampleLinearFlex(bFlexStart, bFlexEnd, coneT),
          windPhase,
          seed: Math.floor(rng.next() * 0xffffffff) >>> 0,
        });
      }

      // 3. Clean Planar Herringbone Opposite Secondary Limbs (Order 2)
      const secPairs = hFrac < 0.45 ? 2 : 1;
      for (let sp = 0; sp < secPairs; sp++) {
        const attachT = 0.24 + (sp / Math.max(1, secPairs)) * 0.56;
        const sOrigin = bSpine.getPointAt(attachT);
        const bTan = bSpine.getTangentAt(attachT);
        const localBAz = Math.atan2(bTan.x, bTan.z);
        const parentLocalR = sampleTaperedRadius(boughR, boughREnd, attachT);
        const secFlexStart = sampleLinearFlex(bFlexStart, bFlexEnd, attachT);
        const secFlexEnd = secFlexStart + 0.18;

        for (const side of [-1, 1]) {
          const sAz = localBAz + side * rng.range(0.68, 0.96);
          const sLen = bReach * (0.48 - attachT * 0.24) * rng.range(0.86, 1.12);
          const sEnd = new THREE.Vector3(
            sOrigin.x + Math.sin(sAz) * sLen,
            sOrigin.y + sLen * (hFrac * 0.12 - 0.02 + rng.range(-0.04, 0.06)),
            sOrigin.z + Math.cos(sAz) * sLen,
          );
          const sPts = buildFirBoughPoints(sOrigin, sEnd, sLen * 0.06, sLen * 0.06, sLen * 0.05, rng);

          const secR = Math.min(
            parentLocalR * 0.92,
            Math.max(0.008, boughR * (0.46 - attachT * 0.16)),
          );
          const secREnd = Math.min(secR * 0.7, 0.0042);
          const secId = branches.length;

          branches.push({
            id: secId,
            parentId: boughId,
            points: sPts,
            rStart: secR,
            rEnd: secREnd,
            order: 2,
            flexStart: secFlexStart,
            flexEnd: secFlexEnd,
            windPhase,
            shadeFactor: 0.88 + hFrac * 0.1,
          });

          const sSpine = new BranchSpine(sPts, 2);

          // 4. Planar Pectinate Fir Frond Shoots along each secondary branchlet
          const shootsPerSec = hFrac < 0.36 ? 2 : 1;
          for (let sh = 0; sh < shootsPerSec; sh++) {
            const shT = shootsPerSec === 1 ? 0.62 : sh === 0 ? 0.4 : 0.88;
            const shOrigin = sSpine.getPointAt(shT);
            const sTan = sSpine.getTangentAt(shT);
            const sLocalAz = Math.atan2(sTan.x, sTan.z);
            const shAz =
              sh === shootsPerSec - 1
                ? sLocalAz + rng.range(-0.18, 0.18)
                : sLocalAz + side * rng.range(0.45, 0.72);
            const shLen = rng.range(0.62, 0.9) * (0.76 + conicalFactor * 0.36);
            const shEnd = new THREE.Vector3(
              shOrigin.x + Math.sin(shAz) * shLen,
              shOrigin.y + shLen * rng.range(-0.04, 0.12),
              shOrigin.z + Math.cos(shAz) * shLen,
            );
            const shPts = buildFirBoughPoints(shOrigin, shEnd, shLen * 0.04, shLen * 0.06, shLen * 0.04, rng);
            const shFlexStart = sampleLinearFlex(secFlexStart, secFlexEnd, shT);
            const shFlexEnd = shFlexStart + 0.16;

            shoots.push({
              parentBranchId: secId,
              points: shPts,
              rStart: Math.min(0.005, sampleTaperedRadius(secR, secREnd, shT) * 0.95),
              rEnd: 0.0022,
              leafScale: needleScaleBase * rng.range(0.86, 1.1),
              foliageType: 'conifer',
              flexStart: shFlexStart,
              flexEnd: shFlexEnd,
              windFlex: rng.range(0.55, 0.92),
              windPhase,
              seed: Math.floor(rng.next() * 0xffffffff) >>> 0,
              exposure: Math.min(1, Math.max(0, hFrac * 0.5 + attachT * 0.4 + rng.range(-0.08, 0.12))),
              priority: rng.next(),
            });
          }
        }
      }

      // Terminal feathery fir shoot extending from the tip of every primary bough
      const bTip = bSpine.getPointAt(0.95);
      const bTipTan = bSpine.getTangentAt(0.95);
      const bTipYaw = Math.atan2(bTipTan.x, bTipTan.z);
      const termLen = rng.range(0.42, 0.64) * (0.68 + conicalFactor * 0.38);
      const termEnd = new THREE.Vector3(
        bTip.x + Math.sin(bTipYaw) * termLen,
        bTip.y + termLen * (0.06 + hFrac * 0.1),
        bTip.z + Math.cos(bTipYaw) * termLen,
      );
      const termFlexStart = sampleLinearFlex(bFlexStart, bFlexEnd, 0.95);
      shoots.push({
        parentBranchId: boughId,
        points: buildFirBoughPoints(bTip, termEnd, termLen * 0.03, termLen * 0.08, termLen * 0.03, rng),
        rStart: Math.min(0.0055, sampleTaperedRadius(boughR, boughREnd, 0.95) * 0.92),
        rEnd: 0.0024,
        leafScale: needleScaleBase * rng.range(0.9, 1.12),
        foliageType: 'conifer',
        flexStart: termFlexStart,
        flexEnd: termFlexStart + 0.16,
        windFlex: rng.range(0.65, 1.0),
        windPhase,
        seed: Math.floor(rng.next() * 0xffffffff) >>> 0,
        exposure: Math.min(1, 0.55 + hFrac * 0.45),
        priority: rng.next() * 0.85,
      });
    }
  }

  // 5. Apical Spire Crown: 4 ascending pectinate fir shoots crowning the very top of the trunk
  const apexAttach = sampleTrunk(0.95);
  const apexBase = apexAttach.pos;
  for (let a = 0; a < 4; a++) {
    const aAz = inwardAngle + (a / 4) * Math.PI * 2 + rng.range(-0.2, 0.2);
    const aLen = rng.range(0.38, 0.54);
    const aEnd = new THREE.Vector3(
      apexBase.x + Math.sin(aAz) * aLen * 0.72,
      apexBase.y + aLen * 0.68,
      apexBase.z + Math.cos(aAz) * aLen * 0.72,
    );
    shoots.push({
      parentBranchId: apexAttach.branchId,
      points: [apexBase.clone(), apexBase.clone().lerp(aEnd, 0.5), aEnd],
      rStart: Math.min(0.0048, apexAttach.radius * 0.85),
      rEnd: 0.0022,
      leafScale: needleScaleBase * 0.86,
      foliageType: 'conifer',
      flexStart: apexAttach.flex,
      flexEnd: apexAttach.flex + 0.16,
      windFlex: 0.75,
      windPhase,
      seed: Math.floor(rng.next() * 0xffffffff) >>> 0,
      exposure: 1.0,
      priority: rng.next() * 0.5,
    });
  }

  // Keep branches in ID order (branches[id].id === id); sort shoots by priority for smooth density calibration
  shoots.sort((a, b) => a.priority - b.priority);

  // Authentic Taiwan Fir (Abies kawakamii) cool deep alpine emerald + glaucous silvery-green palette
  const hueShift = rng.range(-0.018, 0.018);
  const stratumLight = stratum === 0 ? -0.035 : stratum === 1 ? 0.0 : 0.04;
  const baseLeafColor = new THREE.Color('#183D2A').offsetHSL(
    hueShift,
    rng.range(-0.04, 0.04),
    stratumLight + rng.range(-0.02, 0.02),
  );
  const tipLeafColor = new THREE.Color('#427356').offsetHSL(
    hueShift,
    rng.range(-0.04, 0.05),
    stratumLight + rng.range(-0.02, 0.03),
  );
  // Ash-gray-brown fissured subalpine fir bark + characteristic pale buff-brown young shoots
  const barkColor = new THREE.Color('#534C46').offsetHSL(
    rng.range(-0.012, 0.012),
    rng.range(-0.03, 0.03),
    rng.range(-0.05, 0.05),
  );
  const twigColor = new THREE.Color('#7C6752').offsetHSL(
    rng.range(-0.015, 0.015),
    rng.range(-0.04, 0.04),
    rng.range(-0.04, 0.04),
  );

  // Cap upright cones to a tasteful sparse scatter (5–8 cones max) so they never alter cover
  const cappedCones = uprightCones.slice(0, rng.int(5, 8));

  return {
    index: treeIndex,
    stratum,
    foliageType: 'conifer',
    treeColorHex,
    crownHeightM,
    baseLeafColor,
    tipLeafColor,
    barkColor,
    twigColor,
    branches,
    shoots,
    uprightCones: cappedCones.length > 0 ? cappedCones : undefined,
  };
}

/**
 * Helper for iconic gnarled, serpentine-twisting Oak (Quercus) branches:
 * Builds a 5-to-6-point crooked limb path featuring bold sinusoidal S-meandering,
 * distinct horizontal elbows, and natural gravity-dip-then-upward-sweep profiles
 * modeled after ancient spreading oak canopies.
 */
function buildGnarledOakBranchPoints(
  start: THREE.Vector3,
  end: THREE.Vector3,
  archLift: number,
  serpentineAmp: number,
  elbowKink: number,
  rng: SeededRNG,
  steps = 5,
): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [start.clone()];
  const span = end.clone().sub(start);
  const horizPerp = new THREE.Vector3(-span.z, 0, span.x);
  if (horizPerp.lengthSq() > 1e-4) horizPerp.normalize();
  else horizPerp.set(1, 0, 0);

  const sPhase = rng.range(0, Math.PI * 2);
  const sCycles = rng.range(1.15, 1.85);
  let elbowDrift = 0;

  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const envelope = Math.sin(t * Math.PI);
    elbowDrift += rng.range(-elbowKink, elbowKink);

    const pt = start.clone().lerp(end, t);
    // Bold serpentine S-curve + gnarled oak elbow kink
    const lateral =
      Math.sin(t * Math.PI * sCycles + sPhase) * serpentineAmp * envelope +
      elbowDrift * envelope * 0.65;
    pt.addScaledVector(horizPerp, lateral);

    // Subtle organic dip-and-lift undulation along spreading oak limbs
    const verticalWave =
      Math.sin(t * Math.PI) * archLift +
      Math.sin(t * Math.PI * 2.2 + sPhase) * (serpentineAmp * 0.28) * envelope;
    pt.y += verticalWave;
    pts.push(pt);
  }
  pts.push(end.clone());
  return pts;
}

/**
 * Constructs a richly detailed, gnarled, wide-spreading Quercus robur (European / Pedunculate Oak):
 * Inspired by ProcThreeTree's Quercus robur growth recipe (short stout fluted bole, broad planar
 * spread ratio, bold crooked elbow dichotomy, gravity-dipped then phototropically upturned primary
 * boughs, fine dark twisting tertiary filigree, and sunlit cumulus-like lobed oak leaf domes).
 */
function generateOakTreeSkeleton(
  treeIndex: number,
  stratum: 0 | 1 | 2,
  treeColorHex: string,
  difficulty: DifficultyLevel,
  azimuth: number,
  trunkDistance: number,
  hasRareFruit: boolean,
  rng: SeededRNG,
): TreeSkeletonBlueprint {
  const crownHeightM =
    stratum === 0
      ? rng.range(10.8, 13.4)
      : stratum === 1
        ? rng.range(14.5, 18.2)
        : rng.range(18.6, 22.4);

  // Classic Quercus robur monumental stout bole with deep sculptural fluting
  const trunkBaseR =
    stratum === 0
      ? rng.range(0.17, 0.23)
      : stratum === 1
        ? rng.range(0.28, 0.4)
        : rng.range(0.38, 0.5);

  const tx = Math.sin(azimuth) * trunkDistance;
  const tz = Math.cos(azimuth) * trunkDistance;
  const inwardAngle = azimuth + Math.PI + rng.range(-0.3, 0.3);
  const inX = Math.sin(inwardAngle);
  const inZ = Math.cos(inwardAngle);

  const windPhase = rng.range(0, Math.PI * 2);
  const branches: BranchSegmentSpec[] = [];
  const shoots: FoliageShootSpec[] = [];

  // 1. Order 0: Tall, muscular, deeply furrowed forest Quercus robur trunk rising to clear crown base
  const forkHeight = crownHeightM * rng.range(0.45, 0.54);
  const trunkLean = rng.range(0.24, 0.68);
  const trunkBase = new THREE.Vector3(tx, 0, tz);
  const trunkTop = new THREE.Vector3(
    tx + inX * trunkLean,
    forkHeight,
    tz + inZ * trunkLean,
  );
  const trunkPts = buildGnarledOakBranchPoints(
    trunkBase,
    trunkTop,
    0.0,
    0.16,
    0.12,
    rng,
    5,
  );
  const trunkREnd = trunkBaseR * 0.7;
  const trunkFlexStart = 0.0;
  const trunkFlexEnd = 0.055;
  const trunkId = branches.length;
  branches.push({
    id: trunkId,
    parentId: null,
    points: trunkPts,
    rStart: trunkBaseR,
    rEnd: trunkREnd,
    order: 0,
    flexStart: trunkFlexStart,
    flexEnd: trunkFlexEnd,
    windPhase,
    shadeFactor: 0.84,
    fluteDepth: 0.135,
    ridgeFreq: 7,
  });
  const trunkSpine = new BranchSpine(trunkPts, 0, 0.135);

  // 2. Order 1: Clean architectural Quercus robur primary boughs with lush foliage clouds
  const primaryCount = difficulty === 1 ? 4 : rng.int(4, 5);
  const boughReachBase = crownHeightM * rng.range(0.62, 0.84);
  const leafScaleBase = rng.range(0.21, 0.27) * (0.72 + (crownHeightM / 12.5) * 0.38);

  for (let b = 0; b < primaryCount; b++) {
    const fanFrac = primaryCount > 1 ? b / (primaryCount - 1) - 0.5 : 0;
    const bAz = inwardAngle + fanFrac * 2.68 + rng.range(-0.2, 0.2);
    const isLowSweeper = b === 0 || b === primaryCount - 1;
    const isCentralCrown = Math.abs(fanFrac) < 0.22;
    const bReach =
      boughReachBase *
      (isLowSweeper
        ? rng.range(0.98, 1.26)
        : isCentralCrown
          ? rng.range(0.84, 1.14)
          : rng.range(0.8, 1.16));
    const bRise = isLowSweeper
      ? (crownHeightM - forkHeight) * rng.range(0.24, 0.46)
      : isCentralCrown
        ? (crownHeightM - forkHeight) * rng.range(0.72, 1.06)
        : (crownHeightM - forkHeight) * rng.range(0.48, 0.88);

    // Strictly grounded on the rendered fluted trunk spine so primary boughs NEVER detach
    const trunkAttachT = isLowSweeper
      ? rng.range(0.72, 0.86)
      : isCentralCrown
        ? rng.range(0.94, 0.98)
        : rng.range(0.84, 0.95);
    const pStart = trunkSpine.getPointAt(trunkAttachT);
    const pEnd = new THREE.Vector3(
      pStart.x + Math.sin(bAz) * bReach,
      pStart.y + bRise,
      pStart.z + Math.cos(bAz) * bReach,
    );

    const bPts = buildGnarledOakBranchPoints(
      pStart,
      pEnd,
      isLowSweeper ? -bReach * rng.range(0.06, 0.16) : bRise * rng.range(0.08, 0.22),
      bReach * rng.range(0.16, 0.27),
      bReach * 0.14,
      rng,
      7,
    );
    // Subtle phototropic upturn on the outer quarter of sweeping horizontal oak boughs
    if (isLowSweeper && bPts.length >= 6) {
      bPts[bPts.length - 2].y += bReach * 0.055;
      bPts[bPts.length - 1].y += bReach * 0.11;
    }

    const trunkLocalR = sampleTaperedRadius(trunkBaseR, trunkREnd, trunkAttachT);
    const boughR = Math.min(
      trunkLocalR * 0.86,
      trunkBaseR * (isLowSweeper ? rng.range(0.4, 0.52) : rng.range(0.35, 0.48)),
    );
    const boughREnd = boughR * 0.3;
    const bFlexStart = sampleLinearFlex(trunkFlexStart, trunkFlexEnd, trunkAttachT);
    const bFlexEnd = bFlexStart + 0.19;
    const boughId = branches.length;

    branches.push({
      id: boughId,
      parentId: trunkId,
      points: bPts,
      rStart: boughR,
      rEnd: boughREnd,
      order: 1,
      flexStart: bFlexStart,
      flexEnd: bFlexEnd,
      windPhase,
      shadeFactor: 0.89,
      fluteDepth: 0.095,
      ridgeFreq: 6,
    });

    const bSpine = new BranchSpine(bPts, 1, 0.095);

    // 3. Order 2: Clean wide-angle dichotomous secondary limbs (fewer cluttered sticks)
    const secCount = difficulty === 1 ? 2 : rng.int(2, 3);
    for (let s = 0; s < secCount; s++) {
      const attachT = Math.min(0.95, 0.22 + (s / Math.max(1, secCount - 1)) * 0.73);
      const sOrigin = bSpine.getPointAt(attachT);
      const bTan = bSpine.getTangentAt(attachT);
      const localBAz = Math.atan2(bTan.x, bTan.z);

      const sideSign = s % 2 === 0 ? 1 : -1;
      const isApicalFork = s === secCount - 1;
      const sAz =
        localBAz +
        (isApicalFork ? sideSign * rng.range(0.34, 0.68) : sideSign * rng.range(0.76, 1.38));
      const sLen = bReach * rng.range(0.36, 0.58) * (1.14 - attachT * 0.34);
      const sRise = sLen * rng.range(0.04, 0.36);

      const sEnd = new THREE.Vector3(
        sOrigin.x + Math.sin(sAz) * sLen,
        sOrigin.y + sRise,
        sOrigin.z + Math.cos(sAz) * sLen,
      );
      const sPts = buildGnarledOakBranchPoints(
        sOrigin,
        sEnd,
        sLen * rng.range(-0.05, 0.15),
        sLen * rng.range(0.17, 0.27),
        sLen * 0.16,
        rng,
        5,
      );

      const boughLocalR = sampleTaperedRadius(boughR, boughREnd, attachT);
      const secR = Math.min(
        boughLocalR * 0.88,
        Math.max(0.024, boughR * (0.52 - attachT * 0.18)),
      );
      const secREnd = Math.max(0.0085, secR * 0.33);
      const secFlexStart = sampleLinearFlex(bFlexStart, bFlexEnd, attachT);
      const secFlexEnd = secFlexStart + 0.19;
      const secId = branches.length;

      branches.push({
        id: secId,
        parentId: boughId,
        points: sPts,
        rStart: secR,
        rEnd: secREnd,
        order: 2,
        flexStart: secFlexStart,
        flexEnd: secFlexEnd,
        windPhase,
        shadeFactor: 0.93,
        fluteDepth: 0.06,
        ridgeFreq: 4,
      });

      const sSpine = new BranchSpine(sPts, 2, 0.06);

      // 4. Order 3: Clean tertiary branches supporting lush oak leaf clusters
      const tertCount = 2;
      for (let tw = 0; tw < tertCount; tw++) {
        const twT = Math.min(0.96, 0.3 + (tw / Math.max(1, tertCount - 1)) * 0.66);
        const twOrigin = sSpine.getPointAt(twT);
        const sTan = sSpine.getTangentAt(twT);
        const localSAz = Math.atan2(sTan.x, sTan.z);

        const twSide = tw % 2 === 0 ? 1 : -1;
        const twAz = localSAz + twSide * rng.range(0.56, 1.18);
        const twLen = sLen * rng.range(0.38, 0.62);
        const twEnd = new THREE.Vector3(
          twOrigin.x + Math.sin(twAz) * twLen,
          twOrigin.y + twLen * rng.range(0.02, 0.28),
          twOrigin.z + Math.cos(twAz) * twLen,
        );
        const twPts = buildGnarledOakBranchPoints(
          twOrigin,
          twEnd,
          twLen * 0.08,
          twLen * 0.19,
          twLen * 0.14,
          rng,
          4,
        );

        const secLocalR = sampleTaperedRadius(secR, secREnd, twT);
        const twRStart = Math.min(secLocalR * 0.9, Math.max(0.0095, secR * 0.44));
        const twREnd = Math.min(twRStart * 0.68, 0.0056);
        const twFlexStart = sampleLinearFlex(secFlexStart, secFlexEnd, twT);
        const twFlexEnd = twFlexStart + 0.19;
        const twId = branches.length;

        branches.push({
          id: twId,
          parentId: secId,
          points: twPts,
          rStart: twRStart,
          rEnd: twREnd,
          order: 3,
          flexStart: twFlexStart,
          flexEnd: twFlexEnd,
          windPhase,
          shadeFactor: 0.97,
        });

        const twSpine = new BranchSpine(twPts, 3);

        // 5. Order 4: Lush oak rosette shoots (2 per tertiary branch, densely leafed)
        const shootCount = 2;
        const shTs = [0.52, 0.95];
        for (let sh = 0; sh < shootCount; sh++) {
          const shT = shTs[sh];
          const shOrigin = twSpine.getPointAt(shT);
          const twTan = twSpine.getTangentAt(shT);
          const localTwAz = Math.atan2(twTan.x, twTan.z);
          const isTerminal = sh === shootCount - 1;
          const shSide = sh % 2 === 0 ? (twSide > 0 ? -1 : 1) : twSide;
          const shAz =
            localTwAz +
            (isTerminal ? rng.range(-0.34, 0.34) : shSide * rng.range(0.55, 1.05));
          const shLen = rng.range(0.32, 0.54);
          const shEnd = new THREE.Vector3(
            shOrigin.x + Math.sin(shAz) * shLen,
            shOrigin.y + shLen * rng.range(-0.02, 0.24),
            shOrigin.z + Math.cos(shAz) * shLen,
          );
          const shPts = buildOrganicBranchPoints(
            shOrigin,
            shEnd,
            shLen * 0.06,
            shLen * 0.14,
            rng,
            3,
          );

          const exposure = Math.min(
            1,
            Math.max(0, attachT * 0.45 + twT * 0.38 + (isTerminal ? 0.14 : 0) + rng.range(-0.08, 0.14)),
          );
          const shFlexStart = sampleLinearFlex(twFlexStart, twFlexEnd, shT);
          const shFlexEnd = shFlexStart + 0.15;

          shoots.push({
            parentBranchId: twId,
            points: shPts,
            rStart: Math.min(0.0058, sampleTaperedRadius(twRStart, twREnd, shT) * 0.94),
            rEnd: 0.003,
            leafScale: leafScaleBase * rng.range(0.84, 1.18),
            foliageType: 'oak',
            flexStart: shFlexStart,
            flexEnd: shFlexEnd,
            windFlex: rng.range(0.58, 0.98),
            windPhase,
            seed: Math.floor(rng.next() * 0xffffffff) >>> 0,
            exposure,
            priority: rng.next(),
          });
        }
      }
    }
  }

  // Keep branches in ID order (branches[id].id === id); sort shoots by priority
  shoots.sort((a, b) => a.priority - b.priority);

  // Pedunculate Oak long-stalked paired acorn Easter egg (7–11 sparse fruiting shoots across the crown)
  if (hasRareFruit && shoots.length > 0) {
    const fruitTone: 'brown' | 'orange' = rng.chance(0.58) ? 'brown' : 'orange';
    const maxFruits = rng.int(7, 11);
    let assigned = 0;
    const step = Math.max(2, Math.floor(shoots.length / (maxFruits * 1.35)));
    for (let i = 1; i < shoots.length && assigned < maxFruits; i += step) {
      if (shoots[i].exposure >= 0.3) {
        shoots[i].hasFruit = true;
        shoots[i].fruitTone = fruitTone;
        assigned++;
      }
    }
  }

  // Authentic Quercus robur sunlit forest palette:
  // Deep glossy forest olive-emerald inner canopy warming to luminous sunlit chartreuse-green outer rims
  // paired with weathered ash-gray-brown deeply furrowed ancient oak bark.
  const hueShift = rng.range(-0.016, 0.016);
  const stratumLight = stratum === 0 ? -0.045 : stratum === 1 ? 0.0 : 0.04;
  const baseLeafColor = new THREE.Color('#275A1E').offsetHSL(
    hueShift,
    rng.range(-0.03, 0.05),
    stratumLight + rng.range(-0.02, 0.02),
  );
  const tipLeafColor = new THREE.Color('#88BA34').offsetHSL(
    hueShift,
    rng.range(-0.04, 0.06),
    stratumLight + rng.range(-0.02, 0.03),
  );
  const barkColor = new THREE.Color('#7C7266').offsetHSL(
    rng.range(-0.012, 0.012),
    rng.range(-0.03, 0.03),
    rng.range(-0.05, 0.05),
  );
  const twigColor = new THREE.Color('#726758').offsetHSL(
    rng.range(-0.015, 0.015),
    rng.range(-0.04, 0.04),
    rng.range(-0.04, 0.04),
  );

  return {
    index: treeIndex,
    stratum,
    foliageType: 'oak',
    treeColorHex,
    crownHeightM,
    baseLeafColor,
    tipLeafColor,
    barkColor,
    twigColor,
    branches,
    shoots,
  };
}

/**
 * Recursively constructs an intricate 5-order woody forest tree skeleton
 * (trunk -> gnarled primary boughs -> secondary limbs -> tertiary branches -> terminal leafy twigs)
 * arching organically over the understory station with natural crown-shyness sky channels.
 */
function generateTreeSkeleton(
  treeIndex: number,
  stratum: 0 | 1 | 2,
  foliageType: CanopyFoliageType,
  treeColorHex: string,
  difficulty: DifficultyLevel,
  azimuth: number,
  trunkDistance: number,
  hasRareFruit: boolean,
  rng: SeededRNG,
): TreeSkeletonBlueprint {
  if (foliageType === 'conifer') {
    return generateConiferTreeSkeleton(
      treeIndex,
      stratum,
      treeColorHex,
      difficulty,
      azimuth,
      trunkDistance,
      hasRareFruit,
      rng,
    );
  }
  if (foliageType === 'oak') {
    return generateOakTreeSkeleton(
      treeIndex,
      stratum,
      treeColorHex,
      difficulty,
      azimuth,
      trunkDistance,
      hasRareFruit,
      rng,
    );
  }
  const crownHeightM =
    stratum === 0
      ? rng.range(10.2, 12.8)
      : stratum === 1
        ? rng.range(14.2, 17.8)
        : rng.range(18.4, 22.2);

  const trunkBaseR =
    stratum === 0
      ? rng.range(0.11, 0.16)
      : stratum === 1
        ? rng.range(0.19, 0.29)
        : rng.range(0.27, 0.38);

  const tx = Math.sin(azimuth) * trunkDistance;
  const tz = Math.cos(azimuth) * trunkDistance;
  const inwardAngle = azimuth + Math.PI + rng.range(-0.38, 0.38);
  const inX = Math.sin(inwardAngle);
  const inZ = Math.cos(inwardAngle);

  const windPhase = rng.range(0, Math.PI * 2);
  const branches: BranchSegmentSpec[] = [];
  const shoots: FoliageShootSpec[] = [];

  // 1. Order 0: Tall Forest Main Trunk rising to self-pruned clear crown base (枝下高)
  const forkHeight = crownHeightM * rng.range(0.48, 0.58);
  const trunkLean = rng.range(0.28, 0.85);
  const trunkBase = new THREE.Vector3(tx, 0, tz);
  const trunkTop = new THREE.Vector3(
    tx + inX * trunkLean,
    forkHeight,
    tz + inZ * trunkLean,
  );
  const trunkPoints = buildOrganicBranchPoints(
    trunkBase,
    trunkTop,
    0.0,
    0.16,
    rng,
    4,
  );
  const trunkREnd = trunkBaseR * 0.6;
  const trunkFlexStart = 0.0;
  const trunkFlexEnd = 0.06;
  const trunkId = branches.length;
  branches.push({
    id: trunkId,
    parentId: null,
    points: trunkPoints,
    rStart: trunkBaseR,
    rEnd: trunkREnd,
    order: 0,
    flexStart: trunkFlexStart,
    flexEnd: trunkFlexEnd,
    windPhase,
    shadeFactor: 0.78,
  });
  const trunkSpine = new BranchSpine(trunkPoints, 0);

  // 2. Order 1: Clean Primary Boughs arching outward & inward across the sky frustum
  const primaryCount = difficulty === 1 ? 3 : rng.int(3, 4);
  const boughReachBase = crownHeightM * rng.range(0.48, 0.7);
  // Lush height-aware leaf scale so fuller foliage dominates cleanly over fewer woody branches
  const leafScaleBase =
    (foliageType === 'pinnate'
      ? rng.range(0.22, 0.28)
      : foliageType === 'palmate'
        ? rng.range(0.24, 0.32)
        : rng.range(0.2, 0.27)) *
    (0.68 + (crownHeightM / 12.5) * 0.42);

  for (let b = 0; b < primaryCount; b++) {
    const fanFrac = primaryCount > 1 ? b / (primaryCount - 1) - 0.5 : 0;
    const bAz = inwardAngle + fanFrac * 2.18 + rng.range(-0.22, 0.22);
    const bReach = boughReachBase * rng.range(0.78, 1.22);
    const bRise = (crownHeightM - forkHeight) * rng.range(0.62, 1.14);

    // Sample directly on the rendered trunk spine so primary boughs NEVER detach from the trunk
    const trunkAttachT =
      b === Math.floor(primaryCount / 2) ? rng.range(0.94, 0.97) : rng.range(0.84, 0.96);
    const pStart = trunkSpine.getPointAt(trunkAttachT);
    const pEnd = new THREE.Vector3(
      pStart.x + Math.sin(bAz) * bReach,
      pStart.y + bRise,
      pStart.z + Math.cos(bAz) * bReach,
    );
    const bPts = buildOrganicBranchPoints(
      pStart,
      pEnd,
      bRise * rng.range(0.18, 0.34),
      bReach * 0.14,
      rng,
      4,
    );

    const trunkLocalR = sampleTaperedRadius(trunkBaseR, trunkREnd, trunkAttachT);
    const boughR = Math.min(trunkLocalR * 0.86, trunkBaseR * rng.range(0.32, 0.44));
    const boughREnd = boughR * 0.32;
    const bFlexStart = sampleLinearFlex(trunkFlexStart, trunkFlexEnd, trunkAttachT);
    const bFlexEnd = bFlexStart + 0.2;
    const boughId = branches.length;

    branches.push({
      id: boughId,
      parentId: trunkId,
      points: bPts,
      rStart: boughR,
      rEnd: boughREnd,
      order: 1,
      flexStart: bFlexStart,
      flexEnd: bFlexEnd,
      windPhase,
      shadeFactor: 0.84,
    });

    const bSpine = new BranchSpine(bPts, 1);

    // 3. Order 2: Clean Secondary Limbs forking at natural 32°-58° angles
    const secCount = difficulty === 1 ? 2 : rng.int(2, 3);
    for (let s = 0; s < secCount; s++) {
      const attachT = Math.min(0.95, 0.26 + (s / Math.max(1, secCount - 1)) * 0.69);
      const sOrigin = bSpine.getPointAt(attachT);
      const bTan = bSpine.getTangentAt(attachT);
      const localBAz = Math.atan2(bTan.x, bTan.z);

      const sideSign = s % 2 === 0 ? 1 : -1;
      const sAz = localBAz + sideSign * rng.range(0.48, 1.02);
      const sLen = bReach * rng.range(0.34, 0.54) * (1.14 - attachT * 0.32);
      const sRise = sLen * rng.range(0.14, 0.46);

      const sEnd = new THREE.Vector3(
        sOrigin.x + Math.sin(sAz) * sLen,
        sOrigin.y + sRise,
        sOrigin.z + Math.cos(sAz) * sLen,
      );
      const sPts = buildOrganicBranchPoints(
        sOrigin,
        sEnd,
        sLen * rng.range(0.08, 0.18),
        sLen * 0.15,
        rng,
        3,
      );

      const boughLocalR = sampleTaperedRadius(boughR, boughREnd, attachT);
      const secR = Math.min(
        boughLocalR * 0.9,
        Math.max(0.018, boughR * (0.48 - attachT * 0.16)),
      );
      const secREnd = Math.max(0.008, secR * 0.34);
      const secFlexStart = sampleLinearFlex(bFlexStart, bFlexEnd, attachT);
      const secFlexEnd = secFlexStart + 0.2;
      const secId = branches.length;

      branches.push({
        id: secId,
        parentId: boughId,
        points: sPts,
        rStart: secR,
        rEnd: secREnd,
        order: 2,
        flexStart: secFlexStart,
        flexEnd: secFlexEnd,
        windPhase,
        shadeFactor: 0.9,
      });

      const sSpine = new BranchSpine(sPts, 2);

      // 4. Order 3: Clean Tertiary Branches fanning into lush sky-catching leaf sprays
      const tertCount = 2;
      for (let tw = 0; tw < tertCount; tw++) {
        const twT = Math.min(0.95, 0.28 + (tw / Math.max(1, tertCount - 1)) * 0.67);
        const twOrigin = sSpine.getPointAt(twT);
        const sTan = sSpine.getTangentAt(twT);
        const localSAz = Math.atan2(sTan.x, sTan.z);

        const twSide = tw % 2 === 0 ? 1 : -1;
        const twAz = localSAz + twSide * rng.range(0.38, 0.92);
        const twLen = sLen * rng.range(0.38, 0.6);
        const twEnd = new THREE.Vector3(
          twOrigin.x + Math.sin(twAz) * twLen,
          twOrigin.y + twLen * rng.range(0.06, 0.26),
          twOrigin.z + Math.cos(twAz) * twLen,
        );
        const twPts = buildOrganicBranchPoints(
          twOrigin,
          twEnd,
          twLen * 0.08,
          twLen * 0.14,
          rng,
          3,
        );

        const secLocalR = sampleTaperedRadius(secR, secREnd, twT);
        const twRStart = Math.min(secLocalR * 0.92, Math.max(0.009, secR * 0.42));
        const twREnd = Math.min(twRStart * 0.72, 0.0055);
        const twFlexStart = sampleLinearFlex(secFlexStart, secFlexEnd, twT);
        const twFlexEnd = twFlexStart + 0.2;
        const twId = branches.length;

        branches.push({
          id: twId,
          parentId: secId,
          points: twPts,
          rStart: twRStart,
          rEnd: twREnd,
          order: 3,
          flexStart: twFlexStart,
          flexEnd: twFlexEnd,
          windPhase,
          shadeFactor: 0.96,
        });

        const twSpine = new BranchSpine(twPts, 3);

        // 5. Order 4: Terminal Leafy Shoots physically anchoring lush leaf sprays
        const shootCount = 2;
        for (let sh = 0; sh < shootCount; sh++) {
          const shT = Math.min(0.95, 0.36 + (sh / Math.max(1, shootCount - 1)) * 0.59);
          const shOrigin = twSpine.getPointAt(shT);
          const shAz =
            twAz +
            (sh === shootCount - 1 ? rng.range(-0.28, 0.28) : (sh % 2 === 0 ? 1 : -1) * rng.range(0.42, 0.92));
          const shLen =
            foliageType === 'pinnate'
              ? rng.range(0.45, 0.72)
              : rng.range(0.42, 0.76);
          const shEnd = new THREE.Vector3(
            shOrigin.x + Math.sin(shAz) * shLen,
            shOrigin.y + shLen * rng.range(-0.04, 0.22),
            shOrigin.z + Math.cos(shAz) * shLen,
          );
          const shPts = buildOrganicBranchPoints(
            shOrigin,
            shEnd,
            shLen * 0.07,
            shLen * 0.12,
            rng,
            3,
          );

          // Outer crown shoots have higher sky exposure -> warmer sunlit green
          const exposure = Math.min(1, Math.max(0, attachT * 0.55 + twT * 0.35 + rng.range(-0.1, 0.15)));
          const shFlexStart = sampleLinearFlex(twFlexStart, twFlexEnd, shT);
          const shFlexEnd = shFlexStart + 0.16;

          shoots.push({
            parentBranchId: twId,
            points: shPts,
            rStart: Math.min(0.0055, sampleTaperedRadius(twRStart, twREnd, shT) * 0.95),
            rEnd: 0.0026,
            leafScale: leafScaleBase * rng.range(0.84, 1.18),
            foliageType,
            flexStart: shFlexStart,
            flexEnd: shFlexEnd,
            windFlex: rng.range(0.7, 1.15),
            windPhase,
            seed: Math.floor(rng.next() * 0xffffffff) >>> 0,
            exposure,
            priority: rng.next(),
          });
        }
      }
    }
  }

  // Distinct botanical species palettes per tree (rich forest greens with sunlit yellow-green tips)
  const speciesPalettes: Record<CanopyFoliageType, { base: string; tip: string; bark: string }> = {
    broadleaf: { base: '#25522B', tip: '#5D923C', bark: '#4A3D33' },
    oak: { base: '#2B5929', tip: '#649438', bark: '#463B32' },
    palmate: { base: '#31622C', tip: '#76A63F', bark: '#564A40' },
    pinnate: { base: '#2F6532', tip: '#72A843', bark: '#51463C' },
    conifer: { base: '#183D2A', tip: '#427356', bark: '#534C46' },
  };
  const pal = speciesPalettes[foliageType];
  const hueShift = rng.range(-0.025, 0.025);
  const stratumLight = stratum === 0 ? -0.045 : stratum === 1 ? 0.0 : 0.045;

  const baseLeafColor = new THREE.Color(pal.base).offsetHSL(
    hueShift,
    rng.range(-0.05, 0.05),
    stratumLight + rng.range(-0.025, 0.025),
  );
  const tipLeafColor = new THREE.Color(pal.tip).offsetHSL(
    hueShift,
    rng.range(-0.04, 0.06),
    stratumLight + rng.range(-0.02, 0.035),
  );
  const barkColor = new THREE.Color(pal.bark).offsetHSL(
    rng.range(-0.015, 0.015),
    rng.range(-0.04, 0.04),
    rng.range(-0.06, 0.05),
  );
  // Young terminal twigs & petioles blend subtly toward dark olive-brown
  const twigColor = barkColor.clone().lerp(baseLeafColor, 0.26);

  // Sort shoots deterministically by priority so calibration smoothly opens/closes canopy gaps
  shoots.sort((a, b) => a.priority - b.priority);

  // Rare botanical fruit Easter egg: sparsely tag 6–10 well-lit shoots on this fruiting tree
  if (hasRareFruit && shoots.length > 0) {
    const fruitTone: 'red' | 'orange' | 'brown' =
      foliageType === 'broadleaf'
        ? rng.chance(0.65)
          ? 'red'
          : 'orange'
        : foliageType === 'pinnate'
          ? rng.chance(0.55)
            ? 'orange'
            : 'brown'
          : foliageType === 'palmate'
            ? rng.chance(0.75)
              ? 'brown'
              : 'orange'
            : rng.chance(0.72)
              ? 'brown'
              : 'orange';

    const maxFruits = rng.int(6, 10);
    let assigned = 0;
    // Spread sparsely across priority ranks so even lower-density scenes show 3–5 tiny fruits
    const step = Math.max(2, Math.floor(shoots.length / (maxFruits * 1.4)));
    for (let i = 1; i < shoots.length && assigned < maxFruits; i += step) {
      if (shoots[i].exposure >= 0.3) {
        shoots[i].hasFruit = true;
        shoots[i].fruitTone = fruitTone;
        assigned++;
      }
    }
  }

  return {
    index: treeIndex,
    stratum,
    foliageType,
    treeColorHex,
    crownHeightM,
    baseLeafColor,
    tipLeafColor,
    barkColor,
    twigColor,
    branches,
    shoots,
  };
}

/**
 * Compiles a TreeSkeletonBlueprint into merged wood & leaf BufferGeometries at a given
 * foliage shoot density fraction (0.05 .. 1.0).
 * Enforces strict topological parent-chain closure so NO active branch, shoot, leaf, or cone
 * can EVER be orphaned from the trunk at any density level.
 */
function compileTreeGeometry(
  sk: TreeSkeletonBlueprint,
  foliageFraction: number,
  woodScaleFactor = 1.0,
): CanopyTreeEntry {
  const activeShootCount = Math.round(
    sk.shoots.length * Math.min(1, Math.max(0.0, foliageFraction)),
  );
  const activeConeCount =
    sk.uprightCones && sk.uprightCones.length > 0
      ? Math.max(
          1,
          Math.round(sk.uprightCones.length * Math.min(1, Math.max(0.35, foliageFraction))),
        )
      : 0;

  // Compute strict parent-chain closure: any active shoot, cone, or limb keeps all its ancestors down to the trunk
  const activeBranchMask = new Uint8Array(sk.branches.length);
  const markWithAncestors = (branchId: number | null) => {
    let cur = branchId;
    while (cur !== null && cur >= 0 && cur < sk.branches.length && !activeBranchMask[cur]) {
      activeBranchMask[cur] = 1;
      cur = sk.branches[cur].parentId;
    }
  };

  // 1. Always keep complete trunk (order 0) & primary boughs (order 1)
  const order2Ids: number[] = [];
  for (let i = 0; i < sk.branches.length; i++) {
    const br = sk.branches[i];
    if (br.order <= 1) {
      markWithAncestors(br.id);
    } else if (br.order === 2) {
      order2Ids.push(br.id);
    }
  }

  // 2. Keep only minimal bare secondary limbs so high-density crowns stay leafy rather than twiggy
  const bareOrder2Budget = Math.round(
    order2Ids.length * Math.min(0.28, Math.max(0.15, woodScaleFactor * 0.3)),
  );
  for (let i = 0; i < bareOrder2Budget; i++) {
    markWithAncestors(order2Ids[i]);
  }

  // 3. Guarantee EVERY active foliage shoot has its full parent branch chain down to the ground
  for (let i = 0; i < activeShootCount; i++) {
    markWithAncestors(sk.shoots[i].parentBranchId);
  }

  // 4. Guarantee EVERY active upright fir cone has its parent bough & trunk present
  if (sk.uprightCones) {
    for (let c = 0; c < activeConeCount; c++) {
      markWithAncestors(sk.uprightCones[c].parentBranchId);
    }
  }

  const woodParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < sk.branches.length; i++) {
    if (activeBranchMask[i]) {
      woodParts.push(buildBranchTube(sk.branches[i], sk.barkColor));
    }
  }

  // Optional rare upright Abies cones perched cleanly atop upper-whorl boughs
  if (sk.uprightCones && activeConeCount > 0) {
    for (let c = 0; c < activeConeCount; c++) {
      woodParts.push(buildUprightFirConeGeometry(sk.uprightCones[c]));
    }
  }

  const leafParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < activeShootCount; i++) {
    buildFoliageShoot(
      sk.shoots[i],
      sk.baseLeafColor,
      sk.tipLeafColor,
      sk.twigColor,
      woodParts,
      leafParts,
    );
  }

  const woodGeometry = mergeGeometries(woodParts, false) ?? new THREE.BufferGeometry();
  woodGeometry.computeBoundingSphere();
  for (const g of woodParts) g.dispose();

  let leafGeometry: THREE.BufferGeometry;
  if (leafParts.length > 0) {
    leafGeometry = mergeGeometries(leafParts, false) ?? new THREE.BufferGeometry();
    leafGeometry.computeBoundingSphere();
    for (const g of leafParts) g.dispose();
  } else {
    leafGeometry = new THREE.BufferGeometry();
    leafGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3));
    leafGeometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(0), 3));
    leafGeometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(0), 2));
    leafGeometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(0), 3));
    leafGeometry.setAttribute('aWindParam', new THREE.BufferAttribute(new Float32Array(0), 3));
  }

  return {
    index: sk.index,
    stratum: sk.stratum,
    foliageType: sk.foliageType,
    treeColorHex: sk.treeColorHex,
    woodGeometry,
    leafGeometry,
    crownHeightM: sk.crownHeightM,
  };
}

function computeCanopyJitteredTarget(sliderTarget: number, rng: SeededRNG): number {
  if (sliderTarget <= 1) {
    return rng.range(3.0, 9.5);
  }
  if (sliderTarget >= 99) {
    return rng.range(85, 94);
  }
  const maxJitter = Math.min(
    10.5,
    Math.max(4, Math.min(sliderTarget * 0.4, (100 - sliderTarget) * 0.4)),
  );
  return Math.max(4, Math.min(94, sliderTarget + rng.range(-maxJitter, maxJitter)));
}

/**
 * Generates a complete deterministic Forest Canopy scene:
 * 1. Constructs 5-order gnarled woody tree skeletons with botanically attached petioles & leaves.
 * 2. Calibrates active trees & shoot density via fast 256x192 GPU perspective probes
 *    toward the jittered sky-occlusion target.
 * 3. Runs final 1024x768 non-MSAA fixed-FOV (65°, 4:3) sky-occlusion analysis excluding all gaps.
 */
export function generateCanopyScene(
  difficulty: DifficultyLevel,
  sliderTargetCover: number,
  seed: number,
): GeneratedCanopyScene {
  const engine = getSharedCoverageEngine();
  const rng = new SeededRNG(seed);
  const jitteredTarget = computeCanopyJitteredTarget(sliderTargetCover, rng.fork(19));

  const maxTreePool =
    difficulty === 1 ? 4 : difficulty === 2 ? 6 : difficulty === 3 ? 7 : 8;

  const strataByDifficulty: Record<DifficultyLevel, Array<0 | 1 | 2>> = {
    1: [1, 1, 1, 1],
    2: [1, 1, 0, 1, 1, 0],
    3: [1, 0, 1, 2, 1, 0, 1],
    4: [0, 1, 2, 0, 1, 2, 1, 0],
  };

  const foliageByDifficulty: Record<DifficultyLevel, CanopyFoliageType[]> = {
    1: ['broadleaf', 'oak', 'conifer'],
    2: ['broadleaf', 'oak', 'palmate', 'conifer'],
    3: ['broadleaf', 'oak', 'palmate', 'pinnate', 'conifer'],
    4: ['broadleaf', 'oak', 'palmate', 'pinnate', 'conifer'],
  };

  // Stand composition: ~30% pure native oak groves, ~25% pure Abies fir groves, ~45% mixed broadleaf-conifer stands.
  const standRng = rng.fork(73);
  const standRoll = standRng.next();
  const isPureOakStand = standRoll < 0.3;
  const isPureFirStand = !isPureOakStand && standRoll < 0.55;

  // Botanical fruit/cone surprise (~55% of scenes; occasional 2nd fruiting tree in L2–L4 stands)
  const fruitRng = rng.fork(91);
  const fruitingTreeSet = new Set<number>();
  if (fruitRng.chance(0.55)) {
    const candidatePool = difficulty === 1 ? [0, 1] : [0, 1, 2];
    const shuffled = fruitRng.shuffle(candidatePool);
    fruitingTreeSet.add(shuffled[0]);
    if (candidatePool.length >= 3 && fruitRng.chance(0.28)) {
      fruitingTreeSet.add(shuffled[1]);
    }
  }

  const skeletons: TreeSkeletonBlueprint[] = [];
  const startAz = rng.range(0, Math.PI * 2);

  for (let i = 0; i < maxTreePool; i++) {
    const stratum = strataByDifficulty[difficulty][i % strataByDifficulty[difficulty].length];
    const fTypes = foliageByDifficulty[difficulty];
    const foliageType: CanopyFoliageType = isPureOakStand
      ? 'oak'
      : isPureFirStand
        ? 'conifer'
        : fTypes[rng.int(0, fTypes.length - 1)];
    const colorArr = STRATUM_COLORS[stratum];
    const treeColorHex = colorArr[i % colorArr.length];

    // Golden-angle spacing around the 10 x 10 m forest plot with clear floor space at center
    const az = startAz + i * 2.39996 + rng.range(-0.32, 0.32);
    const baseDist =
      foliageType === 'conifer'
        ? stratum === 0
          ? rng.range(3.4, 5.6)
          : stratum === 1
            ? rng.range(4.2, 6.8)
            : rng.range(5.2, 8.2)
        : stratum === 0
          ? rng.range(3.6, 6.0)
          : stratum === 1
            ? rng.range(4.5, 7.6)
            : rng.range(5.6, 9.0);

    skeletons.push(
      generateTreeSkeleton(
        i,
        stratum,
        foliageType,
        treeColorHex,
        difficulty,
        az,
        baseDist,
        fruitingTreeSet.has(i),
        rng.fork(200 + i * 47),
      ),
    );
  }

  let activeTreeCount = Math.max(
    difficulty === 1 ? 2 : 3,
    Math.min(maxTreePool, Math.round(2 + (jitteredTarget / 100) * (maxTreePool - 1.5))),
  );
  let foliageDensity = Math.max(0.16, Math.min(1.0, (jitteredTarget / 100) * 1.1));

  const buildActiveTrees = (treeCnt: number, fDensity: number): CanopyTreeEntry[] => {
    const woodScale = 0.5 + 0.5 * Math.min(1, fDensity * 1.15);
    return skeletons
      .slice(0, treeCnt)
      .map((sk) => compileTreeGeometry(sk, fDensity, woodScale));
  };

  const disposeTrees = (list: CanopyTreeEntry[]) => {
    for (const tr of list) {
      tr.woodGeometry.dispose();
      tr.leafGeometry.dispose();
    }
  };

  let trees = buildActiveTrees(activeTreeCount, foliageDensity);
  let iterations = 1;
  const maxIterations = 5;

  for (let step = 0; step < maxIterations; step++) {
    const probeCover = engine.measureQuickCanopyCover(trees, 256, 256);
    const diff = jitteredTarget - probeCover;

    if (Math.abs(diff) <= 4.0) break;

    const atMax = activeTreeCount >= maxTreePool && foliageDensity >= 0.99;
    const atMin = activeTreeCount <= 1 && foliageDensity <= 0.08;
    if ((diff > 0 && atMax) || (diff < 0 && atMin)) break;

    // Beer-Lambert gap-fraction calibration
    const curFrac = Math.max(0.02, Math.min(0.98, probeCover / 100));
    const tgtFrac = Math.max(0.02, Math.min(0.95, jitteredTarget / 100));
    const ratio = Math.max(
      0.38,
      Math.min(2.4, -Math.log(1 - tgtFrac) / Math.max(0.015, -Math.log(1 - curFrac))),
    );

    let nextTreeCount = activeTreeCount;
    let nextDensity = foliageDensity * (1 + (ratio - 1) * 0.8);

    if (nextDensity > 1.0 && nextTreeCount < maxTreePool) {
      const extra = Math.min(maxTreePool - nextTreeCount, Math.ceil((nextDensity - 1.0) * 3.5));
      nextTreeCount += extra;
      nextDensity = Math.min(1.0, nextDensity * (activeTreeCount / nextTreeCount) * 1.12);
    } else if (nextDensity < 0.25 && nextTreeCount > (difficulty === 1 ? 1 : 2)) {
      nextTreeCount = Math.max(difficulty === 1 ? 1 : 2, nextTreeCount - 1);
      nextDensity = Math.max(0.08, Math.min(0.85, nextDensity * 1.25));
    }

    nextDensity = Math.max(0.06, Math.min(1.0, nextDensity));
    if (
      nextTreeCount === activeTreeCount &&
      Math.abs(nextDensity - foliageDensity) < 0.025
    ) {
      break;
    }

    disposeTrees(trees);
    activeTreeCount = nextTreeCount;
    foliageDensity = nextDensity;
    trees = buildActiveTrees(activeTreeCount, foliageDensity);
    iterations++;
  }

  const analysis = engine.analyzeCanopy(trees, 1024, 1024);

  return {
    seed,
    difficulty,
    sliderTargetCover,
    jitteredTargetCover: jitteredTarget,
    fovDeg: CANOPY_FOV_DEG,
    aspect: CANOPY_ASPECT,
    trees,
    analysis,
    calibrationIterations: iterations,
  };
}

export function disposeCanopyScene(scene: GeneratedCanopyScene | null): void {
  if (!scene) return;
  for (const tr of scene.trees) {
    tr.woodGeometry.dispose();
    tr.leafGeometry.dispose();
  }
}
