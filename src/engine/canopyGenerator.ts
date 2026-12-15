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
  points: THREE.Vector3[];
  rStart: number;
  rEnd: number;
  order: number; // 0 = trunk, 1 = primary bough, 2 = secondary, 3 = tertiary, 4 = terminal twig/rachis
  windPhase: number;
  /** Subtle bark darkening factor (lower shaded limbs darker than sunlit upper twigs) */
  shadeFactor: number;
}

interface FoliageShootSpec {
  /** Terminal twig curve control points (order 4 shoot physically carrying the leaves) */
  points: THREE.Vector3[];
  rStart: number;
  rEnd: number;
  leafScale: number;
  foliageType: CanopyFoliageType;
  windFlex: number;
  windPhase: number;
  seed: number;
  /** Crown exposure (0 = shaded inner crown, 1 = bright outer crown edge) for realistic AO & backlit warmth */
  exposure: number;
  /** Priority rank (0..1) so calibration trims outer/finer shoots smoothly and deterministically */
  priority: number;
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
}

/**
 * Builds a smooth, organic tapered woody branch tube with matching vertex attributes
 * (position, normal, uv, color, aWindParam) and subtle longitudinal bark shading.
 */
function buildBranchTube(
  spec: BranchSegmentSpec,
  barkColor: THREE.Color,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(spec.points);
  const tubularSegs =
    spec.order === 0 ? 10 : spec.order === 1 ? 9 : spec.order === 2 ? 7 : spec.order === 3 ? 5 : 4;
  const radialSegs =
    spec.order === 0 ? 10 : spec.order === 1 ? 8 : spec.order === 2 ? 6 : spec.order === 3 ? 5 : 4;

  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const vertCount = (tubularSegs + 1) * (radialSegs + 1);
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);
  const windParams = new Float32Array(vertCount * 2);

  const P = new THREE.Vector3();
  const N = new THREE.Vector3();
  const B = new THREE.Vector3();

  const baseFlex =
    spec.order === 0
      ? 0.03
      : spec.order === 1
        ? 0.14
        : spec.order === 2
          ? 0.32
          : spec.order === 3
            ? 0.56
            : 0.78;

  const approxLen = curve.getLength();
  const vRepeat = Math.max(1.0, approxLen * (spec.order <= 1 ? 1.4 : 2.2));

  let vIdx = 0;
  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    curve.getPointAt(t, P);
    N.copy(frames.normals[i]);
    B.copy(frames.binormals[i]);

    // Natural root flare near trunk base + smooth power taper along limbs
    const flare = spec.order === 0 && t < 0.2 ? 1 + 0.28 * Math.pow(1 - t / 0.2, 2) : 1;
    const rad = (spec.rStart + (spec.rEnd - spec.rStart) * Math.pow(t, 0.88)) * flare;
    const flex = baseFlex * (0.3 + 0.7 * t);
    const barkShade = spec.shadeFactor * (0.76 + 0.28 * t);

    for (let j = 0; j <= radialSegs; j++) {
      const v = (j / radialSegs) * Math.PI * 2;
      const sinV = Math.sin(v);
      const cosV = -Math.cos(v);
      // Subtle organic bark fluting on trunks & main boughs
      const flute =
        spec.order <= 1 ? 1 + 0.045 * Math.sin(v * 3 + t * 5.0 + spec.windPhase) : 1;
      const rEff = rad * flute;

      positions[vIdx * 3] = P.x + rEff * (cosV * N.x + sinV * B.x);
      positions[vIdx * 3 + 1] = P.y + rEff * (cosV * N.y + sinV * B.y);
      positions[vIdx * 3 + 2] = P.z + rEff * (cosV * N.z + sinV * B.z);

      uvs[vIdx * 2] = j / radialSegs;
      uvs[vIdx * 2 + 1] = t * vRepeat;

      colors[vIdx * 3] = Math.min(1, barkColor.r * barkShade);
      colors[vIdx * 3 + 1] = Math.min(1, barkColor.g * barkShade);
      colors[vIdx * 3 + 2] = Math.min(1, barkColor.b * barkShade);

      windParams[vIdx * 2] = flex;
      windParams[vIdx * 2 + 1] = spec.windPhase;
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

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aWindParam', new THREE.BufferAttribute(windParams, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a sleek 3-sided tapered petiole connecting a twig node directly to a leaf base
 * (eliminating floating leaves and creating authentic crisp petiole silhouettes against the sky).
 */
function buildPetiolePrism(
  start: THREE.Vector3,
  end: THREE.Vector3,
  rStart: number,
  rEnd: number,
  twigColor: THREE.Color,
  windFlex: number,
  windPhase: number,
): THREE.BufferGeometry {
  const dir = end.clone().sub(start);
  const len = dir.length();
  if (len < 1e-4) {
    dir.set(0, 0, 1);
  } else {
    dir.divideScalar(len);
  }

  const refAxis = Math.abs(dir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : _upVec;
  const sideA = new THREE.Vector3().crossVectors(dir, refAxis).normalize();
  const sideB = new THREE.Vector3().crossVectors(dir, sideA).normalize();

  const positions = new Float32Array(6 * 3);
  const uvs = new Float32Array(6 * 2);
  const colors = new Float32Array(6 * 3);
  const windParams = new Float32Array(6 * 2);

  for (let ring = 0; ring < 2; ring++) {
    const p = ring === 0 ? start : end;
    const r = ring === 0 ? rStart : rEnd;
    const w = ring === 0 ? windFlex * 0.55 : windFlex * 0.68;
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

      windParams[idx * 2] = w;
      windParams[idx * 2 + 1] = windPhase;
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
  geo.setAttribute('aWindParam', new THREE.BufferAttribute(windParams, 2));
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
  windFlex: number,
  windPhase: number,
  seed: number,
): THREE.BufferGeometry {
  const lSegs = 6;
  const wCols = 3; // left margin, midrib, right margin
  const vertCount = (lSegs + 1) * wCols;

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);
  const windParams = new Float32Array(vertCount * 2);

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
    const bladeWind = windFlex * (0.45 + 0.55 * Math.pow(t, 1.35));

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

      windParams[vIdx * 2] = bladeWind;
      windParams[vIdx * 2 + 1] = windPhase;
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
  geo.setAttribute('aWindParam', new THREE.BufferAttribute(windParams, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * High-resolution sinuate-lobed Oak / Fagaceae leaf (Quercus):
 * 10 longitudinal rows x 3 cols (30 vertices) creating authentic rounded lobes & deep curved bays
 * that read unmistakably against the bright sky.
 */
function buildDetailedOakLeaf(
  length: number,
  maxHalfWidth: number,
  arch: number,
  baseColor: THREE.Color,
  tipColor: THREE.Color,
  windFlex: number,
  windPhase: number,
  seed: number,
): THREE.BufferGeometry {
  const lSegs = 9;
  const wCols = 3;
  const vertCount = (lSegs + 1) * wCols;

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);
  const windParams = new Float32Array(vertCount * 2);

  // Authentic obovate oak silhouette: cuneate base -> 3 deep rounded lobe pairs -> rounded apex
  const oakProfile = [0.02, 0.24, 0.62, 0.32, 0.94, 0.44, 1.0, 0.48, 0.66, 0.04];
  const uVals = [-1, 0, 1];
  let vIdx = 0;

  for (let iy = 0; iy <= lSegs; iy++) {
    const t = iy / lSegs;
    const lobeJitter = 1 + 0.07 * Math.sin(iy * 2.3 + seed);
    const halfW = maxHalfWidth * oakProfile[iy] * lobeJitter;
    const archY = Math.sin(t * Math.PI * 0.72) * length * 0.1 - t * t * arch * length * 0.32;
    const zPos = t * length;

    _tmpMid.copy(baseColor).lerp(tipColor, Math.pow(t, 0.85));
    const bladeWind = windFlex * (0.45 + 0.55 * Math.pow(t, 1.35));

    for (let ix = 0; ix < wCols; ix++) {
      const u = uVals[ix];
      const absU = Math.abs(u);
      const waveY = absU * maxHalfWidth * 0.22 + absU * Math.sin(iy * 1.6 + seed) * maxHalfWidth * 0.09;

      positions[vIdx * 3] = u * halfW;
      positions[vIdx * 3 + 1] = archY + waveY;
      positions[vIdx * 3 + 2] = zPos;

      uvs[vIdx * 2] = (u + 1) * 0.5;
      uvs[vIdx * 2 + 1] = t;

      const veinShade = absU < 0.1 ? 0.88 : 1.06;
      colors[vIdx * 3] = Math.min(1, _tmpMid.r * veinShade);
      colors[vIdx * 3 + 1] = Math.min(1, _tmpMid.g * veinShade);
      colors[vIdx * 3 + 2] = Math.min(1, _tmpMid.b * veinShade);

      windParams[vIdx * 2] = bladeWind;
      windParams[vIdx * 2 + 1] = windPhase;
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
  geo.setAttribute('aWindParam', new THREE.BufferAttribute(windParams, 2));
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
  windFlex: number,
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
  const windParams = new Float32Array(vertCount * 2);

  // Center petiole attachment vertex
  positions[0] = 0;
  positions[1] = 0;
  positions[2] = 0;
  uvs[0] = 0.5;
  uvs[1] = 0.14;
  colors[0] = baseColor.r * 0.92;
  colors[1] = baseColor.g * 0.92;
  colors[2] = baseColor.b * 0.92;
  windParams[0] = windFlex * 0.45;
  windParams[1] = windPhase;

  let vIdx = 1;
  for (let rStep = 1; rStep <= radialSteps; rStep++) {
    const rFrac = rStep / radialSteps; // 0.5, 1.0
    _tmpMid.copy(baseColor).lerp(tipColor, Math.pow(rFrac, 0.85));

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

      windParams[vIdx * 2] = windFlex * (0.45 + 0.55 * rFrac);
      windParams[vIdx * 2 + 1] = windPhase;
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
  geo.setAttribute('aWindParam', new THREE.BufferAttribute(windParams, 2));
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
  windFlex: number,
  windPhase: number,
): THREE.BufferGeometry {
  const lSegs = 4;
  const wCols = 3;
  const vertCount = (lSegs + 1) * wCols;

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);
  const windParams = new Float32Array(vertCount * 2);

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
    const bladeWind = windFlex * (0.55 + 0.45 * t);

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

      windParams[vIdx * 2] = bladeWind;
      windParams[vIdx * 2 + 1] = windPhase;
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
  geo.setAttribute('aWindParam', new THREE.BufferAttribute(windParams, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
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
        points: shoot.points,
        rStart: shoot.rStart,
        rEnd: shoot.rEnd,
        order: 4,
        windPhase: shoot.windPhase,
        shadeFactor: 0.78 + shoot.exposure * 0.25,
      },
      twigColor,
    ),
  );

  const twigCurve = new THREE.CatmullRomCurve3(shoot.points);
  // Subtle crown-exposure luminance (inner crown leaves richer & deeper, sunlit outer crown brighter)
  const expLight = (shoot.exposure - 0.5) * 0.1;

  // --- PINNATE COMPOUND SHOOT (Ash / Acacia / Golden Rain Tree) ---
  if (shoot.foliageType === 'pinnate') {
    const frondNodes = [0.34, 0.66, 0.96];
    for (let n = 0; n < frondNodes.length; n++) {
      const nodeT = frondNodes[n];
      const nodePos = twigCurve.getPointAt(nodeT);
      const tangent = twigCurve.getTangentAt(nodeT).normalize();
      const baseYaw = Math.atan2(tangent.x, tangent.z);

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
              points: [nodePos, rMid, rTip],
              rStart: 0.0042,
              rEnd: 0.0018,
              order: 4,
              windPhase: shoot.windPhase + n * 0.4 + side * 0.2,
              shadeFactor: 0.92,
            },
            twigColor,
          ),
        );

        const rachisCurve = new THREE.CatmullRomCurve3([nodePos, rMid, rTip]);
        const pairs = rng.int(5, 7);
        const lfLenBase = shoot.leafScale * 0.68;

        for (let p = 0; p < pairs; p++) {
          const lt = 0.2 + (p / pairs) * 0.72;
          const pt = rachisCurve.getPointAt(lt);
          const rtang = rachisCurve.getTangentAt(lt).normalize();
          const rYaw = Math.atan2(rtang.x, rtang.z);
          const env = Math.sin(lt * Math.PI * 0.92 + 0.12);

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
              shoot.windFlex,
              shoot.windPhase + p * 0.28 + lSide * 0.15,
            );
            const yaw = rYaw + lSide * (Math.PI * 0.42 + rng.range(-0.1, 0.1));
            _euler.set(rng.range(-0.18, 0.22), yaw, lSide * rng.range(-0.15, 0.18), 'YXZ');
            _quat.setFromEuler(_euler);
            _posVec.copy(pt);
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
          shoot.windFlex,
          shoot.windPhase + 1.1,
        );
        _euler.set(rng.range(-0.12, 0.24), frondYaw, rng.range(-0.12, 0.12), 'YXZ');
        _quat.setFromEuler(_euler);
        _posVec.copy(rTip);
        _mat4.compose(_posVec, _quat, _scaleVec);
        termLeaf.applyMatrix4(_mat4);
        outLeaves.push(termLeaf);
      }
    }
    return;
  }

  // --- PALMATE MAPLE / SWEETGUM SHOOT (Opposite paired phyllotaxis + long slender petioles) ---
  if (shoot.foliageType === 'palmate') {
    const nodeCount = rng.int(3, 4);
    for (let n = 0; n < nodeCount; n++) {
      const nt = 0.22 + (n / Math.max(1, nodeCount - 1)) * 0.76;
      const nodePos = twigCurve.getPointAt(nt);
      const tangent = twigCurve.getTangentAt(nt).normalize();
      const baseYaw = Math.atan2(tangent.x, tangent.z);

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
            shoot.windFlex,
            shoot.windPhase + n * 0.4 + k * 0.25,
          ),
        );

        _tmpColA
          .copy(baseLeafColor)
          .offsetHSL(rng.range(-0.018, 0.018), rng.range(-0.05, 0.05), expLight + rng.range(-0.04, 0.04));
        _tmpColB
          .copy(tipLeafColor)
          .offsetHSL(rng.range(-0.018, 0.018), rng.range(-0.04, 0.05), expLight + rng.range(-0.03, 0.05));

        const rLeaf = shoot.leafScale * rng.range(0.68, 0.92);
        const leaf = buildDetailedPalmateLeaf(
          rLeaf,
          rng.range(0.14, 0.36),
          _tmpColA,
          _tmpColB,
          shoot.windFlex,
          shoot.windPhase + n * 0.45 + k * 0.3,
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
    return;
  }

  // --- BROADLEAF (Camphor / Beech) & OAK (Quercus) SHOOT ---
  // Alternate staggered phyllotaxis along the curved twig + terminal rosette spray of 3 leaves
  const isOak = shoot.foliageType === 'oak';
  const lateralNodes = isOak ? rng.int(5, 7) : rng.int(6, 9);
  const startSide = rng.chance(0.5) ? 1 : -1;

  for (let i = 0; i < lateralNodes; i++) {
    const nt = 0.14 + (i / Math.max(1, lateralNodes)) * 0.8;
    const nodePos = twigCurve.getPointAt(nt);
    const tangent = twigCurve.getTangentAt(nt).normalize();
    const baseYaw = Math.atan2(tangent.x, tangent.z);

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
        shoot.windFlex,
        shoot.windPhase + i * 0.35,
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

    const leaf = isOak
      ? buildDetailedOakLeaf(
          leafLen * 1.15,
          leafLen * 0.42,
          rng.range(0.14, 0.34),
          _tmpColA,
          _tmpColB,
          shoot.windFlex,
          shoot.windPhase + i * 0.38,
          shoot.seed + i * 13,
        )
      : buildDetailedBroadleaf(
          leafLen * 1.06,
          leafLen * rng.range(0.32, 0.41),
          rng.range(0.14, 0.38),
          rng.range(-0.18, 0.18),
          0.07,
          _tmpColA,
          _tmpColB,
          shoot.windFlex,
          shoot.windPhase + i * 0.38,
          shoot.seed + i * 13,
        );

    _euler.set(rng.range(-0.24, 0.3), yaw, side * rng.range(-0.22, 0.22), 'YXZ');
    _quat.setFromEuler(_euler);
    _posVec.copy(bladeBase);
    _mat4.compose(_posVec, _quat, _scaleVec);
    leaf.applyMatrix4(_mat4);
    outLeaves.push(leaf);
  }

  // Terminal apical fan (2-3 clustered crown-tip leaves like real oak/beech shoots)
  const tipPos = twigCurve.getPointAt(0.99);
  const tipTan = twigCurve.getTangentAt(0.99).normalize();
  const tipYaw = Math.atan2(tipTan.x, tipTan.z);
  const apexAngles = isOak ? [-0.62, 0.0, 0.62] : [-0.48, 0.0, 0.48];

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
        shoot.windFlex,
        shoot.windPhase + 2.1 + k * 0.2,
      ),
    );

    _tmpColA.copy(baseLeafColor).offsetHSL(0, 0, expLight + 0.02);
    _tmpColB.copy(tipLeafColor).offsetHSL(0.01, 0.02, expLight + 0.05);

    const leafLen = shoot.leafScale * (k === 1 ? 0.98 : 0.84) * rng.range(0.9, 1.1);
    const leaf = isOak
      ? buildDetailedOakLeaf(
          leafLen * 1.12,
          leafLen * 0.4,
          0.22,
          _tmpColA,
          _tmpColB,
          shoot.windFlex,
          shoot.windPhase + 2.2 + k * 0.25,
          shoot.seed + 100 + k,
        )
      : buildDetailedBroadleaf(
          leafLen,
          leafLen * 0.36,
          0.24,
          rng.range(-0.12, 0.12),
          0.07,
          _tmpColA,
          _tmpColB,
          shoot.windFlex,
          shoot.windPhase + 2.2 + k * 0.25,
          shoot.seed + 100 + k,
        );

    _euler.set(rng.range(-0.18, 0.26), yaw, rng.range(-0.18, 0.18), 'YXZ');
    _quat.setFromEuler(_euler);
    _posVec.copy(bladeBase);
    _mat4.compose(_posVec, _quat, _scaleVec);
    leaf.applyMatrix4(_mat4);
    outLeaves.push(leaf);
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
  rng: SeededRNG,
): TreeSkeletonBlueprint {
  const crownHeightM =
    stratum === 0
      ? rng.range(4.8, 6.8)
      : stratum === 1
        ? rng.range(7.8, 11.2)
        : rng.range(11.6, 15.0);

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

  // 1. Order 0: Gnarled Main Trunk rising to the crown fork
  const forkHeight = crownHeightM * rng.range(0.42, 0.56);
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
  branches.push({
    points: trunkPoints,
    rStart: trunkBaseR,
    rEnd: trunkBaseR * 0.6,
    order: 0,
    windPhase,
    shadeFactor: 0.78,
  });

  // 2. Order 1: Primary Boughs arching outward & inward across the sky frustum
  const primaryCount = difficulty === 1 ? rng.int(4, 5) : rng.int(4, 6);
  const boughReachBase = crownHeightM * rng.range(0.46, 0.68);
  // Subtle height-aware leaf scale so upper emergent crowns still read with crisp fine lacework
  const leafScaleBase =
    (foliageType === 'pinnate'
      ? rng.range(0.19, 0.25)
      : foliageType === 'palmate'
        ? rng.range(0.21, 0.28)
        : foliageType === 'oak'
          ? rng.range(0.18, 0.24)
          : rng.range(0.17, 0.23)) *
    (0.68 + (crownHeightM / 10.5) * 0.42);

  for (let b = 0; b < primaryCount; b++) {
    const fanFrac = primaryCount > 1 ? b / (primaryCount - 1) - 0.5 : 0;
    const bAz = inwardAngle + fanFrac * 2.18 + rng.range(-0.22, 0.22);
    const bReach = boughReachBase * rng.range(0.78, 1.22);
    const bRise = (crownHeightM - forkHeight) * rng.range(0.62, 1.14);

    const pStart = trunkTop.clone().add(
      new THREE.Vector3(rng.range(-0.07, 0.07), rng.range(-0.45, 0.1), rng.range(-0.07, 0.07)),
    );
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

    const boughR = trunkBaseR * rng.range(0.32, 0.44);
    branches.push({
      points: bPts,
      rStart: boughR,
      rEnd: boughR * 0.32,
      order: 1,
      windPhase: windPhase + b * 0.62,
      shadeFactor: 0.84,
    });

    const bCurve = new THREE.CatmullRomCurve3(bPts);

    // 3. Order 2: Secondary Limbs forking at natural 32°-58° angles
    const secCount = difficulty === 1 ? rng.int(3, 4) : rng.int(4, 5);
    for (let s = 0; s < secCount; s++) {
      const attachT = 0.26 + (s / Math.max(1, secCount - 1)) * 0.72;
      const sOrigin = bCurve.getPointAt(Math.min(0.98, attachT));
      const bTan = bCurve.getTangentAt(Math.min(0.98, attachT));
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

      const secR = Math.max(0.018, boughR * (0.48 - attachT * 0.16));
      branches.push({
        points: sPts,
        rStart: secR,
        rEnd: Math.max(0.008, secR * 0.34),
        order: 2,
        windPhase: windPhase + b * 0.62 + s * 0.38,
        shadeFactor: 0.9,
      });

      const sCurve = new THREE.CatmullRomCurve3(sPts);

      // 4. Order 3: Tertiary Fine Branches fanning into horizontal sky-catching sprays
      const tertCount = difficulty >= 3 ? rng.int(3, 4) : rng.int(2, 4);
      for (let tw = 0; tw < tertCount; tw++) {
        const twT = 0.28 + (tw / Math.max(1, tertCount - 1)) * 0.7;
        const twOrigin = sCurve.getPointAt(Math.min(0.99, twT));
        const sTan = sCurve.getTangentAt(Math.min(0.99, twT));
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

        branches.push({
          points: twPts,
          rStart: Math.max(0.009, secR * 0.42),
          rEnd: 0.0055,
          order: 3,
          windPhase: windPhase + b + s * 0.45 + tw * 0.3,
          shadeFactor: 0.96,
        });

        const twCurve = new THREE.CatmullRomCurve3(twPts);

        // 5. Order 4: Forking Terminal Leafy Shoots physically anchoring every leaf
        const shootCount = rng.int(2, 3);
        for (let sh = 0; sh < shootCount; sh++) {
          const shT = 0.36 + (sh / Math.max(1, shootCount - 1)) * 0.62;
          const shOrigin = twCurve.getPointAt(Math.min(0.99, shT));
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

          shoots.push({
            points: shPts,
            rStart: 0.0055,
            rEnd: 0.0026,
            leafScale: leafScaleBase * rng.range(0.84, 1.18),
            foliageType,
            windFlex: rng.range(0.7, 1.15),
            windPhase: windPhase + b * 0.7 + s * 0.4 + tw * 0.3 + sh * 0.25,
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
 */
function compileTreeGeometry(
  sk: TreeSkeletonBlueprint,
  foliageFraction: number,
  woodScaleFactor = 1.0,
): CanopyTreeEntry {
  const woodParts: THREE.BufferGeometry[] = [];
  const maxBranches = Math.max(
    5,
    Math.round(sk.branches.length * Math.min(1, Math.max(0.35, woodScaleFactor))),
  );
  for (let i = 0; i < maxBranches; i++) {
    woodParts.push(buildBranchTube(sk.branches[i], sk.barkColor));
  }

  const leafParts: THREE.BufferGeometry[] = [];
  const activeShoots = Math.round(sk.shoots.length * Math.min(1, Math.max(0.0, foliageFraction)));
  for (let i = 0; i < activeShoots; i++) {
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
    leafGeometry.setAttribute('aWindParam', new THREE.BufferAttribute(new Float32Array(0), 2));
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
    difficulty === 1 ? 5 : difficulty === 2 ? 7 : difficulty === 3 ? 9 : 11;

  const strataByDifficulty: Record<DifficultyLevel, Array<0 | 1 | 2>> = {
    1: [1, 1, 1, 1, 1],
    2: [1, 1, 0, 1, 1, 0, 1],
    3: [1, 0, 1, 2, 1, 0, 1, 2, 1],
    4: [0, 1, 2, 0, 1, 2, 1, 0, 2, 1, 0],
  };

  const foliageByDifficulty: Record<DifficultyLevel, CanopyFoliageType[]> = {
    1: ['broadleaf', 'oak'],
    2: ['broadleaf', 'oak', 'palmate'],
    3: ['broadleaf', 'oak', 'palmate', 'pinnate'],
    4: ['broadleaf', 'oak', 'palmate', 'pinnate'],
  };

  const skeletons: TreeSkeletonBlueprint[] = [];
  const startAz = rng.range(0, Math.PI * 2);

  for (let i = 0; i < maxTreePool; i++) {
    const stratum = strataByDifficulty[difficulty][i % strataByDifficulty[difficulty].length];
    const fTypes = foliageByDifficulty[difficulty];
    const foliageType = fTypes[rng.int(0, fTypes.length - 1)];
    const colorArr = STRATUM_COLORS[stratum];
    const treeColorHex = colorArr[i % colorArr.length];

    // Golden-angle spacing + organic asymmetry so neighboring crowns form natural sky channels
    const az = startAz + i * 2.39996 + rng.range(-0.32, 0.32);
    const baseDist =
      stratum === 0
        ? rng.range(2.3, 4.1)
        : stratum === 1
          ? rng.range(2.9, 5.6)
          : rng.range(3.9, 6.9);

    skeletons.push(
      generateTreeSkeleton(
        i,
        stratum,
        foliageType,
        treeColorHex,
        difficulty,
        az,
        baseDist,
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
    const probeCover = engine.measureQuickCanopyCover(trees, 256, 192);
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

  const analysis = engine.analyzeCanopy(trees, 1024, 768);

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
