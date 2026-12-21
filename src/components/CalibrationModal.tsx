import React, { useEffect, useState } from 'react';
import { Check, Play, X, AlertTriangle } from 'lucide-react';
import type { TranslationDictionary } from '../i18n/translations';
import type {
  CalibrationBenchmarkResult,
  GeneratedCanopyScene,
  GeneratedQuadratScene,
  ResolutionConvergenceRow,
  TrainingMode,
} from '../types/plant';
import { getSharedCoverageEngine } from '../engine/coverageEngine';

interface CalibrationModalProps {
  open: boolean;
  onClose: () => void;
  trainingMode: TrainingMode;
  sceneData: GeneratedQuadratScene | null;
  canopyData: GeneratedCanopyScene | null;
  t: TranslationDictionary;
}

const BenchmarkTable: React.FC<{
  title: string;
  rows: CalibrationBenchmarkResult[];
  t: TranslationDictionary;
}> = ({ title, rows, t }) => (
  <section>
    <h3 className="notoserifcjktc_regular text-xs font-semibold text-[#1C2420]">{title}</h3>
    <div className="mt-2.5 overflow-x-auto rounded-lg border border-[#E0DDD4]">
      <table className="w-full text-left text-xs">
        <thead className="border-b border-[#E0DDD4] bg-[#F8F7F3] text-[#4D5952]">
          <tr>
            <th className="px-3.5 py-2.5 font-semibold">{t.auditColTest}</th>
            <th className="px-3.5 py-2.5 text-right font-semibold">{t.auditColExpected}</th>
            <th className="px-3.5 py-2.5 text-right font-semibold">{t.auditColMeasured}</th>
            <th className="px-3.5 py-2.5 text-right font-semibold">{t.auditColError}</th>
            <th className="px-3.5 py-2.5 text-right font-semibold">{t.auditColStatus}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#ECEAE2]">
          {rows.map((row) => {
            const meta = t.auditTests[row.id];
            return (
              <tr key={row.id} className="bg-white">
                <td className="px-3.5 py-2.5">
                  <div className="font-medium text-[#1C2420]">{meta?.title ?? row.id}</div>
                  <div className="text-[11px] text-[#68756E]">{meta?.desc}</div>
                  {row.extraNote && (
                    <div className="mt-0.5 font-mono-tabular text-[11px] text-[#2D6A4F]">
                      {row.extraNote}
                    </div>
                  )}
                </td>
                <td className="font-mono-tabular px-3.5 py-2.5 text-right text-[#4D5952]">
                  {row.expectedCover.toFixed(2)}%
                </td>
                <td className="font-mono-tabular px-3.5 py-2.5 text-right font-semibold text-[#1C2420]">
                  {row.measuredCover.toFixed(2)}%
                </td>
                <td className="font-mono-tabular px-3.5 py-2.5 text-right text-[#4D5952]">
                  {row.errorPp >= 0 ? '+' : ''}
                  {row.errorPp.toFixed(3)} pp
                </td>
                <td className="px-3.5 py-2.5 text-right">
                  {row.passed ? (
                    <span className="inline-flex items-center gap-1 font-medium text-[#1F7A5C]">
                      <Check className="h-3.5 w-3.5" />
                      {t.auditPass}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 font-medium text-[#C2410C]">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      {t.auditFail}
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  </section>
);

export const CalibrationModal: React.FC<CalibrationModalProps> = ({
  open,
  onClose,
  trainingMode,
  sceneData,
  canopyData,
  t,
}) => {
  const [herbBenchmarks, setHerbBenchmarks] = useState<CalibrationBenchmarkResult[]>([]);
  const [canopyBenchmarks, setCanopyBenchmarks] = useState<CalibrationBenchmarkResult[]>([]);
  const [convergence, setConvergence] = useState<ResolutionConvergenceRow[]>([]);
  const [running, setRunning] = useState(false);

  const runAudit = () => {
    setRunning(true);
    // Yield one frame so running state renders cleanly before synchronous GPU readbacks
    requestAnimationFrame(() => {
      const engine = getSharedCoverageEngine();
      const synthHerb = engine.runSyntheticBenchmarks(1024);
      const synthCanopy = engine.runCanopySyntheticBenchmarks(1024, 1024);
      const conv =
        trainingMode === 'canopy'
          ? canopyData
            ? engine.runCanopyResolutionConvergence(canopyData.trees)
            : []
          : sceneData
            ? engine.runResolutionConvergence(sceneData.species)
            : [];

      setHerbBenchmarks(synthHerb);
      setCanopyBenchmarks(synthCanopy);
      setConvergence(conv);
      setRunning(false);
    });
  };

  useEffect(() => {
    if (open) {
      runAudit();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, trainingMode]);

  if (!open) return null;

  const activeSeed = trainingMode === 'canopy' ? canopyData?.seed : sceneData?.seed;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C2420]/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="audit-modal-title"
    >
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-[#D8D4C9] bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#ECEAE2] px-6 py-4">
          <div>
            <h2 id="audit-modal-title" className="notoserifcjktc_regular text-base font-semibold text-[#1C2420]">
              {t.auditTitle}
            </h2>
            <p className="mt-0.5 text-xs text-[#5D6962]">{t.auditSubtitle}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={runAudit}
              disabled={running}
              className="flex items-center gap-1.5 rounded-lg border border-[#E0DDD4] bg-[#F8F7F3] px-3 py-1.5 text-xs font-medium text-[#1C2420] hover:bg-[#EFECE4] disabled:opacity-50 cursor-pointer"
            >
              <Play className="h-3.5 w-3.5 text-[#2D6A4F]" />
              {running ? t.auditRunning : t.auditRunBtn}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={t.auditClose}
              className="rounded-lg p-1.5 text-[#5D6962] hover:bg-[#F2F0E9] hover:text-[#1C2420] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="field-scroll flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {/* Show active mode's synthetic benchmarks first, followed by the other mode */}
          {trainingMode === 'canopy' ? (
            <>
              <BenchmarkTable
                title={t.auditCanopySyntheticTitle}
                rows={canopyBenchmarks}
                t={t}
              />
              <BenchmarkTable
                title={t.auditSyntheticTitle}
                rows={herbBenchmarks}
                t={t}
              />
            </>
          ) : (
            <>
              <BenchmarkTable
                title={t.auditSyntheticTitle}
                rows={herbBenchmarks}
                t={t}
              />
              <BenchmarkTable
                title={t.auditCanopySyntheticTitle}
                rows={canopyBenchmarks}
                t={t}
              />
            </>
          )}

          {/* Live multi-resolution convergence audit for active scene */}
          {convergence.length > 0 && (
            <section>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="notoserifcjktc_regular text-xs font-semibold text-[#1C2420]">
                  {trainingMode === 'canopy'
                    ? t.auditCanopyConvergenceTitle
                    : t.auditConvergenceTitle}
                </h3>
                {activeSeed !== undefined && (
                  <span className="font-mono-tabular text-[11px] text-[#68756E]">
                    Seed #{activeSeed}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[11px] text-[#5D6962]">
                {t.auditConvergenceDesc}
              </p>

              <div className="mt-2.5 overflow-x-auto rounded-lg border border-[#E0DDD4]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E0DDD4] bg-[#F8F7F3] text-[#4D5952]">
                    <tr>
                      <th className="px-3.5 py-2.5 font-semibold">{t.auditResCol}</th>
                      <th className="px-3.5 py-2.5 text-right font-semibold">{t.auditUnionCol}</th>
                      <th className="px-3.5 py-2.5 text-right font-semibold">{t.auditDeltaCol}</th>
                      <th className="px-3.5 py-2.5 text-right font-semibold">{t.auditTimeCol}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEAE2]">
                    {convergence.map((row) => (
                      <tr
                        key={row.resolutionLabel}
                        className={row.resolution === 1024 ? 'bg-[#2D6A4F]/6' : 'bg-white'}
                      >
                        <td className="font-mono-tabular px-3.5 py-2.5 font-medium text-[#1C2420]">
                          {row.resolutionLabel}
                          {row.resolution === 1024 && (
                            <span className="ml-2 text-[11px] font-normal text-[#2D6A4F]">
                              (Default)
                            </span>
                          )}
                        </td>
                        <td className="font-mono-tabular px-3.5 py-2.5 text-right font-semibold text-[#1C2420]">
                          {row.unionCover.toFixed(2)}%
                        </td>
                        <td className="font-mono-tabular px-3.5 py-2.5 text-right text-[#4D5952]">
                          {row.resolution === 2048
                            ? '0.000 pp'
                            : `${row.deltaFromMaxPp >= 0 ? '+' : ''}${row.deltaFromMaxPp.toFixed(3)} pp`}
                        </td>
                        <td className="font-mono-tabular px-3.5 py-2.5 text-right text-[#5D6962]">
                          {row.computeTimeMs.toFixed(1)} ms
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>

        {/* Footer */}
        <div className="flex justify-end border-t border-[#ECEAE2] bg-[#FAF9F6] px-6 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-[#1C2420] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2E3A34] cursor-pointer"
          >
            {t.auditClose}
          </button>
        </div>
      </div>
    </div>
  );
};
