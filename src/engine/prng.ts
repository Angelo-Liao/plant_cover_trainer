/**
 * Deterministic seeded PRNG (Mulberry32) and spatial point-process utilities.
 * Ensures every plant individual, leaf curve, and quadrat layout is 100% reproducible by seed.
 */
export class SeededRNG {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0 || 1;
  }

  /** Uniform float in [0, 1) */
  next(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Uniform float in [min, max) */
  range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  /** Integer in [min, max] inclusive */
  int(min: number, max: number): number {
    return Math.floor(this.range(min, max + 1));
  }

  /** Approximate standard normal distribution N(0, 1) via Box-Muller */
  gaussian(mean = 0, stdDev = 1): number {
    const u1 = Math.max(1e-7, this.next());
    const u2 = this.next();
    const z0 = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
    return mean + z0 * stdDev;
  }

  /** Returns true with probability p */
  chance(p: number): boolean {
    return this.next() < p;
  }

  /** Deterministic Fisher-Yates shuffle returning a new array */
  shuffle<T>(items: readonly T[]): T[] {
    const arr = [...items];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  /** Derive an independent child RNG stream */
  fork(salt = 0): SeededRNG {
    const childSeed = ((this.next() * 0xffffffff) ^ (salt * 2654435761)) >>> 0;
    return new SeededRNG(childSeed || 1337);
  }
}

/**
 * Smooth deterministic 2D Value Noise for creating natural irregular bare patches
 * and spatial density gradients across the 1 x 1 m quadrat.
 */
export class ValueNoise2D {
  private perm: Uint8Array;

  constructor(rng: SeededRNG) {
    this.perm = new Uint8Array(512);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1));
      const tmp = p[i];
      p[i] = p[j];
      p[j] = tmp;
    }
    for (let i = 0; i < 512; i++) {
      this.perm[i] = p[i & 255];
    }
  }

  private hash(ix: number, iy: number): number {
    return this.perm[(this.perm[ix & 255] + (iy & 255)) & 255] / 255;
  }

  private fade(t: number): number {
    return t * t * t * (t * (t * 6 - 15) + 10);
  }

  sample(x: number, y: number): number {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;

    const u = this.fade(xf);
    const v = this.fade(yf);

    const aa = this.hash(xi, yi);
    const ba = this.hash(xi + 1, yi);
    const ab = this.hash(xi, yi + 1);
    const bb = this.hash(xi + 1, yi + 1);

    const x1 = aa + u * (ba - aa);
    const x2 = ab + u * (bb - ab);
    return x1 + v * (x2 - x1);
  }

  fbm(x: number, y: number, octaves = 3): number {
    let val = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      val += this.sample(x * freq, y * freq) * amp;
      norm += amp;
      amp *= 0.5;
      freq *= 2.03;
    }
    return val / norm;
  }
}

export interface SpatialPlantPlacement {
  x: number;
  z: number;
  maturity: number; // 0.55..1.18
  yaw: number;
  seed: number;
}

/**
 * Generates non-uniform ecological plant placements combining:
 * - Thomas cluster process (parent foci + Gaussian offspring clusters)
 * - Background sporadic recruits (random dispersal)
 * - Irregular bare-patch noise exclusion
 * - Cross-boundary margin (-0.58 to +0.58 m) so leaves naturally cross the 1 x 1 m frame
 */
export function generateClusteredPlacements(
  count: number,
  rng: SeededRNG,
  barePatchNoise: ValueNoise2D,
  bareThreshold: number,
  clusterSpread: number,
  boundaryOverflow = 0.075,
): SpatialPlantPlacement[] {
  if (count <= 0) return [];

  const halfBound = 0.5 + boundaryOverflow;
  // Determine 2 to 6 cluster centers per species depending on abundance
  const numClusters = Math.max(2, Math.min(6, Math.round(1.5 + Math.sqrt(count) * 0.45)));
  const centers: Array<{ x: number; z: number; weight: number }> = [];

  for (let c = 0; c < numClusters; c++) {
    let cx = 0;
    let cz = 0;
    for (let attempt = 0; attempt < 12; attempt++) {
      cx = rng.range(-halfBound * 0.9, halfBound * 0.9);
      cz = rng.range(-halfBound * 0.9, halfBound * 0.9);
      if (barePatchNoise.fbm((cx + 1.5) * 2.1, (cz + 1.5) * 2.1) > bareThreshold) {
        break;
      }
    }
    centers.push({ x: cx, z: cz, weight: rng.range(0.5, 1.5) });
  }

  const placements: SpatialPlantPlacement[] = [];
  let guard = 0;
  const maxAttempts = count * 14 + 40;

  while (placements.length < count && guard < maxAttempts) {
    guard++;
    let x: number;
    let z: number;

    // 78% clustered around parent centers, 22% sporadic wind/seed dispersal
    if (rng.chance(0.78)) {
      const cluster = centers[rng.int(0, centers.length - 1)];
      x = cluster.x + rng.gaussian(0, clusterSpread);
      z = cluster.z + rng.gaussian(0, clusterSpread);
    } else {
      x = rng.range(-halfBound, halfBound);
      z = rng.range(-halfBound, halfBound);
    }

    if (Math.abs(x) > halfBound || Math.abs(z) > halfBound) continue;

    // Bare patch rejection (softened if many attempts fail)
    const patchVal = barePatchNoise.fbm((x + 1.5) * 2.1, (z + 1.5) * 2.1);
    if (patchVal < bareThreshold && guard < maxAttempts * 0.72) {
      if (rng.chance(0.84)) continue;
    }

    // Mild minimum crowding check to keep clumps organic without identical stacking
    let tooStacked = false;
    const minSepSq = 0.016 * 0.016;
    for (let i = Math.max(0, placements.length - 18); i < placements.length; i++) {
      const dx = placements[i].x - x;
      const dz = placements[i].z - z;
      if (dx * dx + dz * dz < minSepSq) {
        tooStacked = true;
        break;
      }
    }
    if (tooStacked && guard < maxAttempts * 0.8) continue;

    // Maturity skewed so there's a natural mix of young recruits and full-grown plants
    const maturity = Math.min(1.22, Math.max(0.52, rng.gaussian(0.92, 0.17)));
    placements.push({
      x,
      z,
      maturity,
      yaw: rng.range(0, Math.PI * 2),
      seed: Math.floor(rng.next() * 0xffffffff) >>> 0,
    });
  }

  return placements;
}
