import type {
  DifficultyLevel,
  GeneratedQuadratScene,
  PlantPrototypeId,
  SpeciesRenderEntry,
} from '../types/plant';
import { getSharedCoverageEngine } from './coverageEngine';
import {
  ALL_PROTOTYPE_IDS,
  PLANT_MORPHOLOGY_LIBRARY,
  SPECIES_COLOR_PALETTE,
} from './morphologyLibrary';
import { buildSpeciesCohortGeometry } from './plantGeometryGenerator';
import {
  generateClusteredPlacements,
  SeededRNG,
  ValueNoise2D,
  type SpatialPlantPlacement,
} from './prng';

const LETTERS = ['A', 'B', 'C', 'D', 'E'] as const;

/**
 * Selects a botanically diverse set of plant prototypes based on difficulty level,
 * prioritizing distinct morphologies and vertical strata so higher levels produce authentic
 * stratification and interspecific overlap.
 */
function selectSpeciesForDifficulty(
  difficulty: DifficultyLevel,
  rng: SeededRNG,
): PlantPrototypeId[] {
  if (difficulty === 1) {
    // Clear, distinctive single morphology (all 8 prototypes eligible)
    const pool = rng.shuffle(ALL_PROTOTYPE_IDS);
    return [pool[0]];
  }

  if (difficulty === 2) {
    // 2 to 3 species randomly drawn from all 8 prototypes
    const count = rng.chance(0.55) ? 2 : 3;
    return rng.shuffle(ALL_PROTOTYPE_IDS).slice(0, count);
  }

  const complexPool: PlantPrototypeId[] = [
    'pinnateCompound',
    'palmateLobed',
    'pinnateLobed',
  ];

  if (difficulty === 3) {
    // 3 to 4 species: guarantee at least one ground stratum + one compound/lobed morphology, rest random
    const count = rng.chance(0.45) ? 3 : 4;
    const low = rng.shuffle(
      ALL_PROTOTYPE_IDS.filter((id) => PLANT_MORPHOLOGY_LIBRARY[id].stratum === 0),
    );
    const complex = rng.shuffle(complexPool);
    const chosen: PlantPrototypeId[] = [low[0], complex[0]];
    const remaining = rng.shuffle(ALL_PROTOTYPE_IDS.filter((id) => !chosen.includes(id)));
    while (chosen.length < count && remaining.length > 0) {
      chosen.push(remaining.shift()!);
    }
    return rng.shuffle(chosen);
  }

  // Difficulty 4: 4 to 5 species spanning all 3 vertical strata + complex lobed/compound forms, randomly shuffled
  const count = rng.chance(0.5) ? 4 : 5;
  const s0 = rng.shuffle(
    ALL_PROTOTYPE_IDS.filter((id) => PLANT_MORPHOLOGY_LIBRARY[id].stratum === 0),
  );
  const s1Complex = rng.shuffle(complexPool);
  const s2 = rng.shuffle(
    ALL_PROTOTYPE_IDS.filter((id) => PLANT_MORPHOLOGY_LIBRARY[id].stratum === 2),
  );
  const chosen: PlantPrototypeId[] = [s0[0], s1Complex[0], s2[0]];
  const remaining = rng.shuffle(ALL_PROTOTYPE_IDS.filter((id) => !chosen.includes(id)));
  while (chosen.length < count && remaining.length > 0) {
    chosen.push(remaining.shift()!);
  }
  return rng.shuffle(chosen);
}

/**
 * Computes anti-gaming jittered union target cover from the user's slider setting.
 * Prevents users from guessing answers directly from slider ticks while keeping practice in range.
 */
function computeJitteredTarget(sliderTarget: number, rng: SeededRNG): number {
  if (sliderTarget <= 1) {
    // Near-zero slider generates a very sparse 1% - 6% practice plot
    return rng.range(1.2, 6.2);
  }
  if (sliderTarget >= 99) {
    return rng.range(86, 97);
  }
  // Jitter +-8 to +-11 pp, softly scaled near extreme bounds
  const maxJitter = Math.min(11, Math.max(4, Math.min(sliderTarget * 0.45, (100 - sliderTarget) * 0.45)));
  const offset = rng.range(-maxJitter, maxJitter);
  return Math.max(2, Math.min(96, sliderTarget + offset));
}

/**
 * Generates a complete, deterministic 1 x 1 m herbaceous quadrat scene:
 * 1. Picks prototypes & dominance weights per difficulty.
 * 2. Generates Thomas-clustered + bare-patch spatial placements.
 * 3. Iteratively calibrates plant density via fast 256x256 GPU probes toward the jittered target.
 * 4. Runs final high-precision 1024x1024 isolated per-species & union GPU coverage analysis.
 */
export function generateHerbaceousScene(
  difficulty: DifficultyLevel,
  sliderTargetCover: number,
  seed: number,
): GeneratedQuadratScene {
  const engine = getSharedCoverageEngine();
  const rootRng = new SeededRNG(seed);

  const selectedPrototypes = selectSpeciesForDifficulty(difficulty, rootRng.fork(11));
  const jitteredTarget = computeJitteredTarget(sliderTargetCover, rootRng.fork(23));

  // Assign unequal ecological dominance weights (avoid artificial equal-share species)
  const rawWeights = selectedPrototypes.map((_, idx) => {
    const base = Math.pow(0.72, idx) * rootRng.range(0.65, 1.45);
    return Math.max(0.18, base);
  });
  const weightSum = rawWeights.reduce((a, b) => a + b, 0);
  const weights = rawWeights.map((w) => w / weightSum);

  // Overlap multiplier increases with difficulty & target cover (since union saturates at high cover)
  const targetFrac = jitteredTarget / 100;
  // Poisson overlap inversion: -ln(1 - p) estimates required sum-of-areas for union p
  const overlapFactor = Math.min(
    3.6,
    (-Math.log(Math.max(0.05, 1 - targetFrac)) / Math.max(0.05, targetFrac)) *
      (1 + (difficulty - 1) * 0.14),
  );

  // Bare patch noise field shared across species (gives realistic bare soil gaps at low/medium cover)
  const bareNoise = new ValueNoise2D(rootRng.fork(37));
  const bareThreshold =
    jitteredTarget < 35 ? 0.56 : jitteredTarget < 65 ? 0.46 : jitteredTarget < 82 ? 0.36 : 0.22;

  // Initial individual counts per species estimated from each prototype's typical footprint
  let counts = selectedPrototypes.map((id, i) => {
    const bp = PLANT_MORPHOLOGY_LIBRARY[id];
    const desiredSpeciesArea = targetFrac * overlapFactor * weights[i];
    const est = Math.round(desiredSpeciesArea / bp.approxFootprintM2);
    // Keep sensible floor & performance cap per species
    return Math.max(1, Math.min(85, est));
  });

  // Pre-generate large deterministic placement pools per species so adding/removing individuals
  // during calibration preserves spatial stability & exact seed reproducibility!
  const maxPoolPerSpecies = 110;
  const placementPools: SpatialPlantPlacement[][] = selectedPrototypes.map((id, idx) => {
    const bp = PLANT_MORPHOLOGY_LIBRARY[id];
    return generateClusteredPlacements(
      maxPoolPerSpecies,
      rootRng.fork(100 + idx * 31),
      bareNoise,
      bareThreshold,
      bp.clusterSpread,
      0.075,
    );
  });

  // Botanical inflorescence / fruit Easter egg (~55% of quadrats; occasional 2nd species in diverse plots)
  const bloomEggRng = rootRng.fork(83);
  const bloomSpeciesSet = new Set<number>();
  if (bloomEggRng.chance(0.55)) {
    const shuffledIndices = bloomEggRng.shuffle(selectedPrototypes.map((_, i) => i));
    bloomSpeciesSet.add(shuffledIndices[0]);
    if (selectedPrototypes.length >= 3 && bloomEggRng.chance(0.25)) {
      bloomSpeciesSet.add(shuffledIndices[1]);
    }
  }

  // Helper to build geometries for current `counts`
  const buildCohorts = (curCounts: number[]) =>
    selectedPrototypes.map((prototypeId, idx) => {
      const pool = placementPools[idx];
      const activePlacements = pool.slice(0, Math.min(curCounts[idx], pool.length));
      const { leafGeometry, stemGeometry } = buildSpeciesCohortGeometry(
        prototypeId,
        activePlacements,
        bloomSpeciesSet.has(idx)
          ? { enabled: true, seed: (seed ^ (0x51f15e + idx * 97)) >>> 0 }
          : undefined,
      );
      return {
        index: idx,
        code: `Plant ${LETTERS[idx]}`,
        prototypeId,
        speciesColorHex: SPECIES_COLOR_PALETTE[idx % SPECIES_COLOR_PALETTE.length],
        leafGeometry,
        stemGeometry,
        individualCount: activePlacements.length,
      };
    });

  const disposeCohorts = (
    cohorts: Array<{ leafGeometry: { dispose: () => void }; stemGeometry: { dispose: () => void } | null }>,
  ) => {
    for (const c of cohorts) {
      c.leafGeometry.dispose();
      c.stemGeometry?.dispose();
    }
  };

  // Iterative fast calibration using 256x256 GPU union probe (max 4 refinement steps)
  let cohorts = buildCohorts(counts);
  let iterations = 1;
  const maxIterations = 4;

  for (let step = 0; step < maxIterations; step++) {
    const probeUnion = engine.measureQuickUnionCover(cohorts, 256);
    const diff = jitteredTarget - probeUnion;

    if (Math.abs(diff) <= 4.2) break;
    // If already maxed out at pool cap or minimum 1 plant each, stop
    const atCap = counts.every((c, i) => c >= Math.min(95, placementPools[i].length));
    const atFloor = counts.every((c) => c <= 1);
    if ((diff > 0 && atCap) || (diff < 0 && atFloor)) break;

    // Multiplicative density ratio using Beer-Lambert saturation curve
    const curFrac = Math.max(0.015, Math.min(0.985, probeUnion / 100));
    const tgtFrac = Math.max(0.015, Math.min(0.97, jitteredTarget / 100));
    const curTau = -Math.log(1 - curFrac);
    const tgtTau = -Math.log(1 - tgtFrac);
    const rawRatio = tgtTau / Math.max(0.01, curTau);
    // Damped adjustment to avoid oscillation
    const ratio = Math.max(0.35, Math.min(2.6, 1 + (rawRatio - 1) * 0.85));

    const nextCounts = counts.map((c, i) => {
      const scaled = Math.round(c * ratio);
      const maxForSp = Math.min(95, placementPools[i].length);
      if (diff > 0 && scaled === c && c < maxForSp) return c + 1;
      if (diff < 0 && scaled === c && c > 1) return c - 1;
      return Math.max(1, Math.min(maxForSp, scaled));
    });

    const unchanged = nextCounts.every((v, i) => v === counts[i]);
    if (unchanged) break;

    disposeCohorts(cohorts);
    counts = nextCounts;
    cohorts = buildCohorts(counts);
    iterations++;
  }

  // Final high-precision 1024 x 1024 isolated per-species + union GPU calculation
  const analysis = engine.analyzeQuadrat(cohorts, 1024);

  // Render authentic 3D botanical morphology thumbnails from the actual procedural prototypes
  const speciesEntries: SpeciesRenderEntry[] = cohorts.map((c, idx) => ({
    ...c,
    thumbnailDataUrl: engine.renderSpeciesThumbnail(c.prototypeId, seed + 500 + idx * 97),
  }));

  return {
    seed,
    difficulty,
    sliderTargetCover,
    jitteredTargetCover: jitteredTarget,
    species: speciesEntries,
    analysis,
    calibrationIterations: iterations,
  };
}

export function disposeQuadratScene(scene: GeneratedQuadratScene | null): void {
  if (!scene) return;
  for (const sp of scene.species) {
    sp.leafGeometry.dispose();
    sp.stemGeometry?.dispose();
  }
}

export function createRandomSeed(): number {
  return Math.floor(100000 + Math.random() * 899999);
}
