import React from 'react';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
import type { TranslationDictionary } from '../i18n/translations';

interface AboutPageProps {
  onBack: () => void;
  onOpenCalibration: () => void;
  t: TranslationDictionary;
}

export const AboutPage: React.FC<AboutPageProps> = ({
  onBack,
  onOpenCalibration,
  t,
}) => {
  return (
    <div className="field-scroll flex-1 overflow-y-auto bg-[#F5F4EF]">
      <div className="mx-auto max-w-3xl px-5 py-8 sm:px-8 sm:py-10">
        {/* Top return action */}
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCD8CD] bg-white px-3.5 py-2 text-sm font-semibold text-[#1C2420] transition-colors hover:bg-[#EFECE4] cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4 text-[#2D6A4F]" />
          {t.aboutBackBtn}
        </button>

        {/* Page Header */}
        <header className="mt-6 border-b border-[#DCD8CD] pb-7">
          <h1 className="notoserifcjktc_regular text-2xl font-bold tracking-tight text-[#1C2420] sm:text-[28px]">
            {t.aboutTitle}
          </h1>
          <p className="mt-3 text-base leading-relaxed text-[#4D5952]">
            {t.aboutSubtitle}
          </p>
        </header>

        {/* Quick 3-Step Guide */}
        <section className="border-b border-[#DCD8CD] py-8">
          <h2 className="notoserifcjktc_regular text-lg font-semibold text-[#1C2420]">
            {t.aboutQuickStepsTitle}
          </h2>
          <div className="mt-5 grid grid-cols-1 gap-6 md:grid-cols-3">
            {t.aboutQuickSteps.map((item) => (
              <div key={item.step} className="space-y-2">
                <div className="font-mono-tabular text-sm font-bold text-[#2D6A4F]">
                  {item.step}
                </div>
                <h3 className="notoserifcjktc_regular text-base font-semibold text-[#1C2420]">
                  {item.title}
                </h3>
                <p className="text-[15px] leading-relaxed text-[#4D5952]">
                  {item.desc}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Centralized Technical Methodology & Scientific Caveats */}
        <div className="divide-y divide-[#DCD8CD]">
          {t.aboutSections.map((section) => (
            <section key={section.title} className="py-8">
              <h2 className="notoserifcjktc_regular text-lg font-semibold text-[#1C2420]">
                {section.title}
              </h2>
              <div className="mt-3.5 space-y-3.5">
                {section.paragraphs.map((p, idx) => (
                  <p
                    key={idx}
                    className="text-[15px] leading-relaxed text-[#3E4A44]"
                  >
                    {p}
                  </p>
                ))}
              </div>
              {section.bullets && section.bullets.length > 0 && (
                <ul className="mt-4 space-y-2.5 pl-5 text-[15px] leading-relaxed text-[#3E4A44] list-disc marker:text-[#2D6A4F]">
                  {section.bullets.map((bullet, idx) => (
                    <li key={idx}>{bullet}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>

        {/* Built-in Accuracy Audit Callout & Bottom Return Action */}
        <section className="mt-2 rounded-xl border border-[#DCD8CD] bg-white p-6">
          <h2 className="notoserifcjktc_regular text-lg font-semibold text-[#1C2420]">
            {t.aboutAuditCtaTitle}
          </h2>
          <p className="mt-2 text-[15px] leading-relaxed text-[#4D5952]">
            {t.aboutAuditCtaDesc}
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onOpenCalibration}
              className="inline-flex items-center gap-2 rounded-lg bg-[#2D6A4F] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#23533D] cursor-pointer"
            >
              <CheckCircle2 className="h-4 w-4" />
              {t.aboutAuditCtaBtn}
            </button>
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCD8CD] bg-[#FAF9F6] px-4 py-2.5 text-sm font-semibold text-[#1C2420] transition-colors hover:bg-[#EFECE4] cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
              {t.aboutBackBtn}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
