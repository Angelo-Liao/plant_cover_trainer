import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Columns2, Grid3X3, Layers, Scan } from 'lucide-react';
import { AboutPage } from './components/AboutPage';
import { AnswerAnalysisView } from './components/AnswerAnalysisView';
import { CalibrationModal } from './components/CalibrationModal';
import { CanopyViewport } from './components/CanopyViewport';
import { QuadratViewport } from './components/QuadratViewport';
import { TopBar } from './components/TopBar';
import { TrainingPanel } from './components/TrainingPanel';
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

  const [sceneData, setSceneData] = useState<GeneratedQuadratScene | null>(null);
  const [canopyData, setCanopyData] = useState<GeneratedCanopyScene | null>(null);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);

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
      setIsGenerating(true);
      const seed = explicitSeed ?? createRandomSeed();
      const effectiveTarget = resolveEffectiveTarget(mode, sliderTarget, seed);

      requestAnimationFrame(() => {
        const nextScene = generateHerbaceousScene(diff, effectiveTarget, seed);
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
        setIsGenerating(false);

        if (prev) {
          requestAnimationFrame(() => disposeQuadratScene(prev));
        }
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
      setIsGenerating(true);
      const seed = explicitSeed ?? createRandomSeed();
      const effectiveTarget = resolveEffectiveTarget(mode, sliderTarget, seed);

      requestAnimationFrame(() => {
        const nextCanopy = generateCanopyScene(diff, effectiveTarget, seed);
        const prev = canopyRef.current;
        canopyRef.current = nextCanopy;
        setCanopyData(nextCanopy);

        setCanopyEstimate(0);
        setCanopySubmitted(false);
        setAnalysisView('scene3d');
        setIsGenerating(false);

        if (prev) {
          requestAnimationFrame(() => disposeCanopyScene(prev));
        }
      });
    },
    [],
  );

  // Generate initial blind-random practice quadrat immediately on load (zero-login instant start)
  useEffect(() => {
    generateNewHerbaceous(2, 'random', 50, 284619);
    return () => {
      disposeQuadratScene(sceneRef.current);
      sceneRef.current = null;
      disposeCanopyScene(canopyRef.current);
      canopyRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
        onTrainingModeChange={handleTrainingModeChange}
        onToggleAbout={() => setAboutOpen((v) => !v)}
        onToggleLanguage={() => setLanguage((l) => (l === 'zh-TW' ? 'en' : 'zh-TW'))}
        onOpenCalibration={() => setCalibrationOpen(true)}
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

              {/* Subtle loading veil during scene generation */}
              {isGenerating && (
                <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-[#F5F4EF]/65">
                  <div className="rounded-lg border border-[#D8D4C9] bg-white px-4 py-2.5 text-sm font-medium text-[#1C2420] shadow-sm">
                    {trainingMode === 'canopy' ? t.generatingCanopy : t.generatingScene}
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

