import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type {
  LeafMarginType,
  LeafShapeType,
  PlantPrototypeBlueprint,
  PlantPrototypeId,
} from '../types/plant';
import { PLANT_MORPHOLOGY_LIBRARY } from './morphologyLibrary';
import { SeededRNG, type SpatialPlantPlacement } from './prng';

const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _vec3 = new THREE.Vector3();
const _colorA = new THREE.Color();
const _colorB = new THREE.Color();
const _colorTmp = new THREE.Color();

interface AxialLeafParams {
  shape: LeafShapeType;
  margin: LeafMarginType;
  length: number;
  maxHalfWidth: number;
  arch: number;
  cup: number;
  twist: number;
  lateralBend: number;
  baseColor: THREE.Color;
  tipColor: THREE.Color;
  windWeight: number;
  windPhase: number;
  seed: number;
  lengthSegs?: number;
}

/**
 * Evaluates normalized half-width [0..1] along leaf axis t in [0..1] (0=base, 1=tip)
 * with botanical leaf shape profiles and margin modulation.
 */
function evalLeafProfile(
  t: number,
  shape: LeafShapeType,
  margin: LeafMarginType,
  asymmetrySeed: number,
): number {
  const clamped = Math.max(0, Math.min(1, t));
  let w = 0;

  switch (shape) {
    case 'linear': {
      // Narrow grass blade: stays relatively uniform then tapers smoothly to a fine acuminate tip
      const baseTaper = Math.min(1, clamped * 9 + 0.35);
      const tipTaper = Math.pow(Math.max(0, 1 - Math.pow(clamped, 2.35)), 0.58);
      w = baseTaper * tipTaper;
      break;
    }
    case 'lanceolate': {
      // Widest near lower third (t ~ 0.3), slender pointed apex
      w = Math.pow(clamped, 0.58) * Math.pow(1 - clamped, 1.25) * 3.1;
      break;
    }
    case 'ovate': {
      // Egg-shaped: broader rounded base, tapering to pointed tip
      w = Math.pow(clamped, 0.45) * Math.pow(1 - clamped, 0.92) * 2.42;
      break;
    }
    case 'elliptic': {
      // Balanced oval tapering toward both ends
      w = Math.sin(Math.PI * Math.pow(clamped, 0.92));
      break;
    }
    case 'cordate': {
      // Heart-shaped: broad basal lobes flaring out quickly near petiole, acuminate apex
      const heartFlare = Math.sin(Math.PI * Math.pow(clamped, 0.62));
      const basalRound = Math.exp(-Math.pow((clamped - 0.14) / 0.14, 2)) * 0.28;
      w = Math.min(1.08, heartFlare + basalRound) * (clamped < 0.02 ? clamped / 0.02 : 1);
      break;
    }
    case 'pinnateLobed': {
      // Oblanceolate / dandelion-like lobed silhouette (wider toward upper-middle)
      const baseEnv = Math.pow(clamped, 0.72) * Math.pow(1 - clamped, 0.58) * 2.28;
      const lobeFreq = 4.5 + (asymmetrySeed % 2);
      const lobeWave = 0.68 + 0.34 * Math.sin(clamped * Math.PI * lobeFreq * 2 - 0.6);
      w = baseEnv * (clamped > 0.12 && clamped < 0.92 ? lobeWave : 1.0);
      break;
    }
    default: {
      w = Math.sin(Math.PI * clamped);
    }
  }

  // Apply botanical margin modulation
  if (clamped > 0.06 && clamped < 0.95) {
    if (margin === 'serrate') {
      // Forward-pointing sawtooth serrations
      const teeth = 9;
      const phase = (clamped * teeth) % 1;
      const tooth = phase < 0.72 ? phase / 0.72 : (1 - phase) / 0.28;
      w *= 0.87 + 0.18 * tooth;
    } else if (margin === 'undulate') {
      const wave = Math.sin(clamped * Math.PI * 10 + asymmetrySeed);
      w *= 0.92 + 0.1 * wave;
    } else if (margin === 'deepLobed') {
      const lobes = Math.abs(Math.sin(clamped * Math.PI * 5.5 + asymmetrySeed * 0.5));
      w *= 0.45 + 0.6 * Math.pow(lobes, 0.65);
    } else if (margin === 'irregular') {
      const rough =
        0.92 +
        0.08 * Math.sin(clamped * 27 + asymmetrySeed) +
        0.05 * Math.cos(clamped * 15 - asymmetrySeed * 1.7);
      w *= rough;
    }
  }

  return Math.max(0.002, w);
}

/**
 * Builds a single 3D curved axial leaf mesh with midrib cupping, natural arch,
 * twist, vertex color gradient, and GPU wind attributes (aWindParam).
 * Local origin (0,0,0) is the leaf base; blade grows along +Z, upward normal is +Y.
 */
function buildAxialLeafGeometry(params: AxialLeafParams): THREE.BufferGeometry {
  const lSegs = params.lengthSegs ?? (params.shape === 'linear' ? 10 : 9);
  const wCols = 5; // [-1, -0.5, 0, 0.5, 1] across blade width for crisp midrib fold & curved margin
  const vertCount = (lSegs + 1) * wCols;

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);
  const windParams = new Float32Array(vertCount * 2);
  const leafEdges = new Float32Array(vertCount);

  const uOffsets = [-1.0, -0.5, 0.0, 0.5, 1.0];
  const cordateDip = params.shape === 'cordate' ? params.length * 0.11 : 0;

  let vIdx = 0;
  for (let iy = 0; iy <= lSegs; iy++) {
    const t = iy / lSegs;
    const halfW =
      evalLeafProfile(t, params.shape, params.margin, params.seed) * params.maxHalfWidth;

    // Longitudinal gravity arch & gentle lateral drift
    const archY = Math.sin(t * Math.PI * 0.72) * params.length * 0.18 - t * t * params.arch * params.length * 0.48;
    const zBase = t * params.length;
    const xCenter = t * t * params.lateralBend * params.length * 0.25;
    const twistAngle = t * params.twist;
    const cosTw = Math.cos(twistAngle);
    const sinTw = Math.sin(twistAngle);

    // Base-to-tip chlorophyll gradient
    _colorTmp.copy(params.baseColor).lerp(params.tipColor, Math.pow(t, 0.85));

    // Wind flexibility ramps smoothly from 0 at base to full flexibility at apex
    const bladeWind = params.windWeight * Math.pow(t, 1.45);

    for (let ix = 0; ix < wCols; ix++) {
      const uNorm = uOffsets[ix]; // -1..1
      const absU = Math.abs(uNorm);

      // Transverse midrib V-cupping + subtle undulate margin ripple
      let localX = uNorm * halfW;
      let localY = absU * absU * params.cup * params.maxHalfWidth * 0.65;
      if (params.margin === 'undulate' && absU > 0.6) {
        localY += Math.sin(t * Math.PI * 9 + params.seed + uNorm) * params.maxHalfWidth * 0.14;
      }

      // Cordate basal auricles pull backward slightly around the petiole sinus
      let localZ = zBase;
      if (cordateDip > 0 && t < 0.28) {
        const lobePull = Math.sin((t / 0.28) * Math.PI) * absU * cordateDip;
        localZ -= lobePull;
      }

      // Apply axial twist around the leaf centerline
      const rx = localX * cosTw - localY * sinTw;
      const ry = localX * sinTw + localY * cosTw;

      positions[vIdx * 3] = xCenter + rx;
      positions[vIdx * 3 + 1] = archY + ry;
      positions[vIdx * 3 + 2] = localZ;

      uvs[vIdx * 2] = (uNorm + 1) * 0.5;
      uvs[vIdx * 2 + 1] = t;

      // Subtle base-depth shading & crisp midrib brightening so overlapping blades separate cleanly
      const baseDepthShade = 0.86 + 0.14 * Math.pow(t, 0.55);
      const midribBoost = (absU < 0.1 ? 1.07 : 1.0 - absU * 0.05) * baseDepthShade;
      colors[vIdx * 3] = Math.min(1, _colorTmp.r * midribBoost);
      colors[vIdx * 3 + 1] = Math.min(1, _colorTmp.g * midribBoost);
      colors[vIdx * 3 + 2] = Math.min(1, _colorTmp.b * midribBoost);

      windParams[vIdx * 2] = bladeWind;
      windParams[vIdx * 2 + 1] = params.windPhase;
      leafEdges[vIdx] = absU === 1.0 || iy === lSegs ? 1.0 : 0.0;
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
  geo.setAttribute('aLeafEdge', new THREE.BufferAttribute(leafEdges, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a botanically accurate palmate-lobed leaf mesh (5 to 7 deep radiating lobes with
 * serrated margins and true open sinuses between lobes so ground/gaps show clearly).
 */
function buildPalmateLobedLeafGeometry(
  radius: number,
  lobeCount: number,
  arch: number,
  baseColor: THREE.Color,
  tipColor: THREE.Color,
  windWeight: number,
  windPhase: number,
  rng: SeededRNG,
): THREE.BufferGeometry {
  const radialSteps = 5;
  const angularSteps = lobeCount * 10; // High resolution for crisp deep sinuses & serrations
  const fanSpan = Math.PI * 1.62; // ~290 degrees leaving a real basal petiole notch
  const startAngle = -fanSpan * 0.5;

  // Per-lobe individual length variation (central lobe longest, outer basal lobes shorter)
  const lobeScales: number[] = [];
  for (let l = 0; l < lobeCount; l++) {
    const centerDist = Math.abs(l - (lobeCount - 1) / 2) / Math.max(1, (lobeCount - 1) / 2);
    const naturalScale = (1.0 - centerDist * 0.34) * rng.range(0.9, 1.1);
    lobeScales.push(naturalScale);
  }

  const totalVerts = 1 + radialSteps * (angularSteps + 1);
  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);
  const windParams = new Float32Array(totalVerts * 2);
  const leafEdges = new Float32Array(totalVerts);

  // Center vertex (petiole attachment)
  positions[0] = 0;
  positions[1] = 0;
  positions[2] = 0;
  uvs[0] = 0.5;
  uvs[1] = 0.12;
  colors[0] = baseColor.r * 1.06;
  colors[1] = baseColor.g * 1.06;
  colors[2] = baseColor.b * 1.06;
  windParams[0] = windWeight * 0.15;
  windParams[1] = windPhase;
  leafEdges[0] = 0.0;

  let vIdx = 1;
  for (let rIdx = 1; rIdx <= radialSteps; rIdx++) {
    const rf = rIdx / radialSteps;
    _colorTmp.copy(baseColor).lerp(tipColor, Math.pow(rf, 0.9));

    for (let aIdx = 0; aIdx <= angularSteps; aIdx++) {
      const af = aIdx / angularSteps;
      const theta = startAngle + af * fanSpan;

      const lobePos = af * lobeCount;
      const lobeIndex = Math.min(lobeCount - 1, Math.floor(lobePos));
      const localU = lobePos - lobeIndex; // 0..1 across one lobe

      // Deep sinus envelope: drops down to 0.24 between lobes, peaks to 1.0 at lobe apex
      const lobeSin = Math.sin(localU * Math.PI);
      const lobeShape = 0.22 + 0.78 * Math.pow(lobeSin, 0.62);

      // Secondary serration teeth along each lobe edge
      const tooth =
        localU > 0.12 && localU < 0.88
          ? 0.93 + 0.09 * Math.sin(localU * Math.PI * 5)
          : 1.0;

      const rMax = radius * lobeScales[lobeIndex] * lobeShape * tooth;
      const r = rf * rMax;

      const x = Math.sin(theta) * r;
      const z = Math.cos(theta) * r;
      // Gentle convex arch along each lobe plus vein ridge
      const lobeRidge = Math.pow(lobeSin, 1.4) * radius * 0.06 * rf;
      const y = lobeRidge - rf * rf * arch * radius * 0.34;

      positions[vIdx * 3] = x;
      positions[vIdx * 3 + 1] = y;
      positions[vIdx * 3 + 2] = z;

      uvs[vIdx * 2] = 0.5 + (x / (radius * 2.2));
      uvs[vIdx * 2 + 1] = 0.2 + (z / (radius * 1.5)) * 0.75;

      colors[vIdx * 3] = _colorTmp.r;
      colors[vIdx * 3 + 1] = _colorTmp.g;
      colors[vIdx * 3 + 2] = _colorTmp.b;

      windParams[vIdx * 2] = windWeight * (0.2 + 0.8 * rf * rf);
      windParams[vIdx * 2 + 1] = windPhase;
      leafEdges[vIdx] = rIdx === radialSteps ? 1.0 : 0.0;
      vIdx++;
    }
  }

  const indices: number[] = [];
  const ringStride = angularSteps + 1;
  // Inner fan connected to center (vertex 0)
  for (let aIdx = 0; aIdx < angularSteps; aIdx++) {
    indices.push(0, 1 + aIdx, 1 + aIdx + 1);
  }
  // Concentric rings
  for (let rIdx = 1; rIdx < radialSteps; rIdx++) {
    const rowA = 1 + (rIdx - 1) * ringStride;
    const rowB = 1 + rIdx * ringStride;
    for (let aIdx = 0; aIdx < angularSteps; aIdx++) {
      const a = rowA + aIdx;
      const b = a + 1;
      const c = rowB + aIdx;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aWindParam', new THREE.BufferAttribute(windParams, 2));
  geo.setAttribute('aLeafEdge', new THREE.BufferAttribute(leafEdges, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a tapered organic stem / petiole / creeping runner tube along a 3D curve,
 * equipped with matching attributes (position, normal, uv, color, aWindParam) for safe merging.
 */
function buildTaperedStemGeometry(
  curve: THREE.CatmullRomCurve3,
  radiusStart: number,
  radiusEnd: number,
  tubularSegs: number,
  radialSegs: number,
  stemColor: THREE.Color,
  windWeight: number,
  windPhase: number,
  isProstrate = false,
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const vertCount = (tubularSegs + 1) * (radialSegs + 1);
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);
  const windParams = new Float32Array(vertCount * 2);

  const P = new THREE.Vector3();
  const N = new THREE.Vector3();
  const B = new THREE.Vector3();

  let vIdx = 0;
  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    curve.getPointAt(t, P);
    N.copy(frames.normals[i]);
    B.copy(frames.binormals[i]);

    const rad = radiusStart + (radiusEnd - radiusStart) * t;
    const wFlex = isProstrate ? windWeight * 0.08 : windWeight * Math.pow(t, 1.35);

    for (let j = 0; j <= radialSegs; j++) {
      const v = (j / radialSegs) * Math.PI * 2;
      const sinV = Math.sin(v);
      const cosV = -Math.cos(v);

      positions[vIdx * 3] = P.x + rad * (cosV * N.x + sinV * B.x);
      positions[vIdx * 3 + 1] = P.y + rad * (cosV * N.y + sinV * B.y);
      positions[vIdx * 3 + 2] = P.z + rad * (cosV * N.z + sinV * B.z);

      uvs[vIdx * 2] = j / radialSegs;
      uvs[vIdx * 2 + 1] = t;

      const shade = 0.85 + 0.25 * t;
      colors[vIdx * 3] = Math.min(1, stemColor.r * shade);
      colors[vIdx * 3 + 1] = Math.min(1, stemColor.g * shade);
      colors[vIdx * 3 + 2] = Math.min(1, stemColor.b * shade);

      windParams[vIdx * 2] = wFlex;
      windParams[vIdx * 2 + 1] = windPhase;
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

/** Applies a local-to-world transform to a BufferGeometry in-place */
function transformGeo(
  geo: THREE.BufferGeometry,
  posX: number,
  posY: number,
  posZ: number,
  pitchX: number,
  yawY: number,
  rollZ: number,
  scale = 1,
): THREE.BufferGeometry {
  _euler.set(pitchX, yawY, rollZ, 'YXZ');
  _quat.setFromEuler(_euler);
  _vec3.set(scale, scale, scale);
  _mat4.compose(new THREE.Vector3(posX, posY, posZ), _quat, _vec3);
  geo.applyMatrix4(_mat4);
  return geo;
}

/** Shifts a hex color slightly per individual plant for natural biological chlorophyll variation */
function createIndividualPalette(
  bp: PlantPrototypeBlueprint,
  rng: SeededRNG,
): { base: THREE.Color; tip: THREE.Color; stem: THREE.Color } {
  const hueShift = rng.range(-0.011, 0.011);
  const satShift = rng.range(-0.04, 0.04);
  const lightShift = rng.range(-0.035, 0.035);

  const base = new THREE.Color(bp.baseColorHex).offsetHSL(hueShift, satShift, lightShift);
  const tip = new THREE.Color(bp.tipColorHex).offsetHSL(
    hueShift * 0.9,
    satShift,
    lightShift + rng.range(-0.02, 0.03),
  );
  const stem = new THREE.Color(bp.stemColorHex).offsetHSL(hueShift * 0.7, satShift * 0.5, lightShift);
  return { base, tip, stem };
}

/**
 * Generates leaf & stem sub-geometries for a single unique plant individual.
 * Every individual has distinct leaf count, blade proportions, curvature, twist, and branching.
 */
function buildIndividualPlantParts(
  bp: PlantPrototypeBlueprint,
  placement: SpatialPlantPlacement,
  leafBucket: THREE.BufferGeometry[],
  stemBucket: THREE.BufferGeometry[],
): void {
  const rng = new SeededRNG(placement.seed);
  const mat = placement.maturity;
  const palette = createIndividualPalette(bp, rng);
  const plantPhase = rng.range(0, Math.PI * 2);
  const px = placement.x;
  const pz = placement.z;
  const baseYaw = placement.yaw;

  switch (bp.id) {
    case 'graminoid': {
      // Tufted grass: tight basal crown emitting arching linear blades with varied lengths & droop
      const bladeCount = Math.max(
        7,
        Math.round(rng.range(bp.leafCountRange[0], bp.leafCountRange[1]) * mat),
      );
      const goldenAngle = 2.39996;
      for (let i = 0; i < bladeCount; i++) {
        const ringFrac = i / bladeCount; // inner blades taller & more upright, outer blades arch wider
        const azimuth = baseYaw + i * goldenAngle + rng.range(-0.28, 0.28);
        const bladeLen =
          rng.range(bp.leafLengthRange[0], bp.leafLengthRange[1]) *
          mat *
          (0.76 + 0.34 * (1 - ringFrac * 0.4));
        const bladeHalfW = rng.range(bp.leafWidthRange[0], bp.leafWidthRange[1]) * 0.5;
        const arch = rng.range(bp.archCurvatureRange[0], bp.archCurvatureRange[1]) * (0.75 + ringFrac * 0.55);
        const tilt = rng.range(bp.tiltAngleRange[0], bp.tiltAngleRange[1]) + ringFrac * 0.42;

        // Slight color shift per blade (occasional sunlit yellowish-green blade)
        _colorA.copy(palette.base).offsetHSL(rng.range(-0.012, 0.015), 0, rng.range(-0.03, 0.04));
        _colorB.copy(palette.tip).offsetHSL(rng.range(-0.012, 0.02), 0, rng.range(-0.02, 0.05));

        const blade = buildAxialLeafGeometry({
          shape: 'linear',
          margin: 'entire',
          length: bladeLen,
          maxHalfWidth: bladeHalfW,
          arch,
          cup: 0.7,
          twist: rng.range(bp.twistRange[0], bp.twistRange[1]),
          lateralBend: rng.range(-0.32, 0.32),
          baseColor: _colorA,
          tipColor: _colorB,
          windWeight: bp.windFlexibility * rng.range(0.75, 1.2),
          windPhase: plantPhase + i * 0.41,
          seed: rng.next() * 100,
          lengthSegs: 10,
        });

        // Pitch upward from horizontal (+Z) toward vertical (+Y) using negative X rotation
        const pitchUp = -(Math.PI * 0.5 - tilt);
        const crownR = rng.range(0.002, 0.016) * mat;
        transformGeo(
          blade,
          px + Math.sin(azimuth) * crownR,
          0.002,
          pz + Math.cos(azimuth) * crownR,
          pitchUp,
          azimuth,
          rng.range(-0.14, 0.14),
        );
        leafBucket.push(blade);
      }
      break;
    }

    case 'smallBroadleaf': {
      // Branching small-leaf forb: slender main stem + 2-4 lateral branches with alternate/opposite serrated ovate leaves
      const stemH = rng.range(bp.heightRange[0], bp.heightRange[1]) * mat;
      const leanX = rng.range(-0.035, 0.035);
      const leanZ = rng.range(-0.035, 0.035);

      const mainCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(px, 0, pz),
        new THREE.Vector3(px + leanX * 0.45, stemH * 0.52, pz + leanZ * 0.45),
        new THREE.Vector3(px + leanX, stemH, pz + leanZ),
      ]);
      stemBucket.push(
        buildTaperedStemGeometry(
          mainCurve,
          0.0026 * mat,
          0.0011 * mat,
          5,
          4,
          palette.stem,
          bp.windFlexibility * 0.55,
          plantPhase,
        ),
      );

      const branchCount = rng.int(2, 4);
      const stems: Array<{ curve: THREE.CatmullRomCurve3; leafBudget: number }> = [
        { curve: mainCurve, leafBudget: rng.int(5, 8) },
      ];

      for (let b = 0; b < branchCount; b++) {
        const attachT = rng.range(0.24, 0.72);
        const origin = mainCurve.getPointAt(attachT);
        const bAz = baseYaw + (b / branchCount) * Math.PI * 2 + rng.range(-0.45, 0.45);
        const bLen = stemH * rng.range(0.45, 0.78);
        const spread = bLen * rng.range(0.55, 0.85);
        const mid = new THREE.Vector3(
          origin.x + Math.sin(bAz) * spread * 0.55,
          origin.y + bLen * 0.42,
          origin.z + Math.cos(bAz) * spread * 0.55,
        );
        const tip = new THREE.Vector3(
          origin.x + Math.sin(bAz) * spread,
          origin.y + bLen * 0.72,
          origin.z + Math.cos(bAz) * spread,
        );
        const bCurve = new THREE.CatmullRomCurve3([origin, mid, tip]);
        stemBucket.push(
          buildTaperedStemGeometry(
            bCurve,
            0.0016 * mat,
            0.0008 * mat,
            4,
            4,
            palette.stem,
            bp.windFlexibility * 0.7,
            plantPhase + b * 0.5,
          ),
        );
        stems.push({ curve: bCurve, leafBudget: rng.int(3, 5) });
      }

      let leafCounter = 0;
      for (const s of stems) {
        for (let i = 0; i < s.leafBudget; i++) {
          const t = 0.22 + (i / Math.max(1, s.leafBudget - 1)) * 0.76;
          const pt = s.curve.getPointAt(Math.min(0.99, t));
          const az = baseYaw + leafCounter * 2.39996 + rng.range(-0.3, 0.3);
          const scaleFactor = (1.08 - t * 0.38) * mat;
          const len = rng.range(bp.leafLengthRange[0], bp.leafLengthRange[1]) * scaleFactor;
          const halfW = rng.range(bp.leafWidthRange[0], bp.leafWidthRange[1]) * 0.5 * scaleFactor;

          const leaf = buildAxialLeafGeometry({
            shape: 'ovate',
            margin: 'serrate',
            length: len,
            maxHalfWidth: halfW,
            arch: rng.range(bp.archCurvatureRange[0], bp.archCurvatureRange[1]),
            cup: 0.38,
            twist: rng.range(bp.twistRange[0], bp.twistRange[1]),
            lateralBend: rng.range(-0.18, 0.18),
            baseColor: palette.base,
            tipColor: palette.tip,
            windWeight: bp.windFlexibility * (0.45 + 0.55 * t),
            windPhase: plantPhase + leafCounter * 0.37,
            seed: rng.next() * 100,
            lengthSegs: 7,
          });

          const pitch = rng.range(-0.32, 0.25);
          transformGeo(leaf, pt.x, pt.y, pt.z, pitch, az, rng.range(-0.22, 0.22));
          leafBucket.push(leaf);
          leafCounter++;
        }
      }
      break;
    }

    case 'largeBroadleaf': {
      // Broad cordate blades held on arched petioles from a short erect central stem
      const stemH = rng.range(bp.heightRange[0], bp.heightRange[1]) * mat;
      const leafCount = Math.max(
        3,
        Math.round(rng.range(bp.leafCountRange[0], bp.leafCountRange[1]) * mat),
      );

      for (let i = 0; i < leafCount; i++) {
        const frac = i / Math.max(1, leafCount - 1);
        const az = baseYaw + i * 2.39996 + rng.range(-0.35, 0.35);
        const petioleH = stemH * (0.58 + 0.44 * frac) * rng.range(0.88, 1.12);
        const petioleReach = petioleH * rng.range(0.32, 0.62);

        const p0 = new THREE.Vector3(px, 0.002, pz);
        const p1 = new THREE.Vector3(
          px + Math.sin(az) * petioleReach * 0.45,
          petioleH * 0.68,
          pz + Math.cos(az) * petioleReach * 0.45,
        );
        const p2 = new THREE.Vector3(
          px + Math.sin(az) * petioleReach,
          petioleH,
          pz + Math.cos(az) * petioleReach,
        );
        const pCurve = new THREE.CatmullRomCurve3([p0, p1, p2]);
        stemBucket.push(
          buildTaperedStemGeometry(
            pCurve,
            0.0032 * mat,
            0.0018 * mat,
            5,
            5,
            palette.stem,
            bp.windFlexibility * 0.55,
            plantPhase + i * 0.6,
          ),
        );

        const sizeScale = (1.1 - frac * 0.22) * mat;
        const len = rng.range(bp.leafLengthRange[0], bp.leafLengthRange[1]) * sizeScale;
        const halfW = rng.range(bp.leafWidthRange[0], bp.leafWidthRange[1]) * 0.5 * sizeScale;

        _colorA.copy(palette.base).offsetHSL(rng.range(-0.01, 0.01), 0, rng.range(-0.025, 0.03));
        _colorB.copy(palette.tip).offsetHSL(rng.range(-0.01, 0.015), 0, rng.range(-0.02, 0.03));

        const leaf = buildAxialLeafGeometry({
          shape: 'cordate',
          margin: 'undulate',
          length: len,
          maxHalfWidth: halfW,
          arch: rng.range(bp.archCurvatureRange[0], bp.archCurvatureRange[1]),
          cup: 0.42,
          twist: rng.range(bp.twistRange[0], bp.twistRange[1]),
          lateralBend: rng.range(-0.15, 0.15),
          baseColor: _colorA,
          tipColor: _colorB,
          windWeight: bp.windFlexibility * rng.range(0.8, 1.15),
          windPhase: plantPhase + i * 0.6,
          seed: rng.next() * 100,
          lengthSegs: 9,
        });

        const pitch = rng.range(-0.18, 0.34);
        transformGeo(leaf, p2.x, p2.y, p2.z, pitch, az, rng.range(-0.2, 0.2));
        leafBucket.push(leaf);
      }
      break;
    }

    case 'prostrateCreeper': {
      // Ground-hugging winding stolons with trifoliate leaves sprouting along nodes
      const runnerCount = rng.int(2, 3);
      const nodesPerRunner = Math.max(
        3,
        Math.round((rng.range(bp.leafCountRange[0], bp.leafCountRange[1]) * mat) / runnerCount),
      );

      for (let r = 0; r < runnerCount; r++) {
        let curX = px;
        let curZ = pz;
        let heading = baseYaw + (r / runnerCount) * Math.PI * 2 + rng.range(-0.6, 0.6);
        const pts: THREE.Vector3[] = [new THREE.Vector3(curX, 0.005, curZ)];
        const segLen = rng.range(0.055, 0.088) * mat;

        for (let n = 1; n <= nodesPerRunner; n++) {
          heading += rng.range(-0.68, 0.68);
          curX += Math.sin(heading) * segLen;
          curZ += Math.cos(heading) * segLen;
          pts.push(new THREE.Vector3(curX, rng.range(0.005, 0.012), curZ));
        }

        const runnerCurve = new THREE.CatmullRomCurve3(pts);
        stemBucket.push(
          buildTaperedStemGeometry(
            runnerCurve,
            0.0018,
            0.0011,
            nodesPerRunner * 3,
            4,
            palette.stem,
            bp.windFlexibility,
            plantPhase + r,
            true,
          ),
        );

        // Place trifoliate leaf clusters at each node along the stolon
        for (let n = 1; n <= nodesPerRunner; n++) {
          const nodePt = pts[n];
          const petioleH = rng.range(bp.heightRange[0], bp.heightRange[1]);
          const petioleTop = new THREE.Vector3(
            nodePt.x + rng.range(-0.012, 0.012),
            nodePt.y + petioleH,
            nodePt.z + rng.range(-0.012, 0.012),
          );
          const pCurve = new THREE.CatmullRomCurve3([
            nodePt,
            new THREE.Vector3(
              (nodePt.x + petioleTop.x) * 0.5,
              nodePt.y + petioleH * 0.6,
              (nodePt.z + petioleTop.z) * 0.5,
            ),
            petioleTop,
          ]);
          stemBucket.push(
            buildTaperedStemGeometry(
              pCurve,
              0.0011,
              0.0008,
              3,
              4,
              palette.stem,
              bp.windFlexibility * 0.8,
              plantPhase + n * 0.5,
            ),
          );

          const nodeAz = rng.range(0, Math.PI * 2);
          const leafletLen = rng.range(bp.leafLengthRange[0], bp.leafLengthRange[1]) * mat;
          const leafletHalfW = rng.range(bp.leafWidthRange[0], bp.leafWidthRange[1]) * 0.5 * mat;

          // 3 radiating leaflets (trifoliate)
          for (let lf = 0; lf < 3; lf++) {
            const lfAz = nodeAz + (lf * Math.PI * 2) / 3 + rng.range(-0.18, 0.18);
            const lfScale = lf === 0 ? 1.06 : rng.range(0.86, 0.98);
            const leaflet = buildAxialLeafGeometry({
              shape: 'elliptic',
              margin: 'entire',
              length: leafletLen * lfScale,
              maxHalfWidth: leafletHalfW * lfScale,
              arch: rng.range(0.12, 0.28),
              cup: 0.35,
              twist: rng.range(-0.14, 0.14),
              lateralBend: rng.range(-0.1, 0.1),
              baseColor: palette.base,
              tipColor: palette.tip,
              windWeight: bp.windFlexibility,
              windPhase: plantPhase + n * 0.7 + lf * 0.25,
              seed: rng.next() * 100,
              lengthSegs: 6,
            });
            transformGeo(
              leaflet,
              petioleTop.x,
              petioleTop.y,
              petioleTop.z,
              rng.range(-0.12, 0.22),
              lfAz,
              rng.range(-0.14, 0.14),
            );
            leafBucket.push(leaflet);
          }
        }
      }
      break;
    }

    case 'palmateLobed': {
      // Long graceful petioles supporting deeply lobed palmate leaves with visible sinuses
      const leafCount = Math.max(
        4,
        Math.round(rng.range(bp.leafCountRange[0], bp.leafCountRange[1]) * mat),
      );
      const baseH = rng.range(bp.heightRange[0], bp.heightRange[1]) * mat;
      const lobeCount = rng.chance(0.55) ? 5 : 7;

      for (let i = 0; i < leafCount; i++) {
        const frac = i / Math.max(1, leafCount - 1);
        const az = baseYaw + i * 2.39996 + rng.range(-0.32, 0.32);
        const h = baseH * (0.55 + 0.5 * frac) * rng.range(0.88, 1.12);
        const reach = h * rng.range(0.42, 0.78);

        const p0 = new THREE.Vector3(px, 0.002, pz);
        const p1 = new THREE.Vector3(
          px + Math.sin(az) * reach * 0.52,
          h * 0.72,
          pz + Math.cos(az) * reach * 0.52,
        );
        const p2 = new THREE.Vector3(px + Math.sin(az) * reach, h, pz + Math.cos(az) * reach);
        stemBucket.push(
          buildTaperedStemGeometry(
            new THREE.CatmullRomCurve3([p0, p1, p2]),
            0.0024 * mat,
            0.0014 * mat,
            4,
            4,
            palette.stem,
            bp.windFlexibility * 0.65,
            plantPhase + i * 0.5,
          ),
        );

        const leafRad = rng.range(bp.leafLengthRange[0], bp.leafLengthRange[1]) * 0.56 * mat;
        _colorA.copy(palette.base).offsetHSL(rng.range(-0.01, 0.01), 0, rng.range(-0.025, 0.03));
        _colorB.copy(palette.tip).offsetHSL(rng.range(-0.01, 0.015), 0, rng.range(-0.02, 0.03));

        const palmLeaf = buildPalmateLobedLeafGeometry(
          leafRad,
          lobeCount,
          rng.range(bp.archCurvatureRange[0], bp.archCurvatureRange[1]),
          _colorA,
          _colorB,
          bp.windFlexibility,
          plantPhase + i * 0.5,
          rng,
        );
        transformGeo(
          palmLeaf,
          p2.x,
          p2.y,
          p2.z,
          rng.range(-0.18, 0.28),
          az,
          rng.range(-0.22, 0.22),
        );
        leafBucket.push(palmLeaf);
      }
      break;
    }

    case 'pinnateLobed': {
      // Erect/sub-erect herbaceous plant with deeply pinnately-lobed serrated leaves on arched petioles
      const stemH = rng.range(bp.heightRange[0], bp.heightRange[1]) * mat;
      const leafCount = Math.max(
        5,
        Math.round(rng.range(bp.leafCountRange[0], bp.leafCountRange[1]) * mat),
      );
      const leanX = rng.range(-0.024, 0.024);
      const leanZ = rng.range(-0.024, 0.024);
      const mainStem = new THREE.CatmullRomCurve3([
        new THREE.Vector3(px, 0.002, pz),
        new THREE.Vector3(px + leanX * 0.5, stemH * 0.5, pz + leanZ * 0.5),
        new THREE.Vector3(px + leanX, stemH * 0.85, pz + leanZ),
      ]);
      stemBucket.push(
        buildTaperedStemGeometry(
          mainStem,
          0.0028 * mat,
          0.0014 * mat,
          5,
          4,
          palette.stem,
          bp.windFlexibility * 0.5,
          plantPhase,
        ),
      );

      const goldenAngle = 2.39996;
      for (let i = 0; i < leafCount; i++) {
        const frac = i / Math.max(1, leafCount - 1);
        const attach = mainStem.getPointAt(0.18 + frac * 0.8);
        const az = baseYaw + i * goldenAngle + rng.range(-0.28, 0.28);
        const sizeScale = (1.12 - frac * 0.32) * mat;
        const len = rng.range(bp.leafLengthRange[0], bp.leafLengthRange[1]) * sizeScale;
        const halfW = rng.range(bp.leafWidthRange[0], bp.leafWidthRange[1]) * 0.5 * sizeScale;

        _colorA.copy(palette.base).offsetHSL(rng.range(-0.01, 0.01), 0, rng.range(-0.025, 0.03));
        _colorB.copy(palette.tip).offsetHSL(rng.range(-0.01, 0.015), 0, rng.range(-0.02, 0.03));

        const leaf = buildAxialLeafGeometry({
          shape: 'pinnateLobed',
          margin: 'deepLobed',
          length: len,
          maxHalfWidth: halfW,
          arch: rng.range(bp.archCurvatureRange[0], bp.archCurvatureRange[1]),
          cup: 0.36,
          twist: rng.range(bp.twistRange[0], bp.twistRange[1]),
          lateralBend: rng.range(-0.18, 0.18),
          baseColor: _colorA,
          tipColor: _colorB,
          windWeight: bp.windFlexibility * (0.45 + 0.55 * frac),
          windPhase: plantPhase + i * 0.45,
          seed: rng.next() * 100,
          lengthSegs: 12,
        });

        const pitch = rng.range(-0.36, 0.14) - frac * 0.18;
        transformGeo(leaf, attach.x, attach.y, attach.z, pitch, az, rng.range(-0.18, 0.18));
        leafBucket.push(leaf);
      }
      break;
    }

    case 'pinnateCompound': {
      // Distinct pinnate compound fronds: arched rachis with well-spaced opposite pairs of lanceolate leaflets & airy gaps
      const frondCount = Math.max(
        4,
        Math.round(rng.range(bp.leafCountRange[0], bp.leafCountRange[1]) * mat),
      );
      for (let f = 0; f < frondCount; f++) {
        const az = baseYaw + (f / frondCount) * Math.PI * 2 + rng.range(-0.38, 0.38);
        const rachisLen = rng.range(bp.leafLengthRange[0], bp.leafLengthRange[1]) * mat;
        const archDrop = rng.range(bp.archCurvatureRange[0], bp.archCurvatureRange[1]);
        const frondH = rng.range(bp.heightRange[0], bp.heightRange[1]) * mat;

        // Build curved 3D rachis spine
        const rachisPts: THREE.Vector3[] = [];
        const spineSegs = 6;
        for (let s = 0; s <= spineSegs; s++) {
          const t = s / spineSegs;
          const dist = t * rachisLen;
          const y =
            0.005 +
            Math.sin(t * Math.PI * 0.72) * frondH * 0.68 -
            t * t * archDrop * frondH * 0.32;
          rachisPts.push(
            new THREE.Vector3(px + Math.sin(az) * dist, Math.max(0.014, y), pz + Math.cos(az) * dist),
          );
        }
        const rachisCurve = new THREE.CatmullRomCurve3(rachisPts);
        stemBucket.push(
          buildTaperedStemGeometry(
            rachisCurve,
            0.0022 * mat,
            0.0008 * mat,
            7,
            4,
            palette.stem,
            bp.windFlexibility * 0.85,
            plantPhase + f * 0.7,
          ),
        );

        const leafletPairs = rng.int(5, 8);
        const maxLeafletLen = rachisLen * rng.range(0.21, 0.27);
        const maxLeafletHalfW = rng.range(bp.leafWidthRange[0], bp.leafWidthRange[1]) * 0.55 * mat;

        for (let p = 0; p < leafletPairs; p++) {
          const t = 0.22 + (p / leafletPairs) * 0.7;
          const pt = rachisCurve.getPointAt(t);
          // Elliptic frond silhouette envelope: widest near lower-middle, tapering to apex
          const env = Math.sin(Math.pow((t - 0.12) / 0.88, 0.85) * Math.PI);
          const lfLen = Math.max(0.014, maxLeafletLen * env * rng.range(0.92, 1.08));
          const lfHalfW = Math.max(0.0038, maxLeafletHalfW * (0.58 + 0.48 * env));

          for (const side of [-1, 1]) {
            const leaflet = buildAxialLeafGeometry({
              shape: 'lanceolate',
              margin: 'serrate',
              length: lfLen,
              maxHalfWidth: lfHalfW,
              arch: 0.22,
              cup: 0.32,
              twist: rng.range(-0.14, 0.14),
              lateralBend: side * 0.1,
              baseColor: palette.base,
              tipColor: palette.tip,
              windWeight: bp.windFlexibility * (0.35 + 0.65 * t),
              windPhase: plantPhase + f * 0.7 + p * 0.18,
              seed: rng.next() * 100,
              lengthSegs: 6,
            });
            const lfAz = az + side * (Math.PI * 0.43 + rng.range(-0.1, 0.1));
            // Slight petiolule offset from rachis so the rachis & inter-leaflet gaps read crisply
            const offX = Math.sin(lfAz) * 0.0035;
            const offZ = Math.cos(lfAz) * 0.0035;
            transformGeo(
              leaflet,
              pt.x + offX,
              pt.y,
              pt.z + offZ,
              rng.range(-0.12, 0.2),
              lfAz,
              side * rng.range(-0.12, 0.14),
            );
            leafBucket.push(leaflet);
          }
        }

        // Terminal leaflet at apex of rachis
        const tipPt = rachisCurve.getPointAt(0.98);
        const termLeaf = buildAxialLeafGeometry({
          shape: 'lanceolate',
          margin: 'serrate',
          length: maxLeafletLen * 0.52,
          maxHalfWidth: maxLeafletHalfW * 0.68,
          arch: 0.22,
          cup: 0.3,
          twist: 0,
          lateralBend: 0,
          baseColor: palette.base,
          tipColor: palette.tip,
          windWeight: bp.windFlexibility,
          windPhase: plantPhase + f * 0.7 + 1.4,
          seed: rng.next() * 100,
          lengthSegs: 5,
        });
        transformGeo(termLeaf, tipPt.x, tipPt.y, tipPt.z, 0.18, az, 0);
        leafBucket.push(termLeaf);
      }
      break;
    }

    case 'basalRosette': {
      // Ground-hugging spiral rosette (golden angle) with pinnate-lobed undulate leaves
      const leafCount = Math.max(
        7,
        Math.round(rng.range(bp.leafCountRange[0], bp.leafCountRange[1]) * mat),
      );
      const goldenAngle = 2.39996;
      for (let i = 0; i < leafCount; i++) {
        // Outer leaves first (larger, flatter), inner young leaves smaller & slightly steeper
        const innerFrac = i / Math.max(1, leafCount - 1);
        const az = baseYaw + i * goldenAngle + rng.range(-0.18, 0.18);
        const sizeScale = (1.12 - innerFrac * 0.55) * mat;
        const len = rng.range(bp.leafLengthRange[0], bp.leafLengthRange[1]) * sizeScale;
        const halfW = rng.range(bp.leafWidthRange[0], bp.leafWidthRange[1]) * 0.5 * sizeScale;

        _colorA.copy(palette.base).offsetHSL(0, innerFrac * 0.04, innerFrac * 0.05);
        _colorB.copy(palette.tip).offsetHSL(0, innerFrac * 0.03, innerFrac * 0.04);

        const leaf = buildAxialLeafGeometry({
          shape: 'pinnateLobed',
          margin: 'undulate',
          length: len,
          maxHalfWidth: halfW,
          arch: rng.range(bp.archCurvatureRange[0], bp.archCurvatureRange[1]),
          cup: 0.45,
          twist: rng.range(bp.twistRange[0], bp.twistRange[1]),
          lateralBend: rng.range(-0.16, 0.16),
          baseColor: _colorA,
          tipColor: _colorB,
          windWeight: bp.windFlexibility * (0.4 + 0.6 * innerFrac),
          windPhase: plantPhase + i * 0.35,
          seed: rng.next() * 100,
          lengthSegs: 9,
        });

        const pitchUp = -(0.08 + innerFrac * 0.44);
        transformGeo(
          leaf,
          px,
          0.006 + innerFrac * 0.012,
          pz,
          pitchUp,
          az,
          rng.range(-0.1, 0.1),
        );
        leafBucket.push(leaf);
      }
      break;
    }
  }
}

/**
 * Builds merged leaf & stem BufferGeometries for an entire species cohort inside a quadrat.
 * Disposes intermediate per-leaf geometries immediately to keep memory clean.
 */
export function buildSpeciesCohortGeometry(
  prototypeId: PlantPrototypeId,
  placements: SpatialPlantPlacement[],
): {
  leafGeometry: THREE.BufferGeometry;
  stemGeometry: THREE.BufferGeometry | null;
} {
  const bp = PLANT_MORPHOLOGY_LIBRARY[prototypeId];
  const leafParts: THREE.BufferGeometry[] = [];
  const stemParts: THREE.BufferGeometry[] = [];

  for (const placement of placements) {
    buildIndividualPlantParts(bp, placement, leafParts, stemParts);
  }

  let leafGeometry: THREE.BufferGeometry;
  if (leafParts.length > 0) {
    const merged = mergeGeometries(leafParts, false);
    if (!merged) {
      throw new Error(`Failed to merge leaf geometries for ${prototypeId}`);
    }
    leafGeometry = merged;
    leafGeometry.computeBoundingSphere();
    for (const g of leafParts) g.dispose();
  } else {
    leafGeometry = new THREE.BufferGeometry();
    leafGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3));
    leafGeometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(0), 3));
    leafGeometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(0), 2));
    leafGeometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(0), 3));
    leafGeometry.setAttribute('aWindParam', new THREE.BufferAttribute(new Float32Array(0), 2));
    leafGeometry.setAttribute('aLeafEdge', new THREE.BufferAttribute(new Float32Array(0), 1));
  }

  let stemGeometry: THREE.BufferGeometry | null = null;
  if (stemParts.length > 0) {
    const mergedStem = mergeGeometries(stemParts, false);
    if (mergedStem) {
      mergedStem.computeBoundingSphere();
      stemGeometry = mergedStem;
    }
    for (const g of stemParts) g.dispose();
  }

  return { leafGeometry, stemGeometry };
}

/**
 * Builds a single representative specimen centered at (0, 0, 0) for rendering
 * authentic botanical morphology thumbnails from the actual 3D procedural plant model.
 */
export function buildSpecimenPortraitGeometry(
  prototypeId: PlantPrototypeId,
  seed: number,
): {
  leafGeometry: THREE.BufferGeometry;
  stemGeometry: THREE.BufferGeometry | null;
} {
  return buildSpeciesCohortGeometry(prototypeId, [
    {
      x: 0,
      z: 0,
      maturity: 1.05,
      yaw: 0.45,
      seed,
    },
  ]);
}
