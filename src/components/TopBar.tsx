import React from 'react';
import { CheckCircle2, Globe } from 'lucide-react';
import type { TranslationDictionary } from '../i18n/translations';
import type { Language, TrainingMode } from '../types/plant';

interface TopBarProps {
  language: Language;
  trainingMode: TrainingMode;
  onTrainingModeChange: (mode: TrainingMode) => void;
  onToggleLanguage: () => void;
  onOpenCalibration: () => void;
  t: TranslationDictionary;
}

export const TopBar: React.FC<TopBarProps> = ({
  trainingMode,
  onTrainingModeChange,
  onToggleLanguage,
  onOpenCalibration,
  t,
}) => {
  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-6 border-b border-[#E0DDD4] bg-white px-4 lg:px-6">
      {/* Zone 1: Single-line Brand Wordmark */}
      <span className="text-base font-bold tracking-tight text-[#1C2420] whitespace-nowrap shrink-0">
        {t.appTitle}
      </span>

      {/* Zone 2: Training Mode Navigation */}
      <nav className="flex items-center gap-1 rounded-lg bg-[#F2F0E9] p-1" aria-label="Training Mode">
        <button
          type="button"
          onClick={() => onTrainingModeChange('herbaceous')}
          className={`rounded-md px-3 py-1.5 text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            trainingMode === 'herbaceous'
              ? 'bg-white font-semibold text-[#1C2420] shadow-xs'
              : 'font-medium text-[#5A665F] hover:bg-white/60 hover:text-[#1C2420]'
          }`}
        >
          {t.modeHerbaceous}
        </button>
        <button
          type="button"
          onClick={() => onTrainingModeChange('canopy')}
          className={`rounded-md px-3 py-1.5 text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            trainingMode === 'canopy'
              ? 'bg-white font-semibold text-[#1C2420] shadow-xs'
              : 'font-medium text-[#5A665F] hover:bg-white/60 hover:text-[#1C2420]'
          }`}
        >
          {t.modeCanopy}
        </button>
      </nav>

      {/* Zone 3: Primary Utilities (Accuracy Audit + Language Switch) */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onOpenCalibration}
          className="flex items-center gap-1.5 rounded-lg border border-[#E0DDD4] bg-[#F8F7F3] px-3 py-1.5 text-xs font-medium text-[#1C2420] transition-colors hover:border-[#C8C4B8] hover:bg-[#EFECE4] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <CheckCircle2 className="h-3.5 w-3.5 text-[#2D6A4F]" />
          <span className="hidden sm:inline">{t.calibrationBtn}</span>
        </button>

        <button
          type="button"
          onClick={onToggleLanguage}
          aria-label="Toggle language"
          className="flex items-center gap-1.5 rounded-lg border border-[#E0DDD4] bg-white px-3 py-1.5 text-xs font-semibold text-[#1C2420] transition-colors hover:bg-[#F5F4EF] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Globe className="h-3.5 w-3.5 text-[#4D5952]" />
          {t.langToggle}
        </button>
      </div>
    </header>
  );
};

