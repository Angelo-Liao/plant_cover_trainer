import React from 'react';
import type { TranslationDictionary } from '../i18n/translations';
import type {
  AnalysisViewMode,
  DisplayMode,
  GeneratedCanopyScene,
  GeneratedQuadratScene,
  TrainingMode,
} from '../types/plant';

interface AnswerAnalysisViewProps {
  trainingMode: TrainingMode;
  sceneData: GeneratedQuadratScene | null;
  canopyData: GeneratedCanopyScene | null;
  analysisView: Exclude<AnalysisViewMode, 'scene3d'>;
  displayMode: DisplayMode;
  showGrid10x10: boolean;
  isolatedSpeciesIndex: number | null;
  t: TranslationDictionary;
}

const EqualAreaGridSvg: React.FC<{ darkLines?: boolean }> = ({ darkLines = false }) => {
  const stroke = darkLines ? 'rgba(28, 36, 32, 0.38)' : 'rgba(255, 255, 255, 0.65)';
  const majorStroke = darkLines ? 'rgba(28, 36, 32, 0.65)' : 'rgba(255, 255, 255, 0.9)';

  return (
    <svg
      viewBox="0 0 100 100"
      className="pointer-events-none absolute inset-0 h-full w-full"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {Array.from({ length: 9 }, (_, i) => {
        const pos = (i + 1) * 10;
        const isMid = pos === 50;
        return (
          <React.Fragment key={pos}>
            <line
              x1={pos}
              y1={0}
              x2={pos}
              y2={100}
              stroke={isMid ? majorStroke : stroke}
              strokeWidth={isMid ? 0.55 : 0.3}
              strokeDasharray={isMid ? '2 1.2' : undefined}
            />
            <line
              x1={0}
              y1={pos}
              x2={100}
              y2={pos}
              stroke={isMid ? majorStroke : stroke}
              strokeWidth={isMid ? 0.55 : 0.3}
              strokeDasharray={isMid ? '2 1.2' : undefined}
            />
          </React.Fragment>
        );
      })}
      <rect
        x={0.2}
        y={0.2}
        width={99.6}
        height={99.6}
        fill="none"
        stroke={majorStroke}
        strokeWidth={0.6}
      />
    </svg>
  );
};

export const AnswerAnalysisView: React.FC<AnswerAnalysisViewProps> = ({
  trainingMode,
  sceneData,
  canopyData,
  analysisView,
  displayMode,
  showGrid10x10,
  isolatedSpeciesIndex,
  t,
}) => {
  // ---- FOREST CANOPY ANALYSIS (4:3 Fixed-FOV Perspective) ----
  if (trainingMode === 'canopy') {
    if (!canopyData) return null;
    const { analysis } = canopyData;

    const baseZenithUrl =
      displayMode === 'silhouette'
        ? analysis.zenithSilhouetteUrl
        : displayMode === 'speciesColor'
          ? analysis.zenithColorUrl
          : analysis.zenithNaturalUrl;

    if (analysisView === 'sideBySide') {
      return (
        <div className="flex h-full w-full flex-col items-center justify-center bg-[#E9ECE6] p-4 lg:p-6">
          <div className="grid w-full max-w-5xl grid-cols-1 gap-4 md:grid-cols-2">
            {/* Left: Exact Zenith Upward Perspective Scene */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs text-[#4D5952]">
                <span className="font-semibold text-[#1C2420]">
                  {t.canopySideBySideLeftLabel}
                </span>
                <span className="font-mono-tabular">FOV {canopyData.fovDeg}° · 4:3</span>
              </div>
              <div className="relative aspect-[4/3] w-full overflow-hidden rounded-lg border border-[#D4D0C5] bg-[#DDE8F2] shadow-xs">
                <img
                  src={baseZenithUrl}
                  alt={t.canopySideBySideLeftLabel}
                  className="h-full w-full object-cover"
                />
                {showGrid10x10 && (
                  <EqualAreaGridSvg darkLines={displayMode === 'silhouette'} />
                )}
              </div>
            </div>

            {/* Right: Crisp Binary Sky-Gap Mask */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs text-[#4D5952]">
                <span className="font-semibold text-[#1C2420]">
                  {t.canopySideBySideRightLabel}
                </span>
                <span className="font-mono-tabular font-semibold text-[#2D6A4F]">
                  {analysis.canopyCover.toFixed(1)}%
                </span>
              </div>
              <div className="relative aspect-[4/3] w-full overflow-hidden rounded-lg border border-[#D4D0C5] bg-[#F8F9FA] shadow-xs">
                <img
                  src={analysis.binaryMaskUrl}
                  alt={t.canopySideBySideRightLabel}
                  className="h-full w-full object-cover"
                />
                {showGrid10x10 && <EqualAreaGridSvg darkLines />}
              </div>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-center gap-3 text-xs text-[#4D5952]">
            <span className="font-medium text-[#1C2420]">
              {t.canopyActualCoverLabel}: {analysis.canopyCover.toFixed(1)}%
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {t.canopySkyGapLabel}: {analysis.skyGapPercent.toFixed(1)}%
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {showGrid10x10
                ? t.canopyGridCellHint
                : `${analysis.width} × ${analysis.height} px`}
            </span>
          </div>
        </div>
      );
    }

    // Single large 4:3 analytical view: Binary Sky-Gap Mask OR Emerald Occlusion Overlay
    return (
      <div className="flex h-full w-full flex-col items-center justify-center bg-[#E9ECE6] p-4 lg:p-6">
        <div
          className="flex flex-col gap-2.5"
          style={{ width: 'min(100%, calc((100vh - 200px) * 1.3333))', maxWidth: 680 }}
        >
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[#1C2420]">
              {analysisView === 'binaryMask'
                ? t.canopySideBySideRightLabel
                : t.canopyActualCoverLabel}
            </span>
            <span className="font-mono-tabular font-semibold text-[#2D6A4F]">
              {analysis.canopyCover.toFixed(2)}%
            </span>
          </div>

          <div className="relative aspect-[4/3] w-full overflow-hidden rounded-lg border border-[#D4D0C5] bg-[#F8F9FA] shadow-xs">
            {analysisView === 'binaryMask' ? (
              <>
                <img
                  src={analysis.binaryMaskUrl}
                  alt={t.viewBinaryMask}
                  className="h-full w-full object-cover"
                />
                {showGrid10x10 && <EqualAreaGridSvg darkLines />}
              </>
            ) : (
              <>
                <img
                  src={analysis.zenithNaturalUrl}
                  alt={t.viewColorOverlay}
                  className="h-full w-full object-cover brightness-100 saturate-50"
                />
                <img
                  src={analysis.overlayMaskUrl}
                  alt={t.viewColorOverlay}
                  className="pointer-events-none absolute inset-0 h-full w-full object-cover"
                />
                {showGrid10x10 && <EqualAreaGridSvg />}
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5D6962]">
            <span>{showGrid10x10 ? t.canopyGridCellHint : t.canopyScaleLabel}</span>
            <span className="font-mono-tabular">
              {analysis.occludedPixels.toLocaleString()} / {analysis.totalPixels.toLocaleString()} px
            </span>
          </div>
        </div>
      </div>
    );
  }

  // ---- HERBACEOUS QUADRAT ANALYSIS (1:1 Orthographic) ----
  if (!sceneData) return null;
  const { analysis } = sceneData;
  const isolatedMetric =
    isolatedSpeciesIndex !== null
      ? analysis.speciesMetrics.find((m) => m.speciesIndex === isolatedSpeciesIndex) ?? null
      : null;

  const baseOrthoUrl =
    displayMode === 'silhouette'
      ? analysis.orthoSilhouetteUrl
      : displayMode === 'speciesColor'
        ? analysis.orthoSpeciesColorUrl
        : analysis.orthoNaturalUrl;

  const activeBinaryUrl = isolatedMetric
    ? isolatedMetric.binaryMaskUrl
    : analysis.unionBinaryMaskUrl;

  const activeOverlayUrl = isolatedMetric
    ? isolatedMetric.tintedMaskUrl
    : analysis.compositeOverlayUrl;

  const activeCoverValue = isolatedMetric
    ? isolatedMetric.actualCover
    : analysis.unionCover;

  const activeLabel = isolatedMetric
    ? `${isolatedMetric.code} · ${t.prototypes[isolatedMetric.prototypeId].name}`
    : t.unionCoverLabel;

  if (analysisView === 'sideBySide') {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center bg-[#F2F0E8] p-4 lg:p-6">
        <div className="grid w-full max-w-4xl grid-cols-1 gap-4 md:grid-cols-2">
          {/* Left: Top-Down Orthographic Original Scene */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs text-[#4D5952]">
              <span className="font-semibold text-[#1C2420]">{t.sideBySideLeftLabel}</span>
              <span className="font-mono-tabular">1.00 × 1.00 m</span>
            </div>
            <div className="relative aspect-square w-full overflow-hidden rounded-lg border border-[#D4D0C5] bg-[#EAE8E0] shadow-xs">
              <img
                src={baseOrthoUrl}
                alt={t.sideBySideLeftLabel}
                className="h-full w-full object-cover"
              />
              {isolatedMetric && (
                <img
                  src={isolatedMetric.tintedMaskUrl}
                  alt={isolatedMetric.code}
                  className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-80"
                />
              )}
              {showGrid10x10 && (
                <EqualAreaGridSvg darkLines={displayMode === 'silhouette'} />
              )}
            </div>
          </div>

          {/* Right: Exact Orthographic Binary Mask */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs text-[#4D5952]">
              <span className="font-semibold text-[#1C2420]">{t.sideBySideRightLabel}</span>
              <span className="font-mono-tabular font-semibold text-[#2D6A4F]">
                {activeCoverValue.toFixed(1)}%
              </span>
            </div>
            <div className="relative aspect-square w-full overflow-hidden rounded-lg border border-[#D4D0C5] bg-[#F8F7F3] shadow-xs">
              <img
                src={activeBinaryUrl}
                alt={t.sideBySideRightLabel}
                className="h-full w-full object-cover"
              />
              {showGrid10x10 && <EqualAreaGridSvg darkLines />}
            </div>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-center gap-3 text-xs text-[#4D5952]">
          <span className="font-medium text-[#1C2420]">{activeLabel}</span>
          <span aria-hidden="true">·</span>
          <span>{showGrid10x10 ? t.gridCellHint : `${analysis.resolution} × ${analysis.resolution} px`}</span>
        </div>
      </div>
    );
  }

  // Single large square analytical view: Binary Mask OR Semi-transparent Color Overlay
  return (
    <div className="flex h-full w-full flex-col items-center justify-center bg-[#F2F0E8] p-4 lg:p-6">
      <div className="flex w-full max-w-[min(560px,78vh)] flex-col gap-2.5">
        <div className="flex items-center justify-between text-xs">
          <div className="flex items-center gap-2">
            {isolatedMetric && (
              <span
                className="inline-block h-2.5 w-2.5 rounded-xs"
                style={{ backgroundColor: isolatedMetric.speciesColorHex }}
              />
            )}
            <span className="font-semibold text-[#1C2420]">{activeLabel}</span>
          </div>
          <span className="font-mono-tabular font-semibold text-[#2D6A4F]">
            {activeCoverValue.toFixed(2)}%
          </span>
        </div>

        <div className="relative aspect-square w-full overflow-hidden rounded-lg border border-[#D4D0C5] bg-[#F8F7F3] shadow-xs">
          {analysisView === 'binaryMask' ? (
            <>
              <img
                src={activeBinaryUrl}
                alt={t.viewBinaryMask}
                className="h-full w-full object-cover"
              />
              {showGrid10x10 && <EqualAreaGridSvg darkLines />}
            </>
          ) : (
            <>
              <img
                src={analysis.orthoNaturalUrl}
                alt={t.viewColorOverlay}
                className="h-full w-full object-cover brightness-95 saturate-50"
              />
              <img
                src={activeOverlayUrl}
                alt={t.viewColorOverlay}
                className="pointer-events-none absolute inset-0 h-full w-full object-cover"
              />
              {showGrid10x10 && <EqualAreaGridSvg />}
            </>
          )}
        </div>

        <div className="flex items-center justify-between text-[11px] text-[#5D6962]">
          <span>{showGrid10x10 ? t.gridCellHint : t.quadratScaleLabel}</span>
          <span className="font-mono-tabular">
            {isolatedMetric
              ? `${isolatedMetric.coveredPixels.toLocaleString()} / ${analysis.totalPixels.toLocaleString()} px`
              : `${analysis.unionPixels.toLocaleString()} / ${analysis.totalPixels.toLocaleString()} px`}
          </span>
        </div>
      </div>
    </div>
  );
};

