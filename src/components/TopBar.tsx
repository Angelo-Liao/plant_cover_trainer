import React from 'react';
import { BookOpen, Globe, Volume2, VolumeX } from 'lucide-react';
import type { TranslationDictionary } from '../i18n/translations';
import type { Language, TrainingMode } from '../types/plant';

interface TopBarProps {
  language: Language;
  trainingMode: TrainingMode;
  aboutOpen: boolean;
  ambientSoundEnabled: boolean;
  onTrainingModeChange: (mode: TrainingMode) => void;
  onToggleAbout: () => void;
  onToggleAmbientSound: () => void;
  onToggleLanguage: () => void;
  t: TranslationDictionary;
}

export const TopBar: React.FC<TopBarProps> = ({
  trainingMode,
  aboutOpen,
  ambientSoundEnabled,
  onTrainingModeChange,
  onToggleAbout,
  onToggleAmbientSound,
  onToggleLanguage,
  t,
}) => {
  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[#E0DDD4] bg-white px-4 lg:px-6">
      {/* Zone 1: Single-line Brand Wordmark */}
      <button
        type="button"
        onClick={() => onTrainingModeChange(trainingMode)}
        className="notoserifcjktc_regular text-base font-bold tracking-tight text-[#1C2420] whitespace-nowrap shrink-0 cursor-pointer"
      >
        {t.appTitle}
      </button>

      {/* Zone 2: Training Mode Navigation */}
      <nav className="flex items-center gap-1 rounded-lg bg-[#F2F0E9] p-1" aria-label="Training Mode">
        <button
          type="button"
          onClick={() => onTrainingModeChange('herbaceous')}
          className={`rounded-md px-3.5 py-1.5 text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            !aboutOpen && trainingMode === 'herbaceous'
              ? 'bg-white font-semibold text-[#1C2420] shadow-xs'
              : 'font-medium text-[#5A665F] hover:bg-white/60 hover:text-[#1C2420]'
          }`}
        >
          {t.modeHerbaceous}
        </button>
        <button
          type="button"
          onClick={() => onTrainingModeChange('canopy')}
          className={`rounded-md px-3.5 py-1.5 text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            !aboutOpen && trainingMode === 'canopy'
              ? 'bg-white font-semibold text-[#1C2420] shadow-xs'
              : 'font-medium text-[#5A665F] hover:bg-white/60 hover:text-[#1C2420]'
          }`}
        >
          {t.modeCanopy}
        </button>
      </nav>

      {/* Zone 3: Utilities (Ambient Nature Sound + About + Language Switch) */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onToggleAmbientSound}
          aria-pressed={ambientSoundEnabled}
          aria-label={ambientSoundEnabled ? t.ambientTooltipOn : t.ambientTooltipOff}
          title={ambientSoundEnabled ? t.ambientTooltipOn : t.ambientTooltipOff}
          className={`flex h-9 w-9 items-center justify-center rounded-lg border transition-colors shrink-0 cursor-pointer ${
            ambientSoundEnabled
              ? 'border-[#2D6A4F] bg-[#2D6A4F]/10 text-[#1D4734] hover:bg-[#2D6A4F]/16'
              : 'border-[#E0DDD4] bg-[#F8F7F3] text-[#4D5952] hover:border-[#C8C4B8] hover:bg-[#EFECE4] hover:text-[#1C2420]'
          }`}
        >
          {ambientSoundEnabled ? (
            <Volume2 className="h-4 w-4 text-[#2D6A4F]" />
          ) : (
            <VolumeX className="h-4 w-4 text-[#68756E]" />
          )}
        </button>

        <button
          type="button"
          onClick={onToggleAbout}
          aria-pressed={aboutOpen}
          className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            aboutOpen
              ? 'border-[#2D6A4F] bg-[#2D6A4F] text-white'
              : 'border-[#E0DDD4] bg-[#F8F7F3] text-[#1C2420] hover:border-[#C8C4B8] hover:bg-[#EFECE4]'
          }`}
        >
          <BookOpen className={`h-4 w-4 ${aboutOpen ? 'text-white' : 'text-[#2D6A4F]'}`} />
          <span className="hidden sm:inline">{t.aboutBtn}</span>
        </button>

        <button
          type="button"
          onClick={onToggleLanguage}
          aria-label="Toggle language"
          className="flex items-center gap-1.5 rounded-lg border border-[#E0DDD4] bg-white px-3 py-1.5 text-sm font-semibold text-[#1C2420] transition-colors hover:bg-[#F5F4EF] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Globe className="h-4 w-4 text-[#4D5952]" />
          {t.langToggle}
        </button>
      </div>
    </header>
  );
};

