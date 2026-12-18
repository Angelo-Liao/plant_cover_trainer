import type * as THREE from 'three';

export type Language = 'zh-TW' | 'en';

export type TrainingMode = 'herbaceous' | 'canopy';

export type DensityMode = 'target' | 'random';

export type DifficultyLevel = 1 | 2 | 3 | 4;

export type DisplayMode = 'natural' | 'silhouette' | 'speciesColor';

export type CameraPreset = 'oblique' | 'topDown' | 'lowAngle' | 'reset';

export type AnalysisViewMode =
  | 'scene3d'
  | 'sideBySide'
  | 'binaryMask'
  | 'colorOverlay';

export type LeafShapeType =
  | 'linear'
  | 'lanceolate'
  | 'ovate'
  | 'elliptic'
  | 'cordate'
  | 'palmateLobed'
  | 'pinnateLobed';

export type LeafMarginType =
  | 'entire'
  | 'serrate'
  | 'undulate'
  | 'deepLobed'
  | 'irregular';

export type LeafCompositionType =
  | 'simple'
  | 'trifoliate'
  | 'pinnateCompound'
  | 'palmateCompound';

export type PhyllotaxisType = 'alternate' | 'opposite' | 'whorled' | 'basal';

export type GrowthHabitType =
  | 'erect'
  | 'tufted'
  | 'prostrate'
  | 'rosette'
  | 'branching';

export type PlantPrototypeId =
  | 'graminoid'
  | 'smallBroadleaf'
  | 'largeBroadleaf'
  | 'prostrateCreeper'
  | 'palmateLobed'
  | 'pinnateLobed'
  | 'pinnateCompound'
  | 'basalRosette';

export type CanopyFoliageType =
  | 'broadleaf'
  | 'oak'
  | 'palmate'
  | 'pinnate'
  | 'conifer';

export interface PlantPrototypeBlueprint {
  id: PlantPrototypeId;
  leafShape: LeafShapeType;
  margin: LeafMarginType;
  composition: LeafCompositionType;
  phyllotaxis: PhyllotaxisType;
  growthHabit: GrowthHabitType;
  /** Vertical stratum: 0 = ground-hugging, 1 = mid-herb, 2 = tall herb */
  stratum: 0 | 1 | 2;
  /** Approximate typical single-individual horizontal footprint (m^2) for initial density estimation */
  approxFootprintM2: number;
  /** Natural foliage hue range (HSL) */
  baseColorHex: string;
  tipColorHex: string;
  stemColorHex: string;
  roughness: number;
  /** Characteristic individual variation ranges (in meters / radians / counts) */
  heightRange: [number, number];
  leafLengthRange: [number, number];
  leafWidthRange: [number, number];
  leafCountRange: [number, number];
  archCurvatureRange: [number, number];
  twistRange: [number, number];
  tiltAngleRange: [number, number];
  windFlexibility: number;
  clusterRadius: number;
  clusterSpread: number;
}

export interface SpeciesRenderEntry {
  /** Stable slot index 0..4 */
  index: number;
  /** Display label e.g. 'Plant A' */
  code: string;
  prototypeId: PlantPrototypeId;
  /** Okabe-Ito colorblind-friendly distinct species color hex */
  speciesColorHex: string;
  /** Merged leaf BufferGeometry in world quadrat coordinates (m) */
  leafGeometry: THREE.BufferGeometry;
  /** Merged stem/petiole BufferGeometry in world quadrat coordinates (m) */
  stemGeometry: THREE.BufferGeometry | null;
  /** Number of distinct individual plants generated for this species */
  individualCount: number;
  /** Data URL of real 3D offscreen-rendered botanical morphology thumbnail */
  thumbnailDataUrl: string;
}

export interface SpeciesCoverageMetric {
  speciesIndex: number;
  code: string;
  prototypeId: PlantPrototypeId;
  speciesColorHex: string;
  /** Exact orthographic ground projection coverage (%) inside 1x1 m quadrat */
  actualCover: number;
  /** Pixel count inside quadrat */
  coveredPixels: number;
  /** Binary black/white mask data URL (512x512) for visualization */
  binaryMaskUrl: string;
  /** Tinted species overlay data URL (512x512 transparent bg) */
  tintedMaskUrl: string;
}

export interface CoverageAnalysisResult {
  resolution: number;
  totalPixels: number;
  /** Union ground cover across all species (%) */
  unionCover: number;
  unionPixels: number;
  /** Sum of individual absolute covers (can exceed 100%) */
  sumOfSpeciesCover: number;
  speciesMetrics: SpeciesCoverageMetric[];
  /** Top-down orthographic natural render data URL (512x512) */
  orthoNaturalUrl: string;
  /** Top-down orthographic silhouette render data URL (512x512) */
  orthoSilhouetteUrl: string;
  /** Top-down orthographic species-color composite render data URL (512x512) */
  orthoSpeciesColorUrl: string;
  /** Union binary mask data URL (512x512) */
  unionBinaryMaskUrl: string;
  /** Semi-transparent multi-species colored overlay over ortho natural (512x512) */
  compositeOverlayUrl: string;
  /** Total GPU readback & counting duration in ms */
  computeTimeMs: number;
}

export interface GeneratedQuadratScene {
  seed: number;
  difficulty: DifficultyLevel;
  sliderTargetCover: number;
  /** Target cover after anti-gaming random jitter */
  jitteredTargetCover: number;
  species: SpeciesRenderEntry[];
  analysis: CoverageAnalysisResult;
  calibrationIterations: number;
}

/** Single canopy tree / crown stratum geometry group for Forest Canopy Mode */
export interface CanopyTreeEntry {
  index: number;
  /** Stratum: 0 = sub-canopy, 1 = main canopy, 2 = emergent */
  stratum: 0 | 1 | 2;
  foliageType: CanopyFoliageType;
  /** Distinct color for Stratum / Tree Color Mode */
  treeColorHex: string;
  /** Merged woody trunk, boughs, and twigs BufferGeometry */
  woodGeometry: THREE.BufferGeometry;
  /** Merged individual leaves BufferGeometry */
  leafGeometry: THREE.BufferGeometry;
  /** Crown height in meters */
  crownHeightM: number;
}

export interface CanopyAnalysisResult {
  width: number;
  height: number;
  totalPixels: number;
  /** Total occluded sky percentage (branches + leaves, strictly excluding sky gaps) */
  canopyCover: number;
  occludedPixels: number;
  /** Open sky gap percentage (100 - canopyCover) */
  skyGapPercent: number;
  /** Woody branch/trunk-only occlusion percentage (diagnostic insight) */
  woodOnlyCover: number;
  /** Exact upward perspective visual snapshots (512x384, 4:3) */
  zenithNaturalUrl: string;
  zenithSilhouetteUrl: string;
  zenithColorUrl: string;
  /** Crisp binary sky-vs-foliage mask (512x384) */
  binaryMaskUrl: string;
  /** Semi-transparent canopy highlight overlay (512x384) */
  overlayMaskUrl: string;
  computeTimeMs: number;
}

export interface GeneratedCanopyScene {
  seed: number;
  difficulty: DifficultyLevel;
  sliderTargetCover: number;
  jitteredTargetCover: number;
  /** Fixed vertical FOV in degrees shared identically by viewer & GPU analyzer */
  fovDeg: number;
  /** Fixed viewport aspect ratio (4/3) shared identically by viewer & GPU analyzer */
  aspect: number;
  trees: CanopyTreeEntry[];
  analysis: CanopyAnalysisResult;
  calibrationIterations: number;
}

export interface UserEstimateFeedback {
  speciesIndex: number;
  code: string;
  prototypeId: PlantPrototypeId;
  speciesColorHex: string;
  estimated: number;
  actual: number;
  /** Signed bias: estimated - actual (pp) */
  bias: number;
  /** Absolute error: |estimated - actual| (pp) */
  absError: number;
  verdict: 'accurate' | 'over' | 'under';
}

export interface CanopyEstimateFeedback {
  estimated: number;
  actual: number;
  bias: number;
  absError: number;
  verdict: 'accurate' | 'over' | 'under';
}

export interface CalibrationBenchmarkResult {
  id: string;
  expectedCover: number;
  measuredCover: number;
  errorPp: number;
  tolerancePp: number;
  passed: boolean;
  extraNote?: string;
}

export interface ResolutionConvergenceRow {
  resolutionLabel: string;
  resolution: number;
  unionCover: number;
  deltaFromMaxPp: number;
  speciesCovers: number[];
  computeTimeMs: number;
}
