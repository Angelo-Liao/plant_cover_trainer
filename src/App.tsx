import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Columns2, Grid3X3, Layers, Scan } from 'lucide-react';
import { AboutPage } from './components/AboutPage';
import { AnswerAnalysisView } from './components/AnswerAnalysisView';
import { CalibrationModal } from './components/CalibrationModal';
import { CanopyViewport } from './components/CanopyViewport';
import { QuadratViewport } from './components/QuadratViewport';
import { TopBar } from './components/TopBar';
import { TrainingPanel } from './components/TrainingPanel';
import { AmbientNatureAudioEngine } from './engine/ambientAudioEngine';
import {
  disposeCanopyScene,
  generateCanopyScene,
} from './engine/canopyGenerator';
import { SeededRNG } from './engine/prng';
import {
  createRandomSeed,
  disposeQuadratScene,
  generateHerbaceousScene,
} from './engine/sceneGenerator';
import { TRANSLATIONS } from './i18n/translations';
import { finishBootLoader, setBootProgress } from './utils/bootLoader';
import type {
  AnalysisViewMode,
  CanopyEstimateFeedback,
  DensityMode,
  DifficultyLevel,
  DisplayMode,
  GeneratedCanopyScene,
  GeneratedQuadratScene,
  Language,
  TrainingMode,
  UserEstimateFeedback,
} from './types/plant';

/**
 * Resolves the generation density target:
 * - 'target': uses the user's selected approximate slider value
 * - 'random': deterministically derives a wide-range blind density (10%–88%) from seed
 */
function resolveEffectiveTarget(
  mode: DensityMode,
  sliderTarget: number,
  seed: number,
): number {
  if (mode === 'target') return sliderTarget;
  return new SeededRNG((seed ^ 0x9e3779b9) >>> 0).int(10, 88);
}

export default function App() {
  const [language, setLanguage] = useState<Language>('zh-TW');
  const [trainingMode, setTrainingMode] = useState<TrainingMode>('herbaceous');
  const [aboutOpen, setAboutOpen] = useState<boolean>(false);

  // Shared difficulty/density controls per mode
  const [densityMode, setDensityMode] = useState<DensityMode>('random');
  const [herbDifficulty, setHerbDifficulty] = useState<DifficultyLevel>(2);
  const [herbTargetCover, setHerbTargetCover] = useState<number>(50);
  const [canopyDifficulty, setCanopyDifficulty] = useState<DifficultyLevel>(2);
  const [canopyTargetCover, setCanopyTargetCover] = useState<number>(60);

  const [displayMode, setDisplayMode] = useState<DisplayMode>('natural');
  const [breezeEnabled, setBreezeEnabled] = useState<boolean>(true);
  const [ambientSoundEnabled, setAmbientSoundEnabled] = useState<boolean>(false);

  const [sceneData, setSceneData] = useState<GeneratedQuadratScene | null>(null);
  const [canopyData, setCanopyData] = useState<GeneratedCanopyScene | null>(null);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [loadingProgress, setLoadingProgress] = useState<number>(0);
  const [loadingStage, setLoadingStage] = useState<string>('');

  // Estimation & review states per mode
  const [estimates, setEstimates] = useState<Record<number, number>>({});
  const [herbSubmitted, setHerbSubmitted] = useState<boolean>(false);
  const [canopyEstimate, setCanopyEstimate] = useState<number>(0);
  const [canopySubmitted, setCanopySubmitted] = useState<boolean>(false);

  const [analysisView, setAnalysisView] = useState<AnalysisViewMode>('scene3d');
  const [showGrid10x10, setShowGrid10x10] = useState<boolean>(true);
  const [isolatedSpeciesIndex, setIsolatedSpeciesIndex] = useState<number | null>(null);

  const [calibrationOpen, setCalibrationOpen] = useState<boolean>(false);

  const sceneRef = useRef<GeneratedQuadratScene | null>(null);
  const canopyRef = useRef<GeneratedCanopyScene | null>(null);
  const audioEngineRef = useRef<AmbientNatureAudioEngine | null>(null);
  const bootCompletedRef = useRef<boolean>(false);
  const genTokenRef = useRef<number>(0);
  const t = TRANSLATIONS[language];

  const activeDifficulty = trainingMode === 'canopy' ? canopyDifficulty : herbDifficulty;
  const activeTargetCover = trainingMode === 'canopy' ? canopyTargetCover : herbTargetCover;
  const isSubmitted = trainingMode === 'canopy' ? canopySubmitted : herbSubmitted;
  const hasActiveScene = trainingMode === 'canopy' ? Boolean(canopyData) : Boolean(sceneData);

  const generateNewHerbaceous = useCallback(
    (
      diff: DifficultyLevel,
      mode: DensityMode,
      sliderTarget: number,
      explicitSeed?: number,
    ) => {
      const token = ++genTokenRef.current;
      const isInitialBoot = !bootCompletedRef.current;
      if (isInitialBoot) {
        setBootProgress(80, '正在生成初始練習樣區…');
      } else {
        setIsGenerating(true);
        setLoadingProgress(24);
        setLoadingStage('herb');
      }

      const seed = explicitSeed ?? createRandomSeed();
      const effectiveTarget = resolveEffectiveTarget(mode, sliderTarget, seed);

      // Double rAF guarantees the progress card paints visibly before synchronous WebGL work runs
      requestAnimationFrame(() => {
        if (genTokenRef.current !== token) return;
        if (!isInitialBoot) setLoadingProgress(52);
        requestAnimationFrame(() => {
          if (genTokenRef.current !== token) return;
          try {
            const nextScene = generateHerbaceousScene(diff, effectiveTarget, seed);
            if (genTokenRef.current !== token) {
              disposeQuadratScene(nextScene);
              return;
            }
            const prev = sceneRef.current;
            sceneRef.current = nextScene;
            setSceneData(nextScene);

            const initialEstimates: Record<number, number> = {};
            for (const sp of nextScene.species) {
              initialEstimates[sp.index] = 0;
            }
            setEstimates(initialEstimates);
            setHerbSubmitted(false);
            setAnalysisView('scene3d');
            setIsolatedSpeciesIndex(null);

            if (prev) {
              requestAnimationFrame(() => disposeQuadratScene(prev));
            }
          } catch (err) {
            console.error('Failed to generate herbaceous scene:', err);
          } finally {
            if (isInitialBoot) {
              bootCompletedRef.current = true;
              finishBootLoader('準備完成');
              setIsGenerating(false);
            } else if (genTokenRef.current === token) {
              setLoadingProgress(100);
              setLoadingStage('ready');
              window.setTimeout(() => {
                if (genTokenRef.current === token) {
                  setIsGenerating(false);
                }
              }, 150);
            }
          }
        });
      });
    },
    [],
  );

  const generateNewCanopy = useCallback(
    (
      diff: DifficultyLevel,
      mode: DensityMode,
      sliderTarget: number,
      explicitSeed?: number,
    ) => {
      const token = ++genTokenRef.current;
      setIsGenerating(true);
      setLoadingProgress(18);
      setLoadingStage('canopy');

      const seed = explicitSeed ?? createRandomSeed();
      const effectiveTarget = resolveEffectiveTarget(mode, sliderTarget, seed);

      // Double rAF guarantees the botanical progress bar paints before synchronous 3D tree & texture work
      requestAnimationFrame(() => {
        if (genTokenRef.current !== token) return;
        setLoadingProgress(46);
        requestAnimationFrame(() => {
          if (genTokenRef.current !== token) return;
          try {
            const nextCanopy = generateCanopyScene(diff, effectiveTarget, seed);
            if (genTokenRef.current !== token) {
              disposeCanopyScene(nextCanopy);
              return;
            }
            const prev = canopyRef.current;
            canopyRef.current = nextCanopy;
            setCanopyData(nextCanopy);

            setCanopyEstimate(0);
            setCanopySubmitted(false);
            setAnalysisView('scene3d');

            if (prev) {
              requestAnimationFrame(() => disposeCanopyScene(prev));
            }
          } catch (err) {
            console.error('Failed to generate canopy scene:', err);
          } finally {
            if (genTokenRef.current === token) {
              setLoadingProgress(100);
              setLoadingStage('ready');
              window.setTimeout(() => {
                if (genTokenRef.current === token) {
                  setIsGenerating(false);
                }
              }, 160);
            }
          }
        });
      });
    },
    [],
  );

  // Generate initial blind-random practice quadrat immediately on load (zero-login instant start)
  useEffect(() => {
    audioEngineRef.current = new AmbientNatureAudioEngine();
    generateNewHerbaceous(2, 'random', 50, 284619);
    return () => {
      audioEngineRef.current?.dispose();
      audioEngineRef.current = null;
      disposeQuadratScene(sceneRef.current);
      sceneRef.current = null;
      disposeCanopyScene(canopyRef.current);
      canopyRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync procedural wind/foliage audio timbre with active mode, breeze state & cover density
  const activeFoliageDensity =
    trainingMode === 'canopy'
      ? (canopyData?.analysis.canopyCover ?? 55) / 100
      : (sceneData?.analysis.unionCover ?? 50) / 100;

  useEffect(() => {
    audioEngineRef.current?.updateSceneState({
      mode: trainingMode,
      breezeActive: breezeEnabled && !isSubmitted,
      foliageDensity: activeFoliageDensity,
    });
  }, [trainingMode, breezeEnabled, isSubmitted, activeFoliageDensity]);

  const handleToggleAmbientSound = () => {
    const next = !ambientSoundEnabled;
    setAmbientSoundEnabled(next);
    if (!audioEngineRef.current) {
      audioEngineRef.current = new AmbientNatureAudioEngine();
    }
    audioEngineRef.current.updateSceneState({
      mode: trainingMode,
      breezeActive: breezeEnabled && !isSubmitted,
      foliageDensity: activeFoliageDensity,
    });
    void audioEngineRef.current.setEnabled(next);
  };

  const handleTrainingModeChange = (nextMode: TrainingMode) => {
    setAboutOpen(false);
    if (nextMode === trainingMode) return;
    setTrainingMode(nextMode);
    setAnalysisView('scene3d');
    setIsolatedSpeciesIndex(null);

    if (nextMode === 'canopy' && !canopyRef.current) {
      generateNewCanopy(canopyDifficulty, densityMode, canopyTargetCover, 519307);
    } else if (nextMode === 'herbaceous' && !sceneRef.current) {
      generateNewHerbaceous(herbDifficulty, densityMode, herbTargetCover, 284619);
    }
  };

  const handleDifficultyChange = (nextDiff: DifficultyLevel) => {
    if (trainingMode === 'canopy') {
      setCanopyDifficulty(nextDiff);
      generateNewCanopy(nextDiff, densityMode, canopyTargetCover);
    } else {
      setHerbDifficulty(nextDiff);
      generateNewHerbaceous(nextDiff, densityMode, herbTargetCover);
    }
  };

  const handleDensityModeChange = (nextMode: DensityMode) => {
    if (nextMode === densityMode) return;
    setDensityMode(nextMode);
    if (trainingMode === 'canopy') {
      generateNewCanopy(canopyDifficulty, nextMode, canopyTargetCover);
    } else {
      generateNewHerbaceous(herbDifficulty, nextMode, herbTargetCover);
    }
  };

  const handleSliderTargetChange = (nextVal: number) => {
    if (trainingMode === 'canopy') {
      setCanopyTargetCover(nextVal);
    } else {
      setHerbTargetCover(nextVal);
    }
  };

  // Debounced auto-regeneration when user stops dragging Herbaceous target coverage slider
  const firstHerbSliderRender = useRef(true);
  useEffect(() => {
    if (firstHerbSliderRender.current) {
      firstHerbSliderRender.current = false;
      return;
    }
    if (densityMode !== 'target') return;
    const timer = window.setTimeout(() => {
      generateNewHerbaceous(herbDifficulty, 'target', herbTargetCover);
    }, 260);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [herbTargetCover]);

  // Debounced auto-regeneration when user stops dragging Canopy target occlusion slider
  const firstCanopySliderRender = useRef(true);
  useEffect(() => {
    if (firstCanopySliderRender.current) {
      firstCanopySliderRender.current = false;
      return;
    }
    if (densityMode !== 'target') return;
    const timer = window.setTimeout(() => {
      generateNewCanopy(canopyDifficulty, 'target', canopyTargetCover);
    }, 280);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canopyTargetCover]);

  const handleEstimateChange = (speciesIndex: number, value: number) => {
    setEstimates((prev) => ({ ...prev, [speciesIndex]: value }));
  };

  const feedback: UserEstimateFeedback[] = useMemo(() => {
    if (!sceneData || !herbSubmitted) return [];
    return sceneData.analysis.speciesMetrics.map((m) => {
      const est = estimates[m.speciesIndex] ?? 0;
      const bias = est - m.actualCover;
      const absError = Math.abs(bias);
      const verdict: UserEstimateFeedback['verdict'] =
        absError <= 2.0 ? 'accurate' : bias > 0 ? 'over' : 'under';
      return {
        speciesIndex: m.speciesIndex,
        code: m.code,
        prototypeId: m.prototypeId,
        speciesColorHex: m.speciesColorHex,
        estimated: est,
        actual: m.actualCover,
        bias,
        absError,
        verdict,
      };
    });
  }, [sceneData, herbSubmitted, estimates]);

  const canopyFeedback: CanopyEstimateFeedback | null = useMemo(() => {
    if (!canopyData || !canopySubmitted) return null;
    const actual = canopyData.analysis.canopyCover;
    const bias = canopyEstimate - actual;
    const absError = Math.abs(bias);
    const verdict: CanopyEstimateFeedback['verdict'] =
      absError <= 2.0 ? 'accurate' : bias > 0 ? 'over' : 'under';
    return {
      estimated: canopyEstimate,
      actual,
      bias,
      absError,
      verdict,
    };
  }, [canopyData, canopySubmitted, canopyEstimate]);

  const handleSubmit = () => {
    if (trainingMode === 'canopy') {
      if (!canopyData) return;
      setCanopySubmitted(true);
      setShowGrid10x10(true);
    } else {
      if (!sceneData) return;
      setHerbSubmitted(true);
      setShowGrid10x10(true);
    }
  };

  const handleNextQuestion = () => {
    if (trainingMode === 'canopy') {
      generateNewCanopy(canopyDifficulty, densityMode, canopyTargetCover);
    } else {
      generateNewHerbaceous(herbDifficulty, densityMode, herbTargetCover);
    }
  };

  const handleRegenerate = (customSeed?: number) => {
    if (trainingMode === 'canopy') {
      generateNewCanopy(canopyDifficulty, densityMode, canopyTargetCover, customSeed);
    } else {
      generateNewHerbaceous(herbDifficulty, densityMode, herbTargetCover, customSeed);
    }
  };

  const isolatedMetric =
    trainingMode === 'herbaceous' && sceneData && isolatedSpeciesIndex !== null
      ? sceneData.analysis.speciesMetrics.find(
          (m) => m.speciesIndex === isolatedSpeciesIndex,
        ) ?? null
      : null;

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#F5F4EF] text-[#1C2420]">
      <TopBar
        language={language}
        trainingMode={trainingMode}
        aboutOpen={aboutOpen}
        ambientSoundEnabled={ambientSoundEnabled}
        onTrainingModeChange={handleTrainingModeChange}
        onToggleAbout={() => setAboutOpen((v) => !v)}
        onToggleAmbientSound={handleToggleAmbientSound}
        onToggleLanguage={() => setLanguage((l) => (l === 'zh-TW' ? 'en' : 'zh-TW'))}
        t={t}
      />

      {/* Main Split Workspace + Dedicated About Page Overlay (keeps WebGL context alive) */}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <main className="flex min-h-0 flex-1 flex-col lg:flex-row">
          {/* Left/Top Visual Stage */}
          <div className="relative flex min-h-[52vh] flex-1 flex-col lg:min-h-0">
            {/* Answer Review Analysis Toolbar */}
            {isSubmitted && hasActiveScene && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E0DDD4] bg-[#FAF9F6] px-4 py-2">
                <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#ECEAE2] p-0.5">
                  {(
                    [
                      [
                        'scene3d',
                        trainingMode === 'canopy' ? t.view3DCanopy : t.view3DScene,
                        Box,
                      ],
                      ['sideBySide', t.viewSideBySide, Columns2],
                      ['binaryMask', t.viewBinaryMask, Scan],
                      ['colorOverlay', t.viewColorOverlay, Layers],
                    ] as const
                  ).map(([mode, label, Icon]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setAnalysisView(mode)}
                      className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        analysisView === mode
                          ? 'bg-white text-[#1C2420] shadow-xs'
                          : 'text-[#4D5952] hover:text-[#1C2420]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Species isolation selector (Herbaceous Mode only) */}
                  {trainingMode === 'herbaceous' && sceneData && sceneData.species.length > 1 && (
                    <div className="flex items-center gap-1 rounded-lg bg-[#ECEAE2] p-0.5">
                      <button
                        type="button"
                        onClick={() => setIsolatedSpeciesIndex(null)}
                        className={`rounded-md px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                          isolatedSpeciesIndex === null
                            ? 'bg-white text-[#1C2420] shadow-xs'
                            : 'text-[#5D6962] hover:text-[#1C2420]'
                        }`}
                      >
                        {t.allSpeciesOption}
                      </button>
                      {sceneData.species.map((sp) => (
                        <button
                          key={sp.index}
                          type="button"
                          onClick={() =>
                            setIsolatedSpeciesIndex(
                              isolatedSpeciesIndex === sp.index ? null : sp.index,
                            )
                          }
                          className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                            isolatedSpeciesIndex === sp.index
                              ? 'bg-white text-[#1C2420] shadow-xs'
                              : 'text-[#5D6962] hover:text-[#1C2420]'
                          }`}
                        >
                          <span
                            className="h-2 w-2 rounded-xs"
                            style={{ backgroundColor: sp.speciesColorHex }}
                          />
                          {sp.code.replace('Plant ', '')}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* 10x10 1% Equal-Area Grid Toggle */}
                  <button
                    type="button"
                    onClick={() => setShowGrid10x10((v) => !v)}
                    className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      showGrid10x10
                        ? 'border-[#2D6A4F] bg-[#2D6A4F] text-white'
                        : 'border-[#E0DDD4] bg-white text-[#4D5952] hover:text-[#1C2420]'
                    }`}
                  >
                    <Grid3X3 className="h-3.5 w-3.5" />
                    {t.gridOverlayToggle}
                  </button>
                </div>
              </div>
            )}

            {/* Solo Species Banner when isolating a single species during herbaceous review */}
            {isSubmitted && isolatedMetric && (
              <div className="flex items-center justify-between border-b border-[#E0DDD4] bg-[#2D6A4F]/8 px-4 py-1.5 text-xs text-[#1C2420]">
                <div className="flex items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 rounded-xs"
                    style={{ backgroundColor: isolatedMetric.speciesColorHex }}
                  />
                  <span className="font-medium">
                    {t.soloActiveNotice(
                      isolatedMetric.code,
                      isolatedMetric.actualCover.toFixed(1),
                    )}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsolatedSpeciesIndex(null)}
                  className="text-xs font-semibold text-[#2D6A4F] hover:underline cursor-pointer"
                >
                  {t.allSpeciesOption}
                </button>
              </div>
            )}

            {/* Active 3D Viewport + 2D Analysis */}
            <div className="relative flex-1 overflow-hidden">
              <div
                className={`h-full w-full ${
                  isSubmitted && analysisView !== 'scene3d' ? 'hidden' : 'block'
                }`}
              >
                {trainingMode === 'herbaceous' ? (
                  <QuadratViewport
                    sceneData={sceneData}
                    displayMode={displayMode}
                    onDisplayModeChange={setDisplayMode}
                    breezeEnabled={breezeEnabled}
                    onBreezeToggle={() => setBreezeEnabled((v) => !v)}
                    isSubmitted={herbSubmitted}
                    showGrid10x10={showGrid10x10}
                    onToggleGrid10x10={() => setShowGrid10x10((v) => !v)}
                    isolatedSpeciesIndex={isolatedSpeciesIndex}
                    t={t}
                  />
                ) : (
                  <CanopyViewport
                    sceneData={canopyData}
                    displayMode={displayMode}
                    onDisplayModeChange={setDisplayMode}
                    breezeEnabled={breezeEnabled}
                    onBreezeToggle={() => setBreezeEnabled((v) => !v)}
                    isSubmitted={canopySubmitted}
                    showGrid10x10={showGrid10x10}
                    onToggleGrid10x10={() => setShowGrid10x10((v) => !v)}
                    t={t}
                  />
                )}
              </div>

              {isSubmitted && hasActiveScene && analysisView !== 'scene3d' && (
                <AnswerAnalysisView
                  trainingMode={trainingMode}
                  sceneData={sceneData}
                  canopyData={canopyData}
                  analysisView={analysisView}
                  displayMode={displayMode}
                  showGrid10x10={showGrid10x10}
                  isolatedSpeciesIndex={isolatedSpeciesIndex}
                  t={t}
                />
              )}

              {/* Frosted botanical loading veil with progress bar & percentage during scene generation */}
              {isGenerating && (
                <div
                  role="status"
                  aria-live="polite"
                  className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-[#F5F4EF]/60 backdrop-blur-[3px]"
                >
                  <div className="w-[272px] rounded-2xl border border-white/80 bg-white/86 px-5 py-4 shadow-[0_12px_32px_-8px_rgba(18,32,24,0.18),inset_0_1px_0_rgba(255,255,255,0.95)] ring-1 ring-[#1C2420]/[0.06] backdrop-blur-xl">
                    <div className="flex items-center gap-3.5">
                      <div className="relative flex h-11 w-11 shrink-0 items-center justify-center" aria-hidden="true">
                        <svg width="44" height="44" viewBox="0 0 48 48" fill="none">
                          <rect x="4" y="4" width="40" height="40" rx="9" stroke="#E0DDD4" strokeWidth="1.5" />
                          <circle cx="24" cy="24" r="14" stroke="#E8E5DC" strokeWidth="1.5" />
                          <path
                            className="animate-botanical-ring"
                            d="M24 10 A14 14 0 0 1 38 24"
                            stroke="#2D6A4F"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                          />
                          <g className="animate-botanical-leaf">
                            <path
                              d="M24 31 C24 24 28 19 32 17 C31 22 28 28 24 31 Z"
                              fill="#2D6A4F"
                              fillOpacity="0.9"
                            />
                            <path
                              d="M24 31 C24 26 21 22 17 20 C18 24 20 28 24 31 Z"
                              fill="#529972"
                              fillOpacity="0.85"
                            />
                          </g>
                        </svg>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="truncate text-xs font-semibold text-[#1C2420]">
                            {loadingStage === 'ready'
                              ? t.generatingReady
                              : loadingStage === 'canopy'
                                ? t.generatingCanopy
                                : t.generatingScene}
                          </span>
                          <span className="font-mono-tabular shrink-0 text-xs font-semibold text-[#2D6A4F]">
                            {loadingProgress}%
                          </span>
                        </div>
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#E0DDD4]">
                          <div
                            className="h-full w-full origin-left rounded-full bg-[#2D6A4F] transition-transform duration-200 ease-out"
                            style={{ transform: `scaleX(${Math.max(0.06, loadingProgress / 100)})` }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right/Bottom Field-Notebook Deck */}
          <TrainingPanel
            trainingMode={trainingMode}
            sceneData={sceneData}
            canopyData={canopyData}
            isGenerating={isGenerating}
            difficulty={activeDifficulty}
            onDifficultyChange={handleDifficultyChange}
            densityMode={densityMode}
            onDensityModeChange={handleDensityModeChange}
            sliderTargetCover={activeTargetCover}
            onSliderTargetChange={handleSliderTargetChange}
            onRegenerate={handleRegenerate}
            estimates={estimates}
            onEstimateChange={handleEstimateChange}
            canopyEstimate={canopyEstimate}
            onCanopyEstimateChange={setCanopyEstimate}
            isSubmitted={isSubmitted}
            feedback={feedback}
            canopyFeedback={canopyFeedback}
            onSubmit={handleSubmit}
            onNextQuestion={handleNextQuestion}
            isolatedSpeciesIndex={isolatedSpeciesIndex}
            onIsolateSpecies={setIsolatedSpeciesIndex}
            t={t}
          />
        </main>

        {/* Dedicated About This Website Page */}
        {aboutOpen && (
          <div className="absolute inset-0 z-30 flex flex-col bg-[#F5F4EF]">
            <AboutPage
              onBack={() => setAboutOpen(false)}
              onOpenCalibration={() => setCalibrationOpen(true)}
              t={t}
            />
          </div>
        )}
      </div>

      {/* Modals */}
      <CalibrationModal
        open={calibrationOpen}
        onClose={() => setCalibrationOpen(false)}
        trainingMode={trainingMode}
        sceneData={sceneData}
        canopyData={canopyData}
        t={t}
      />
    </div>
  );
}

