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
  order: number; // 0 = trunk, 1 = primary bough, 2 = secondary, 3 = fine twig
  windPhase: number;
}

interface FoliageSprigSpec {
  origin: THREE.Vector3;
  direction: THREE.Vector3;
  leafScale: number;
  leafCount: number;
  foliageType: CanopyFoliageType;
  windFlex: number;
  windPhase: number;
  seed: number;
  /** Priority rank (0..1) so calibration trims outer/finer sprigs smoothly and deterministically */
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
  branches: BranchSegmentSpec[];
  sprigs: FoliageSprigSpec[];
}

/**
 * Builds a single tapered woody branch tube with matching vertex attributes
 * (position, normal, uv, color, aWindParam) so all branches of a tree merge cleanly.
 */
function buildBranchTube(
  spec: BranchSegmentSpec,
  barkColor: THREE.Color,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(spec.points);
  const tubularSegs = spec.order === 0 ? 7 : spec.order === 1 ? 6 : 4;
  const radialSegs = spec.order === 0 ? 7 : spec.order === 1 ? 6 : 4;

  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const vertCount = (tubularSegs + 1) * (radialSegs + 1);
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);
  const windParams = new Float32Array(vertCount * 2);

  const P = new THREE.Vector3();
  const N = new THREE.Vector3();
  const B = new THREE.Vector3();

  // Trunks barely sway; twigs sway gently
  const baseFlex =
    spec.order === 0 ? 0.04 : spec.order === 1 ? 0.16 : spec.order === 2 ? 0.36 : 0.62;

  let vIdx = 0;
  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    curve.getPointAt(t, P);
    N.copy(frames.normals[i]);
    B.copy(frames.binormals[i]);

    const rad = spec.rStart + (spec.rEnd - spec.rStart) * t;
    const flex = baseFlex * (0.35 + 0.65 * t);
    const barkShade = 0.78 + 0.28 * t;

    for (let j = 0; j <= radialSegs; j++) {
      const v = (j / radialSegs) * Math.PI * 2;
      const sinV = Math.sin(v);
      const cosV = -Math.cos(v);

      positions[vIdx * 3] = P.x + rad * (cosV * N.x + sinV * B.x);
      positions[vIdx * 3 + 1] = P.y + rad * (cosV * N.y + sinV * B.y);
      positions[vIdx * 3 + 2] = P.z + rad * (cosV * N.z + sinV * B.z);

      uvs[vIdx * 2] = j / radialSegs;
      uvs[vIdx * 2 + 1] = t * 2.5;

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
 * Crisp 3D individual broadleaf canopy blade (curved ovate/elliptic silhouette with midrib fold).
 * Compact 9-vertex mesh so thousands of real leaves stay buttery-smooth while reading sharply against sky.
 */
function buildCanopyBroadleaf(
  length: number,
  halfWidth: number,
  arch: number,
  baseColor: THREE.Color,
  tipColor: THREE.Color,
  windFlex: number,
  windPhase: number,
): THREE.BufferGeometry {
  // 4 longitudinal rows (base, lower-mid, upper-mid, tip)
  const positions = new Float32Array([
    0, 0, 0,                                                       // 0 base
    -halfWidth * 0.88, halfWidth * 0.14, length * 0.30,           // 1 lower-left
    0, length * 0.04, length * 0.32,                              // 2 lower-midrib
    halfWidth * 0.88, halfWidth * 0.14, length * 0.30,            // 3 lower-right
    -halfWidth * 0.72, halfWidth * 0.1 - arch * length * 0.14, length * 0.68, // 4 upper-left
    0, -arch * length * 0.16, length * 0.70,                      // 5 upper-midrib
    halfWidth * 0.72, halfWidth * 0.1 - arch * length * 0.14, length * 0.68,  // 6 upper-right
    0, -arch * length * 0.42, length,                             // 7 acuminate tip
  ]);

  const uvs = new Float32Array([
    0.5, 0.0,
    0.05, 0.32,
    0.5, 0.32,
    0.95, 0.32,
    0.12, 0.70,
    0.5, 0.70,
    0.88, 0.70,
    0.5, 1.0,
  ]);

  const midCol = baseColor.clone().lerp(tipColor, 0.5);
  const colors = new Float32Array([
    baseColor.r, baseColor.g, baseColor.b,
    midCol.r, midCol.g, midCol.b,
    midCol.r * 1.06, midCol.g * 1.06, midCol.b * 1.06,
    midCol.r, midCol.g, midCol.b,
    tipColor.r, tipColor.g, tipColor.b,
    tipColor.r * 1.04, tipColor.g * 1.04, tipColor.b * 1.04,
    tipColor.r, tipColor.g, tipColor.b,
    tipColor.r, tipColor.g, tipColor.b,
  ]);

  const windParams = new Float32Array([
    windFlex * 0.25, windPhase,
    windFlex * 0.52, windPhase,
    windFlex * 0.50, windPhase,
    windFlex * 0.52, windPhase,
    windFlex * 0.82, windPhase,
    windFlex * 0.80, windPhase,
    windFlex * 0.82, windPhase,
    windFlex * 1.0, windPhase,
  ]);

  const indices = [
    0, 1, 2,
    0, 2, 3,
    1, 4, 2,
    2, 4, 5,
    2, 5, 3,
    3, 5, 6,
    4, 7, 5,
    5, 7, 6,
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
 * Crisp 5-lobed palmate canopy leaf (maple / sweetgum silhouette with genuine open sky sinuses).
 */
function buildCanopyPalmateLeaf(
  radius: number,
  arch: number,
  baseColor: THREE.Color,
  tipColor: THREE.Color,
  windFlex: number,
  windPhase: number,
): THREE.BufferGeometry {
  // 1 center vertex + 11 perimeter vertices alternating deep sinuses & 5 pointed lobes
  const angles = [
    -2.25, -1.72, -1.22, -0.78, -0.38, 0.0, 0.38, 0.78, 1.22, 1.72, 2.25,
  ];
  const radii = [
    0.26, 0.72, 0.34, 0.92, 0.38, 1.05, 0.38, 0.92, 0.34, 0.72, 0.26,
  ];

  const vertCount = 1 + angles.length;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);
  const windParams = new Float32Array(vertCount * 2);

  positions[0] = 0;
  positions[1] = 0;
  positions[2] = 0;
  uvs[0] = 0.5;
  uvs[1] = 0.2;
  colors[0] = baseColor.r;
  colors[1] = baseColor.g;
  colors[2] = baseColor.b;
  windParams[0] = windFlex * 0.25;
  windParams[1] = windPhase;

  for (let i = 0; i < angles.length; i++) {
    const r = radii[i] * radius;
    const a = angles[i];
    const x = Math.sin(a) * r;
    const z = Math.cos(a) * r;
    const isTip = i % 2 === 1;
    const y = isTip ? -arch * radius * 0.22 : radius * 0.03;

    const vi = i + 1;
    positions[vi * 3] = x;
    positions[vi * 3 + 1] = y;
    positions[vi * 3 + 2] = z;

    uvs[vi * 2] = 0.5 + (x / (radius * 2.2));
    uvs[vi * 2 + 1] = 0.25 + (z / (radius * 1.6)) * 0.7;

    const c = isTip ? tipColor : baseColor;
    colors[vi * 3] = c.r;
    colors[vi * 3 + 1] = c.g;
    colors[vi * 3 + 2] = c.b;

    windParams[vi * 2] = windFlex * (isTip ? 1.0 : 0.52);
    windParams[vi * 2 + 1] = windPhase;
  }

  const indices: number[] = [];
  for (let i = 0; i < angles.length - 1; i++) {
    indices.push(0, i + 1, i + 2);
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
 * Generates a realistic cluster of individual leaves along a terminal twig shoot.
 * Supports broadleaf, palmate-lobed, and lacy pinnate-compound foliage types.
 */
function buildSprigLeaves(
  sprig: FoliageSprigSpec,
  baseColor: THREE.Color,
  tipColor: THREE.Color,
  outLeaves: THREE.BufferGeometry[],
): void {
  const rng = new SeededRNG(sprig.seed);
  const dir = sprig.direction.clone().normalize();
  const baseYaw = Math.atan2(dir.x, dir.z);

  if (sprig.foliageType === 'pinnate') {
    // Compound frond-like woody shoot: 4-6 pairs of slender leaflets along a 0.65m shoot axis
    const shootLen = sprig.leafScale * 2.35;
    const pairs = rng.int(4, 6);
    const lfLen = sprig.leafScale * 0.76;
    const lfHalfW = lfLen * 0.21;

    for (let p = 0; p < pairs; p++) {
      const t = 0.14 + (p / pairs) * 0.8;
      const env = Math.sin(t * Math.PI * 0.92 + 0.12);
      const ax = sprig.origin.x + dir.x * shootLen * t;
      const ay = sprig.origin.y + dir.y * shootLen * t - t * t * 0.08;
      const az = sprig.origin.z + dir.z * shootLen * t;

      for (const side of [-1, 1]) {
        const cA = baseColor.clone().offsetHSL(rng.range(-0.015, 0.015), 0, rng.range(-0.04, 0.04));
        const cB = tipColor.clone().offsetHSL(rng.range(-0.015, 0.02), 0, rng.range(-0.03, 0.05));
        const leaf = buildCanopyBroadleaf(
          lfLen * env * rng.range(0.88, 1.12),
          lfHalfW * (0.65 + 0.4 * env),
          0.24,
          cA,
          cB,
          sprig.windFlex,
          sprig.windPhase + p * 0.35 + side * 0.2,
        );
        const yaw = baseYaw + side * (Math.PI * 0.44 + rng.range(-0.14, 0.14));
        _euler.set(rng.range(-0.22, 0.32), yaw, side * rng.range(-0.18, 0.2), 'YXZ');
        _quat.setFromEuler(_euler);
        _posVec.set(ax, ay, az);
        _mat4.compose(_posVec, _quat, _scaleVec);
        leaf.applyMatrix4(_mat4);
        outLeaves.push(leaf);
      }
    }
    return;
  }

  // Broadleaf or Palmate shoot: leaves radiate naturally along a short terminal twig
  const shootLen = sprig.leafScale * 1.5;
  const count = sprig.leafCount;
  const golden = 2.39996;

  for (let i = 0; i < count; i++) {
    const t = i / Math.max(1, count - 1);
    const jitterR = sprig.leafScale * 0.42;
    const lx = sprig.origin.x + dir.x * shootLen * t + rng.range(-jitterR, jitterR);
    const ly = sprig.origin.y + dir.y * shootLen * t + rng.range(-jitterR * 0.45, jitterR * 0.45);
    const lz = sprig.origin.z + dir.z * shootLen * t + rng.range(-jitterR, jitterR);

    const cA = baseColor.clone().offsetHSL(rng.range(-0.02, 0.02), rng.range(-0.05, 0.05), rng.range(-0.06, 0.06));
    const cB = tipColor.clone().offsetHSL(rng.range(-0.02, 0.02), rng.range(-0.04, 0.05), rng.range(-0.05, 0.06));
    const s = sprig.leafScale * rng.range(0.78, 1.24);

    const leaf =
      sprig.foliageType === 'palmate'
        ? buildCanopyPalmateLeaf(
            s * 0.72,
            rng.range(0.18, 0.42),
            cA,
            cB,
            sprig.windFlex,
            sprig.windPhase + i * 0.51,
          )
        : buildCanopyBroadleaf(
            s * 1.08,
            s * 0.36,
            rng.range(0.18, 0.48),
            cA,
            cB,
            sprig.windFlex,
            sprig.windPhase + i * 0.51,
          );

    const yaw = baseYaw + i * golden + rng.range(-0.4, 0.4);
    const pitch = rng.range(-0.42, 0.48);
    const roll = rng.range(-0.35, 0.35);
    _euler.set(pitch, yaw, roll, 'YXZ');
    _quat.setFromEuler(_euler);
    _posVec.set(lx, ly, lz);
    _mat4.compose(_posVec, _quat, _scaleVec);
    leaf.applyMatrix4(_mat4);
    outLeaves.push(leaf);
  }
}

/**
 * Recursively constructs a natural woody tree skeleton (trunk -> primary boughs -> secondary -> twigs)
 * positioned around the understory observation point so boughs arch overhead into the 65° sky frustum,
 * naturally creating irregular forest gaps without ever colliding with the camera at (0, 1.6, 0).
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
      ? rng.range(4.8, 7.2)
      : stratum === 1
        ? rng.range(8.2, 11.8)
        : rng.range(12.2, 15.8);

  const trunkBaseR =
    stratum === 0 ? rng.range(0.11, 0.17) : stratum === 1 ? rng.range(0.19, 0.30) : rng.range(0.28, 0.40);

  const tx = Math.sin(azimuth) * trunkDistance;
  const tz = Math.cos(azimuth) * trunkDistance;
  // Direction pointing from trunk toward the zenith opening (with natural random offset so gaps vary)
  const inwardAngle = azimuth + Math.PI + rng.range(-0.42, 0.42);
  const inX = Math.sin(inwardAngle);
  const inZ = Math.cos(inwardAngle);

  const windPhase = rng.range(0, Math.PI * 2);
  const branches: BranchSegmentSpec[] = [];
  const sprigs: FoliageSprigSpec[] = [];

  // 1. Main Trunk rising from ground to crown fork
  const forkHeight = crownHeightM * rng.range(0.46, 0.62);
  const trunkLean = rng.range(0.25, 0.85);
  const trunkTop = new THREE.Vector3(
    tx + inX * trunkLean,
    forkHeight,
    tz + inZ * trunkLean,
  );
  const trunkMid = new THREE.Vector3(
    tx + inX * trunkLean * 0.42 + rng.range(-0.22, 0.22),
    forkHeight * 0.52,
    tz + inZ * trunkLean * 0.42 + rng.range(-0.22, 0.22),
  );
  branches.push({
    points: [new THREE.Vector3(tx, 0, tz), trunkMid, trunkTop],
    rStart: trunkBaseR,
    rEnd: trunkBaseR * 0.58,
    order: 0,
    windPhase,
  });

  // 2. Primary Boughs arching inward & upward across the sky opening
  const primaryCount = difficulty === 1 ? rng.int(3, 5) : rng.int(4, 6);
  const boughReachBase = crownHeightM * rng.range(0.42, 0.66);

  for (let b = 0; b < primaryCount; b++) {
    // Bias primary boughs toward the observation zenith hemisphere (inwardAngle +- 75°)
    const fanFrac = primaryCount > 1 ? b / (primaryCount - 1) - 0.5 : 0;
    const bAz = inwardAngle + fanFrac * 2.15 + rng.range(-0.26, 0.26);
    const bReach = boughReachBase * rng.range(0.76, 1.24);
    const bRise = (crownHeightM - forkHeight) * rng.range(0.65, 1.15);

    const p0 = trunkTop.clone().add(
      new THREE.Vector3(rng.range(-0.08, 0.08), rng.range(-0.35, 0.15), rng.range(-0.08, 0.08)),
    );
    const p1 = new THREE.Vector3(
      p0.x + Math.sin(bAz) * bReach * 0.52,
      p0.y + bRise * 0.62,
      p0.z + Math.cos(bAz) * bReach * 0.52,
    );
    const p2 = new THREE.Vector3(
      p0.x + Math.sin(bAz) * bReach,
      p0.y + bRise,
      p0.z + Math.cos(bAz) * bReach,
    );

    const boughR = trunkBaseR * rng.range(0.32, 0.44);
    branches.push({
      points: [p0, p1, p2],
      rStart: boughR,
      rEnd: boughR * 0.34,
      order: 1,
      windPhase: windPhase + b * 0.65,
    });

    const bCurve = new THREE.CatmullRomCurve3([p0, p1, p2]);

    // 3. Secondary Branches forking off each primary bough
    const secCount = difficulty === 1 ? rng.int(3, 4) : rng.int(4, 6);
    for (let s = 0; s < secCount; s++) {
      const attachT = 0.28 + (s / Math.max(1, secCount - 1)) * 0.7;
      const sOrigin = bCurve.getPointAt(Math.min(0.98, attachT));
      const sideSign = s % 2 === 0 ? 1 : -1;
      const sAz = bAz + sideSign * rng.range(0.45, 1.08);
      const sLen = bReach * rng.range(0.34, 0.58) * (1.15 - attachT * 0.35);
      const sRise = sLen * rng.range(0.18, 0.52);

      const sMid = new THREE.Vector3(
        sOrigin.x + Math.sin(sAz) * sLen * 0.55,
        sOrigin.y + sRise * 0.65,
        sOrigin.z + Math.cos(sAz) * sLen * 0.55,
      );
      const sTip = new THREE.Vector3(
        sOrigin.x + Math.sin(sAz) * sLen,
        sOrigin.y + sRise,
        sOrigin.z + Math.cos(sAz) * sLen,
      );

      const secR = boughR * (0.46 - attachT * 0.16);
      branches.push({
        points: [sOrigin, sMid, sTip],
        rStart: Math.max(0.022, secR),
        rEnd: Math.max(0.009, secR * 0.32),
        order: 2,
        windPhase: windPhase + b * 0.65 + s * 0.4,
      });

      const sCurve = new THREE.CatmullRomCurve3([sOrigin, sMid, sTip]);

      // 4. Tertiary Twigs & Leafy Foliage Sprigs
      const twigCount = difficulty >= 3 ? rng.int(3, 5) : rng.int(2, 4);
      const leafScaleBase =
        foliageType === 'pinnate'
          ? rng.range(0.24, 0.34)
          : foliageType === 'palmate'
            ? rng.range(0.28, 0.42)
            : rng.range(0.26, 0.40);
      // Scale leaves moderately with height so higher emergent crowns keep realistic angular proportion
      const heightScale = 0.72 + (crownHeightM / 11.0) * 0.42;

      for (let tw = 0; tw < twigCount; tw++) {
        const twT = 0.32 + (tw / Math.max(1, twigCount - 1)) * 0.66;
        const twOrigin = sCurve.getPointAt(Math.min(0.99, twT));
        const twAz = sAz + (tw % 2 === 0 ? 1 : -1) * rng.range(0.35, 0.95);
        const twLen = sLen * rng.range(0.34, 0.58);
        const twDir = new THREE.Vector3(
          Math.sin(twAz),
          rng.range(0.05, 0.38),
          Math.cos(twAz),
        ).normalize();
        const twTip = twOrigin.clone().addScaledVector(twDir, twLen);

        branches.push({
          points: [twOrigin, twOrigin.clone().lerp(twTip, 0.5), twTip],
          rStart: 0.011,
          rEnd: 0.005,
          order: 3,
          windPhase: windPhase + b + s * 0.5 + tw * 0.3,
        });

        // Attach 2-3 non-uniform leafy shoots along each fine twig (clustered near tips!)
        const shootsPerTwig = rng.int(2, 3);
        for (let sh = 0; sh < shootsPerTwig; sh++) {
          const shT = 0.42 + (sh / Math.max(1, shootsPerTwig - 1)) * 0.58;
          const shOrigin = twOrigin.clone().lerp(twTip, shT);
          sprigs.push({
            origin: shOrigin,
            direction: twDir
              .clone()
              .add(new THREE.Vector3(rng.range(-0.35, 0.35), rng.range(-0.18, 0.28), rng.range(-0.35, 0.35)))
              .normalize(),
            leafScale: leafScaleBase * heightScale * rng.range(0.84, 1.18),
            leafCount: foliageType === 'pinnate' ? 1 : rng.int(5, 8),
            foliageType,
            windFlex: rng.range(0.65, 1.15),
            windPhase: windPhase + b * 0.7 + s * 0.4 + tw * 0.3 + sh * 0.25,
            seed: Math.floor(rng.next() * 0xffffffff) >>> 0,
            // Priority combines radial closeness & randomness so calibration naturally opens/closes gaps
            priority: rng.next(),
          });
        }
      }
    }
  }

  // Distinct natural forest foliage & bark hues per tree
  const hueShift = rng.range(-0.035, 0.035);
  const stratumLight = stratum === 0 ? -0.04 : stratum === 1 ? 0.0 : 0.04;
  const baseLeafColor = new THREE.Color('#2E5F34').offsetHSL(
    hueShift,
    rng.range(-0.06, 0.06),
    stratumLight + rng.range(-0.03, 0.03),
  );
  const tipLeafColor = new THREE.Color('#5A8D44').offsetHSL(
    hueShift,
    rng.range(-0.05, 0.06),
    stratumLight + rng.range(-0.02, 0.04),
  );
  const barkColor = new THREE.Color('#5A4B3E').offsetHSL(
    rng.range(-0.02, 0.02),
    rng.range(-0.05, 0.04),
    rng.range(-0.07, 0.06),
  );

  // Sort sprigs deterministically by priority so density scaling is smooth & monotonic
  sprigs.sort((a, b) => a.priority - b.priority);

  return {
    index: treeIndex,
    stratum,
    foliageType,
    treeColorHex,
    crownHeightM,
    baseLeafColor,
    tipLeafColor,
    barkColor,
    branches,
    sprigs,
  };
}

/**
 * Compiles a TreeSkeletonBlueprint into merged wood & leaf BufferGeometries at a given
 * foliage density fraction (0.05 .. 1.0) and optional twig inclusion threshold.
 */
function compileTreeGeometry(
  sk: TreeSkeletonBlueprint,
  foliageFraction: number,
  woodScaleFactor = 1.0,
): CanopyTreeEntry {
  const woodParts: THREE.BufferGeometry[] = [];
  const maxBranches = Math.max(
    4,
    Math.round(sk.branches.length * Math.min(1, Math.max(0.32, woodScaleFactor))),
  );
  for (let i = 0; i < maxBranches; i++) {
    woodParts.push(buildBranchTube(sk.branches[i], sk.barkColor));
  }

  const leafParts: THREE.BufferGeometry[] = [];
  const activeSprigs = Math.round(sk.sprigs.length * Math.min(1, Math.max(0.0, foliageFraction)));
  for (let i = 0; i < activeSprigs; i++) {
    buildSprigLeaves(sk.sprigs[i], sk.baseLeafColor, sk.tipLeafColor, leafParts);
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
    return rng.range(86, 95);
  }
  const maxJitter = Math.min(
    10.5,
    Math.max(4, Math.min(sliderTarget * 0.4, (100 - sliderTarget) * 0.4)),
  );
  return Math.max(4, Math.min(95, sliderTarget + rng.range(-maxJitter, maxJitter)));
}

/**
 * Generates a complete deterministic Forest Canopy scene:
 * 1. Constructs multi-order woody tree skeletons around the understory station.
 * 2. Calibrates active trees & foliage sprig density via fast 256x192 GPU perspective probes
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

  // Build a deterministic pool of candidate trees tailored to difficulty level
  const maxTreePool =
    difficulty === 1 ? 5 : difficulty === 2 ? 7 : difficulty === 3 ? 9 : 11;

  const strataByDifficulty: Record<DifficultyLevel, Array<0 | 1 | 2>> = {
    1: [1, 1, 1, 1, 1],
    2: [1, 1, 0, 1, 1, 0, 1],
    3: [1, 0, 1, 2, 1, 0, 1, 2, 1],
    4: [0, 1, 2, 0, 1, 2, 1, 0, 2, 1, 0],
  };

  const foliageByDifficulty: Record<DifficultyLevel, CanopyFoliageType[]> = {
    1: ['broadleaf'],
    2: ['broadleaf', 'palmate'],
    3: ['broadleaf', 'palmate', 'pinnate'],
    4: ['broadleaf', 'palmate', 'pinnate'],
  };

  const skeletons: TreeSkeletonBlueprint[] = [];
  const startAz = rng.range(0, Math.PI * 2);

  for (let i = 0; i < maxTreePool; i++) {
    const stratum = strataByDifficulty[difficulty][i % strataByDifficulty[difficulty].length];
    const fTypes = foliageByDifficulty[difficulty];
    const foliageType = fTypes[rng.int(0, fTypes.length - 1)];
    const colorArr = STRATUM_COLORS[stratum];
    const treeColorHex = colorArr[i % colorArr.length];

    // Golden-angle azimuth spacing + organic jitter so trees ring the forest gap asymmetrically
    const az = startAz + i * 2.39996 + rng.range(-0.35, 0.35);
    // Closer trees for high cover, slightly farther periphery for open sky gaps
    const baseDist =
      stratum === 0
        ? rng.range(2.2, 4.1)
        : stratum === 1
          ? rng.range(2.8, 5.8)
          : rng.range(3.8, 7.2);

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

  // Initial active tree count & foliage density estimated from target sky occlusion
  let activeTreeCount = Math.max(
    difficulty === 1 ? 2 : 3,
    Math.min(maxTreePool, Math.round(2 + (jitteredTarget / 100) * (maxTreePool - 1.5))),
  );
  let foliageDensity = Math.max(0.14, Math.min(1.0, (jitteredTarget / 100) * 1.15));

  const buildActiveTrees = (treeCnt: number, fDensity: number): CanopyTreeEntry[] => {
    const woodScale = 0.45 + 0.55 * Math.min(1, fDensity * 1.15);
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

    // Smooth Beer-Lambert gap-fraction calibration
    const curFrac = Math.max(0.02, Math.min(0.98, probeCover / 100));
    const tgtFrac = Math.max(0.02, Math.min(0.96, jitteredTarget / 100));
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

  // Final high-precision 1024 x 768 non-MSAA fixed-FOV perspective GPU sky-occlusion analysis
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
