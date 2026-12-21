import React from 'react';
import { Smartphone, Ticket, Wallet } from 'lucide-react';
import { Language, TRANSLATIONS } from '../i18n/translations';

interface HowItWorksProps {
  lang: Language;
}

const ICONS = [Smartphone, Ticket, Wallet];
const ACCENTS = [
  'text-emerald-600 dark:text-emerald-400',
  'text-amber-600 dark:text-amber-400',
  'text-red-600 dark:text-red-400',
];

export const HowItWorks: React.FC<HowItWorksProps> = ({ lang }) => {
  const t = TRANSLATIONS[lang].howItWorks;

  return (
    <section
      id="how-it-works"
      className="py-16 sm:py-20 bg-slate-50 dark:bg-[#090B0E] border-b border-slate-200 dark:border-zinc-800/80"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl mb-12">
          <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400 mb-2">
            {t.kicker}
          </p>
          <h2
            className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white"
            style={{ textWrap: 'balance' }}
          >
            {t.title}
          </h2>
          <p className="mt-3 text-base text-slate-600 dark:text-zinc-400 leading-relaxed">
            {t.subtitle}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-8">
          {t.steps.map((item, idx) => {
            const Icon = ICONS[idx];
            const accent = ACCENTS[idx];
            return (
              <div
                key={item.step}
                className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] p-6 sm:p-8 flex flex-col justify-between transition-transform duration-200 hover:-translate-y-0.5"
              >
                <div>
                  <div className="flex items-center justify-between mb-6">
                    <span className="font-mono-tabular text-sm font-semibold text-slate-400 dark:text-zinc-500">
                      {t.stepLabel} {item.step}
                    </span>
                    <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900">
                      <Icon className={`h-5 w-5 ${accent}`} aria-hidden="true" />
                    </div>
                  </div>

                  <h3 className="font-display text-xl font-semibold text-slate-900 dark:text-white mb-4">
                    {item.step}. {item.title}
                  </h3>

                  <ul className="space-y-2.5 text-sm text-slate-700 dark:text-zinc-300 mb-5">
                    {item.highlights.map((line) => (
                      <li key={line} className="flex items-start gap-2.5">
                        <span
                          className="mt-1.5 h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0"
                          aria-hidden="true"
                        />
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <p className="pt-4 border-t border-slate-100 dark:border-zinc-800/80 text-xs sm:text-sm text-slate-500 dark:text-zinc-400 leading-relaxed">
                  {item.detail}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
