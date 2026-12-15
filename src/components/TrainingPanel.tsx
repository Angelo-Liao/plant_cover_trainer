import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  Eye,
  HelpCircle,
  Info,
  RefreshCw,
} from 'lucide-react';
import type { TranslationDictionary } from '../i18n/translations';
import type {
  CanopyEstimateFeedback,
  DifficultyLevel,
  GeneratedCanopyScene,
  GeneratedQuadratScene,
  TrainingMode,
  UserEstimateFeedback,
} from '../types/plant';

interface TrainingPanelProps {
  trainingMode: TrainingMode;
  sceneData: GeneratedQuadratScene | null;
  canopyData: GeneratedCanopyScene | null;
  isGenerating: boolean;
  difficulty: DifficultyLevel;
  onDifficultyChange: (d: DifficultyLevel) => void;
  sliderTargetCover: number;
  onSliderTargetChange: (v: number) => void;
  onRegenerate: (customSeed?: number) => void;
  estimates: Record<number, number>;
  onEstimateChange: (speciesIndex: number, value: number) => void;
  canopyEstimate: number;
  onCanopyEstimateChange: (value: number) => void;
  isSubmitted: boolean;
  feedback: UserEstimateFeedback[];
  canopyFeedback: CanopyEstimateFeedback | null;
  onSubmit: () => void;
  onNextQuestion: () => void;
  isolatedSpeciesIndex: number | null;
  onIsolateSpecies: (index: number | null) => void;
  t: TranslationDictionary;
}

const SLIDER_TICKS = [0, 25, 50, 75, 100] as const;

/**
 * Smooth continuous error-magnitude color scale:
 * Small error (0–2 pp) = botanical green -> moderate (6 pp) = warm amber -> large (12–22+ pp) = vivid to deep red.
 */
function getErrorColor(absErrorPp: number): string {
  const stops: Array<{ pp: number; rgb: [number, number, number] }> = [
    { pp: 0, rgb: [21, 128, 61] },    // #15803D deep emerald green
    { pp: 2, rgb: [31, 122, 92] },    // #1F7A5C botanical accurate green
    { pp: 6, rgb: [180, 83, 9] },     // #B45309 warm ochre amber
    { pp: 12, rgb: [220, 38, 38] },   // #DC2626 vivid crimson red
    { pp: 22, rgb: [153, 27, 27] },   // #991B1B deep crimson red
  ];

  const v = Math.max(0, absErrorPp);
  if (v >= stops[stops.length - 1].pp) {
    const [r, g, b] = stops[stops.length - 1].rgb;
    return `rgb(${r}, ${g}, ${b})`;
  }

  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (v >= a.pp && v <= b.pp) {
      const f = (v - a.pp) / (b.pp - a.pp);
      const r = Math.round(a.rgb[0] + (b.rgb[0] - a.rgb[0]) * f);
      const g = Math.round(a.rgb[1] + (b.rgb[1] - a.rgb[1]) * f);
      const bl = Math.round(a.rgb[2] + (b.rgb[2] - a.rgb[2]) * f);
      return `rgb(${r}, ${g}, ${bl})`;
    }
  }
  return 'rgb(21, 128, 61)';
}

const PpHelpTooltip: React.FC<{ t: TranslationDictionary }> = ({ t }) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; placeAbove: boolean }>({
    top: 0,
    left: 0,
    placeAbove: false,
  });
  const btnRef = useRef<HTMLButtonElement | null>(null);

  const updatePosition = () => {
    const el = btnRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const tooltipW = 264;
    const margin = 12;
    const left = Math.max(
      margin,
      Math.min(window.innerWidth - tooltipW - margin, rect.right - tooltipW + 10),
    );
    const placeAbove = rect.bottom + 170 > window.innerHeight;
    const top = placeAbove ? rect.top - 8 : rect.bottom + 8;
    setCoords({ top, left, placeAbove });
  };

  const handleOpen = () => {
    updatePosition();
    setOpen(true);
  };

  return (
    <span className="relative inline-flex items-center align-middle">
      <button
        ref={btnRef}
        type="button"
        aria-label={t.ppTooltipTitle}
        onMouseEnter={handleOpen}
        onMouseLeave={() => setOpen(false)}
        onFocus={handleOpen}
        onBlur={() => setOpen(false)}
        onClick={(e) => {
          e.stopPropagation();
          if (open) {
            setOpen(false);
          } else {
            handleOpen();
          }
        }}
        className="ml-1 inline-flex h-4 w-4 items-center justify-center rounded-full text-[#707C75] transition-colors hover:bg-[#ECEAE2] hover:text-[#1C2420] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2D6A4F] cursor-help"
      >
        <HelpCircle className="h-3.5 w-3.5" />
      </button>

      {open && (
        <div
          role="tooltip"
          style={{
            position: 'fixed',
            top: coords.top,
            left: coords.left,
            transform: coords.placeAbove ? 'translateY(-100%)' : 'none',
            width: 264,
          }}
          className="pointer-events-none z-50 rounded-lg border border-[#D4D0C5] bg-white p-3 text-left shadow-lg"
        >
          <div className="text-xs font-semibold text-[#1C2420]">{t.ppTooltipTitle}</div>
          <p className="mt-1 text-[11px] leading-relaxed text-[#4D5952]">
            {t.ppTooltipBody}
          </p>
          <p className="mt-1.5 border-t border-[#ECEAE2] pt-1.5 text-[11px] leading-relaxed text-[#5D6962]">
            {t.ppTooltipExample}
          </p>
        </div>
      )}
    </span>
  );
};

export const TrainingPanel: React.FC<TrainingPanelProps> = ({
  trainingMode,
  sceneData,
  canopyData,
  isGenerating,
  difficulty,
  onDifficultyChange,
  sliderTargetCover,
  onSliderTargetChange,
  onRegenerate,
  estimates,
  onEstimateChange,
  canopyEstimate,
  onCanopyEstimateChange,
  isSubmitted,
  feedback,
  canopyFeedback,
  onSubmit,
  onNextQuestion,
  isolatedSpeciesIndex,
  onIsolateSpecies,
  t,
}) => {
  const activeSeed = trainingMode === 'canopy' ? canopyData?.seed : sceneData?.seed;
  const [seedInput, setSeedInput] = useState<string>(
    activeSeed !== undefined ? String(activeSeed) : '',
  );

  useEffect(() => {
    if (activeSeed !== undefined) {
      setSeedInput(String(activeSeed));
    }
  }, [activeSeed]);

  const handleSeedSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseInt(seedInput.trim(), 10);
    if (!Number.isNaN(parsed) && parsed > 0) {
      onRegenerate(parsed);
    }
  };

  const sumEstimates = sceneData
    ? sceneData.species.reduce((acc, sp) => acc + (estimates[sp.index] ?? 0), 0)
    : 0;

  const meanAbsError =
    feedback.length > 0
      ? feedback.reduce((acc, f) => acc + f.absError, 0) / feedback.length
      : 0;

  const hasActiveScene = trainingMode === 'canopy' ? Boolean(canopyData) : Boolean(sceneData);

  // Present canopy strata summary in Canopy Mode
  const canopyStrataPresence = canopyData
    ? {
        sub: canopyData.trees.some((tr) => tr.stratum === 0),
        mid: canopyData.trees.some((tr) => tr.stratum === 1),
        high: canopyData.trees.some((tr) => tr.stratum === 2),
      }
    : null;

  return (
    <aside className="flex h-full w-full flex-col border-t border-[#E0DDD4] bg-white lg:w-[400px] lg:shrink-0 lg:border-t-0 lg:border-l xl:w-[420px]">
      {/* Scrollable field notebook body */}
      <div className="field-scroll flex-1 overflow-y-auto px-5 py-4">
        {/* Section 1: Setup (Difficulty, Target Cover Slider, Seed) */}
        <section className="pb-4 border-b border-[#ECEAE2]">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-[#4D5952]">
              {trainingMode === 'canopy' ? t.canopySettings : t.sceneSettings}
            </h2>
            <button
              type="button"
              onClick={() => onRegenerate()}
              disabled={isGenerating}
              className="flex items-center gap-1 text-xs font-medium text-[#2D6A4F] transition-colors hover:text-[#1D4734] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isGenerating ? 'animate-spin' : ''}`} />
              {t.regenerateScene}
            </button>
          </div>

          {/* Difficulty L1-L4 */}
          <div className="mt-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-[#1C2420] shrink-0">{t.difficulty}</span>
              <span className="text-[11px] text-[#68756E] text-right truncate">
                {trainingMode === 'canopy'
                  ? t.canopyLevelDesc[difficulty]
                  : t.levelDesc[difficulty]}
              </span>
            </div>
            <div className="mt-1.5 grid grid-cols-4 gap-1 rounded-lg bg-[#F2F0E9] p-1">
              {([1, 2, 3, 4] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => onDifficultyChange(lvl)}
                  disabled={isGenerating}
                  className={`rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    difficulty === lvl
                      ? 'bg-white text-[#1C2420] shadow-xs'
                      : 'text-[#5A665F] hover:text-[#1C2420]'
                  }`}
                >
                  {t.levelShort(lvl)}
                </button>
              ))}
            </div>
          </div>

          {/* Target Coverage Slider (0 - 25 - 50 - 75 - 100%) */}
          <div className="mt-4">
            <div className="flex items-baseline justify-between">
              <label htmlFor="target-cover-slider" className="text-xs font-medium text-[#1C2420]">
                {trainingMode === 'canopy' ? t.canopyTargetCoverage : t.targetCoverage}
              </label>
              <span className="font-mono-tabular text-xs font-semibold text-[#2D6A4F]">
                ~{sliderTargetCover}%
              </span>
            </div>
            <input
              id="target-cover-slider"
              type="range"
              min={0}
              max={100}
              step={5}
              value={sliderTargetCover}
              onChange={(e) => onSliderTargetChange(Number(e.target.value))}
              className="field-slider mt-2 w-full"
            />
            <div className="mt-1 flex justify-between font-mono-tabular text-[10px] text-[#707C75]">
              {SLIDER_TICKS.map((tick) => (
                <button
                  key={tick}
                  type="button"
                  onClick={() => onSliderTargetChange(tick)}
                  className="hover:text-[#1C2420] cursor-pointer"
                >
                  {tick}%
                </button>
              ))}
            </div>
            <p className="mt-1 text-[11px] leading-snug text-[#707C75]">
              {trainingMode === 'canopy' ? t.canopyTargetCoverageHint : t.targetCoverageHint}
            </p>
          </div>

          {/* Seed input for deterministic reproducibility */}
          <form onSubmit={handleSeedSubmit} className="mt-3 flex items-center gap-2">
            <label htmlFor="quadrat-seed" className="text-[11px] font-medium text-[#5D6962] shrink-0">
              {t.seedLabel}
            </label>
            <input
              id="quadrat-seed"
              type="text"
              inputMode="numeric"
              value={seedInput}
              onChange={(e) => setSeedInput(e.target.value.replace(/[^0-9]/g, ''))}
              className="font-mono-tabular w-24 rounded-md border border-[#E0DDD4] bg-[#FAF9F6] px-2 py-1 text-xs text-[#1C2420] focus:border-[#2D6A4F] focus:outline-none"
            />
            <button
              type="submit"
              disabled={isGenerating}
              className="rounded-md border border-[#E0DDD4] bg-white px-2.5 py-1 text-[11px] font-medium text-[#4D5952] transition-colors hover:bg-[#F5F4EF] hover:text-[#1C2420] cursor-pointer"
            >
              {t.seedApply}
            </button>
          </form>
        </section>

        {/* Section 2: Mode-specific Estimation Input OR Answer Feedback */}
        {!hasActiveScene ? (
          <div className="py-12 text-center text-sm text-[#68756E]">
            {trainingMode === 'canopy' ? t.generatingCanopy : t.generatingScene}
          </div>
        ) : trainingMode === 'canopy' && canopyData ? (
          /* ================= FOREST CANOPY MODE ================= */
          !isSubmitted ? (
            <section className="pt-4">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-sm font-semibold text-[#1C2420]">
                  {t.canopyEstimationTitle}
                </h2>
                <span className="font-mono-tabular text-[11px] text-[#707C75] shrink-0">
                  {t.canopyTreeCountUnit(canopyData.trees.length)}
                </span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-[#5D6962]">
                {t.canopyEstimationNote}
              </p>

              {/* Canopy strata legend (matches Canopy Strata Color Mode) */}
              {canopyStrataPresence && (
                <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px] text-[#5D6962]">
                  {canopyStrataPresence.sub && (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-xs bg-[#0F9488]" />
                      {t.canopyStratumSub}
                    </span>
                  )}
                  {canopyStrataPresence.mid && (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-xs bg-[#D96B27]" />
                      {t.canopyStratumMid}
                    </span>
                  )}
                  {canopyStrataPresence.high && (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-xs bg-[#4F46E5]" />
                      {t.canopyStratumHigh}
                    </span>
                  )}
                </div>
              )}

              {/* Sky Occlusion Slider + Numeric Input */}
              <div className="mt-4 rounded-lg border border-[#E0DDD4] bg-[#FAF9F6] p-3.5">
                <div className="flex items-baseline justify-between">
                  <label
                    htmlFor="canopy-estimate-input"
                    className="text-xs font-semibold text-[#1C2420]"
                  >
                    {t.canopyCoverInputLabel}
                  </label>
                  <span className="font-mono-tabular text-xs font-medium text-[#5D6962]">
                    {t.canopySkyGapLabel}: {(100 - canopyEstimate).toFixed(1)}%
                  </span>
                </div>

                <div className="mt-3 flex items-center gap-3">
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={canopyEstimate}
                    aria-label={t.canopyCoverInputLabel}
                    onChange={(e) => onCanopyEstimateChange(Number(e.target.value))}
                    className="field-slider flex-1"
                  />
                  <div className="flex items-center rounded-md border border-[#D8D4C9] bg-white px-2.5 py-1.5 focus-within:border-[#2D6A4F]">
                    <input
                      id="canopy-estimate-input"
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      value={Number.isFinite(canopyEstimate) ? canopyEstimate : 0}
                      onChange={(e) => {
                        const raw = parseFloat(e.target.value);
                        if (Number.isNaN(raw)) {
                          onCanopyEstimateChange(0);
                        } else {
                          onCanopyEstimateChange(
                            Math.max(0, Math.min(100, Math.round(raw * 10) / 10)),
                          );
                        }
                      }}
                      className="font-mono-tabular w-14 bg-transparent text-right text-sm font-semibold text-[#1C2420] focus:outline-none"
                    />
                    <span className="ml-0.5 font-mono-tabular text-xs text-[#707C75]">%</span>
                  </div>
                </div>

                <div className="mt-1.5 flex justify-between font-mono-tabular text-[10px] text-[#707C75]">
                  {SLIDER_TICKS.map((tick) => (
                    <button
                      key={tick}
                      type="button"
                      onClick={() => onCanopyEstimateChange(tick)}
                      className="hover:text-[#1C2420] cursor-pointer"
                    >
                      {tick}%
                    </button>
                  ))}
                </div>
              </div>

              {/* Technical note: Planar 65° perspective pixel ratio vs. Hemispherical solid-angle */}
              <div className="mt-4 rounded-lg border border-[#E6E3DA] bg-[#F8F7F3] p-3">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#1C2420]">
                  <Info className="h-3.5 w-3.5 text-[#2D6A4F] shrink-0" />
                  <span>{t.canopyProjectionNoteTitle}</span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-[#5D6962]">
                  {t.canopyProjectionNoteBody}
                </p>
              </div>
            </section>
          ) : (
            /* Canopy Mode Answer Feedback */
            canopyFeedback && (
              <motion.section
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                className="pt-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-[#1C2420]">{t.resultsTitle}</h2>
                  <div className="flex items-center text-xs font-medium text-[#4D5952]">
                    {canopyFeedback.verdict === 'accurate' ? (
                      <span
                        className="inline-flex items-center gap-1 font-semibold"
                        style={{ color: getErrorColor(canopyFeedback.absError) }}
                      >
                        <Check className="h-3.5 w-3.5" />
                        {t.verdictAccurate}
                      </span>
                    ) : canopyFeedback.verdict === 'over' ? (
                      <span
                        className="inline-flex items-center gap-1 font-semibold"
                        style={{ color: getErrorColor(canopyFeedback.absError) }}
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                        {t.verdictOver(canopyFeedback.absError.toFixed(1))}
                      </span>
                    ) : (
                      <span
                        className="inline-flex items-center gap-1 font-semibold"
                        style={{ color: getErrorColor(canopyFeedback.absError) }}
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                        {t.verdictUnder(canopyFeedback.absError.toFixed(1))}
                      </span>
                    )}
                    <PpHelpTooltip t={t} />
                  </div>
                </div>

                {/* Primary Sky Occlusion & Gap Summary */}
                <div className="mt-3 grid grid-cols-2 gap-3 rounded-lg border border-[#E0DDD4] bg-[#F8F7F3] p-3">
                  <div>
                    <div className="text-[11px] text-[#5D6962]">{t.canopyActualCoverLabel}</div>
                    <div className="mt-0.5 font-mono-tabular text-lg font-semibold text-[#1C2420]">
                      {canopyData.analysis.canopyCover.toFixed(1)}%
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#5D6962]">{t.canopySkyGapLabel}</div>
                    <div className="mt-0.5 font-mono-tabular text-lg font-semibold text-[#4D5952]">
                      {canopyData.analysis.skyGapPercent.toFixed(1)}%
                    </div>
                  </div>
                </div>

                {/* Animated Actual vs Estimated bars */}
                <div className="mt-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="w-16 shrink-0 text-[#5D6962]">{t.actualLabel}</span>
                    <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[#ECEAE2]">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${Math.min(100, canopyFeedback.actual)}%` }}
                        transition={{ duration: 0.48, ease: [0.16, 1, 0.3, 1] }}
                        className="h-full rounded-full bg-[#2D6A4F]"
                      />
                    </div>
                    <span className="font-mono-tabular w-12 text-right font-semibold text-[#1C2420]">
                      {canopyFeedback.actual.toFixed(1)}%
                    </span>
                  </div>

                  <div className="flex items-center gap-2 text-xs">
                    <span className="w-16 shrink-0 text-[#5D6962]">{t.estimatedLabel}</span>
                    <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[#ECEAE2]">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${Math.min(100, canopyFeedback.estimated)}%` }}
                        transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                        className="h-full rounded-full"
                        style={{ backgroundColor: getErrorColor(canopyFeedback.absError) }}
                      />
                    </div>
                    <span
                      className="font-mono-tabular w-12 text-right font-semibold"
                      style={{ color: getErrorColor(canopyFeedback.absError) }}
                    >
                      {canopyFeedback.estimated.toFixed(1)}%
                    </span>
                  </div>
                </div>

                {/* Error color scale legend */}
                <div className="mt-3 flex items-center justify-between gap-2 text-[10px] text-[#68756E]">
                  <span>{t.errorScaleLabel}</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono-tabular">0</span>
                    <span
                      className="inline-block h-1.5 w-20 rounded-full"
                      style={{
                        background:
                          'linear-gradient(90deg, #15803D 0%, #1F7A5C 18%, #B45309 48%, #DC2626 78%, #991B1B 100%)',
                      }}
                    />
                    <span className="font-mono-tabular">20+ pp</span>
                  </div>
                </div>

                {/* Woody-only structural diagnostic */}
                <div className="mt-4 flex items-center justify-between rounded-lg border border-[#ECEAE2] bg-[#FAF9F6] px-3 py-2.5 text-xs">
                  <span className="text-[#5D6962]">{t.canopyWoodyLabel}</span>
                  <span className="font-mono-tabular font-semibold text-[#1C2420]">
                    {canopyData.analysis.woodOnlyCover.toFixed(1)}%
                  </span>
                </div>

                <div className="mt-3 rounded-lg border border-[#E6E3DA] bg-[#F8F7F3] p-3">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#1C2420]">
                    <Info className="h-3.5 w-3.5 text-[#2D6A4F] shrink-0" />
                    <span>{t.canopyProjectionNoteTitle}</span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#5D6962]">
                    {t.canopyProjectionNoteBody}
                  </p>
                </div>
              </motion.section>
            )
          )
        ) : sceneData && !isSubmitted ? (
          /* ================= HERBACEOUS QUADRAT MODE (ESTIMATION) ================= */
          <section className="pt-4">
            <div className="mb-3">
              <h2 className="text-sm font-semibold text-[#1C2420]">{t.estimationTitle}</h2>
              <p className="mt-0.5 text-[11px] leading-relaxed text-[#5D6962]">
                {t.absoluteCoverNote}
              </p>
            </div>

            <div className="divide-y divide-[#ECEAE2]">
              {sceneData.species.map((sp) => {
                const val = estimates[sp.index] ?? 0;
                const protoText = t.prototypes[sp.prototypeId];
                return (
                  <div key={sp.index} className="py-3.5 first:pt-1">
                    <div className="flex items-start gap-3">
                      {/* Real 3D offscreen-rendered botanical morphology thumbnail */}
                      <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-[#E0DDD4] bg-[#F4F2EB]">
                        <img
                          src={sp.thumbnailDataUrl}
                          alt={`${sp.code} ${protoText.name}`}
                          className="h-full w-full object-cover"
                        />
                        <span
                          className="absolute right-1 bottom-1 h-2.5 w-2.5 rounded-xs border border-white shadow-xs"
                          style={{ backgroundColor: sp.speciesColorHex }}
                          title={sp.code}
                        />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className="inline-block h-2.5 w-2.5 shrink-0 rounded-xs"
                              style={{ backgroundColor: sp.speciesColorHex }}
                            />
                            <span className="text-sm font-semibold text-[#1C2420] truncate">
                              {sp.code}
                            </span>
                            <span className="text-xs font-medium text-[#4D5952] truncate">
                              {protoText.name}
                            </span>
                          </div>
                          <span className="font-mono-tabular text-[11px] text-[#707C75] shrink-0">
                            {t.individualsUnit(sp.individualCount)}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-[#707C75] truncate">
                          {protoText.traits}
                        </p>

                        {/* Slider + decimal numeric input */}
                        <div className="mt-2.5 flex items-center gap-2.5">
                          <input
                            type="range"
                            min={0}
                            max={100}
                            step={1}
                            value={val}
                            aria-label={`${sp.code} ${t.estimateInputLabel}`}
                            onChange={(e) =>
                              onEstimateChange(sp.index, Number(e.target.value))
                            }
                            className="field-slider flex-1"
                          />
                          <div className="flex items-center rounded-md border border-[#D8D4C9] bg-[#FAF9F6] px-2 py-1 focus-within:border-[#2D6A4F]">
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step={0.5}
                              value={Number.isFinite(val) ? val : 0}
                              onChange={(e) => {
                                const raw = parseFloat(e.target.value);
                                if (Number.isNaN(raw)) {
                                  onEstimateChange(sp.index, 0);
                                } else {
                                  onEstimateChange(
                                    sp.index,
                                    Math.max(0, Math.min(100, Math.round(raw * 10) / 10)),
                                  );
                                }
                              }}
                              className="font-mono-tabular w-12 bg-transparent text-right text-xs font-semibold text-[#1C2420] focus:outline-none"
                            />
                            <span className="ml-0.5 font-mono-tabular text-[11px] text-[#707C75]">
                              %
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ) : (
          /* ================= HERBACEOUS QUADRAT MODE (FEEDBACK) ================= */
          sceneData && (
            <motion.section
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
              className="pt-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[#1C2420]">{t.resultsTitle}</h2>
                <div className="flex items-center text-xs font-medium text-[#4D5952]">
                  <span>{t.meanAbsError}:</span>
                  <span
                    className="ml-1 font-mono-tabular font-semibold"
                    style={{ color: getErrorColor(meanAbsError) }}
                  >
                    {meanAbsError.toFixed(1)} {t.ppUnit}
                  </span>
                  <PpHelpTooltip t={t} />
                </div>
              </div>

              {/* Clean unboxed summary strip */}
              <div className="mt-3 grid grid-cols-2 gap-3 rounded-lg border border-[#E0DDD4] bg-[#F8F7F3] p-3">
                <div>
                  <div className="text-[11px] text-[#5D6962]">{t.unionCoverLabel}</div>
                  <div className="mt-0.5 font-mono-tabular text-lg font-semibold text-[#1C2420]">
                    {sceneData.analysis.unionCover.toFixed(1)}%
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#5D6962]">{t.sumCoverLabel}</div>
                  <div className="mt-0.5 font-mono-tabular text-lg font-semibold text-[#4D5952]">
                    {sceneData.analysis.sumOfSpeciesCover.toFixed(1)}%
                  </div>
                </div>
              </div>

              {/* Subtle continuous error color scale legend */}
              <div className="mt-2.5 flex items-center justify-between gap-2 text-[10px] text-[#68756E]">
                <span>{t.errorScaleLabel}</span>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono-tabular">0</span>
                  <span
                    className="inline-block h-1.5 w-20 rounded-full"
                    style={{
                      background:
                        'linear-gradient(90deg, #15803D 0%, #1F7A5C 18%, #B45309 48%, #DC2626 78%, #991B1B 100%)',
                    }}
                  />
                  <span className="font-mono-tabular">20+ pp</span>
                </div>
              </div>

              {/* Interactive Species Breakdown (click row to isolate species projection) */}
              <div className="mt-3.5">
                <div className="mb-1.5 flex items-center justify-between text-[11px] text-[#5D6962]">
                  <span>{t.isolateSpeciesLabel}</span>
                  {isolatedSpeciesIndex !== null && (
                    <button
                      type="button"
                      onClick={() => onIsolateSpecies(null)}
                      className="font-medium text-[#2D6A4F] hover:underline cursor-pointer"
                    >
                      {t.allSpeciesOption}
                    </button>
                  )}
                </div>

                <div className="divide-y divide-[#ECEAE2]">
                  {feedback.map((item) => {
                    const sp = sceneData.species[item.speciesIndex];
                    const protoText = t.prototypes[item.prototypeId];
                    const isSolo = isolatedSpeciesIndex === item.speciesIndex;
                    const errColor = getErrorColor(item.absError);

                    return (
                      <div
                        key={item.speciesIndex}
                        onClick={() =>
                          onIsolateSpecies(isSolo ? null : item.speciesIndex)
                        }
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onIsolateSpecies(isSolo ? null : item.speciesIndex);
                          }
                        }}
                        className={`-mx-2 cursor-pointer rounded-lg px-2 py-3 transition-colors ${
                          isSolo ? 'bg-[#2D6A4F]/8' : 'hover:bg-[#F7F6F1]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <img
                              src={sp.thumbnailDataUrl}
                              alt={item.code}
                              className="h-10 w-10 shrink-0 rounded-md border border-[#E0DDD4] object-cover"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className="inline-block h-2.5 w-2.5 shrink-0 rounded-xs"
                                  style={{ backgroundColor: item.speciesColorHex }}
                                />
                                <span className="text-xs font-semibold text-[#1C2420]">
                                  {item.code}
                                </span>
                                <span className="text-xs text-[#5D6962] truncate">
                                  {protoText.name}
                                </span>
                              </div>

                              {/* Dual-coded semantic verdict with continuous green->red error magnitude color */}
                              <div className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold">
                                {item.verdict === 'accurate' ? (
                                  <span
                                    className="inline-flex items-center gap-1"
                                    style={{ color: errColor }}
                                  >
                                    <Check className="h-3 w-3" />
                                    {t.verdictAccurate}
                                  </span>
                                ) : item.verdict === 'over' ? (
                                  <span
                                    className="inline-flex items-center gap-1"
                                    style={{ color: errColor }}
                                  >
                                    <ArrowUp className="h-3 w-3" />
                                    {t.verdictOver(item.absError.toFixed(1))}
                                  </span>
                                ) : (
                                  <span
                                    className="inline-flex items-center gap-1"
                                    style={{ color: errColor }}
                                  >
                                    <ArrowDown className="h-3 w-3" />
                                    {t.verdictUnder(item.absError.toFixed(1))}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                            <PpHelpTooltip t={t} />
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#2D6A4F]">
                              <Eye className="h-3.5 w-3.5" />
                              {isSolo ? 'Solo' : ''}
                            </span>
                          </div>
                        </div>

                        {/* Animated Actual vs Estimated comparison bars */}
                        <div className="mt-2.5 space-y-1.5">
                          <div className="flex items-center gap-2 text-[11px]">
                            <span className="w-16 shrink-0 text-[#5D6962]">
                              {t.actualLabel}
                            </span>
                            <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#ECEAE2]">
                              <motion.div
                                initial={{ width: 0 }}
                                animate={{ width: `${Math.min(100, item.actual)}%` }}
                                transition={{ duration: 0.48, ease: [0.16, 1, 0.3, 1] }}
                                className="h-full rounded-full"
                                style={{ backgroundColor: item.speciesColorHex }}
                              />
                            </div>
                            <span className="font-mono-tabular w-12 text-right font-semibold text-[#1C2420]">
                              {item.actual.toFixed(1)}%
                            </span>
                          </div>

                          <div className="flex items-center gap-2 text-[11px]">
                            <span className="w-16 shrink-0 text-[#5D6962]">
                              {t.estimatedLabel}
                            </span>
                            <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#ECEAE2]">
                              <motion.div
                                initial={{ width: 0 }}
                                animate={{ width: `${Math.min(100, item.estimated)}%` }}
                                transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                                className="h-full rounded-full"
                                style={{ backgroundColor: errColor }}
                              />
                            </div>
                            <span
                              className="font-mono-tabular w-12 text-right font-semibold"
                              style={{ color: errColor }}
                            >
                              {item.estimated.toFixed(1)}%
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </motion.section>
          )
        )}
      </div>

      {/* Sticky Footer Action Bar */}
      <div className="shrink-0 border-t border-[#E0DDD4] bg-[#FAF9F6] px-5 py-3.5">
        {!isSubmitted ? (
          <div className="space-y-2.5">
            {trainingMode === 'herbaceous' && sceneData && sceneData.species.length > 1 && (
              <div className="flex items-baseline justify-between text-xs text-[#5D6962]">
                <span>
                  {t.totalEstimatedSum} ·{' '}
                  <span className="text-[11px] text-[#7D8982]">{t.sumCanExceedNote}</span>
                </span>
                <span className="font-mono-tabular font-semibold text-[#1C2420]">
                  {sumEstimates.toFixed(1)}%
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={onSubmit}
              disabled={!hasActiveScene || isGenerating}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#2D6A4F] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#23533D] disabled:opacity-50 cursor-pointer"
            >
              {t.submitAnswer}
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onNextQuestion}
            disabled={isGenerating}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#1C2420] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#2E3A34] disabled:opacity-50 cursor-pointer"
          >
            <span>
              {trainingMode === 'canopy' ? t.nextCanopyQuestion : t.nextQuestion}
            </span>
            <ArrowRight className="h-4 w-4" />
          </button>
        )}
      </div>
    </aside>
  );
};

