import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Language, TRANSLATIONS } from '../i18n/translations';

interface FaqSectionProps {
  lang: Language;
}

export const FaqSection: React.FC<FaqSectionProps> = ({ lang }) => {
  const t = TRANSLATIONS[lang].faq;
  const [openId, setOpenId] = useState<string>(t.items[0].id);

  return (
    <section
      id="faq"
      className="py-16 sm:py-20 bg-slate-50 dark:bg-[#090B0E] border-b border-slate-200 dark:border-zinc-800/80"
    >
      <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
        <div className="mb-10">
          <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400 mb-2">
            {t.kicker}
          </p>
          <h2
            className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white"
            style={{ textWrap: 'balance' }}
          >
            {t.title}
          </h2>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-zinc-800 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] overflow-hidden">
          {t.items.map((item) => {
            const isOpen = openId === item.id;
            return (
              <div key={item.id}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenId(isOpen ? '' : item.id)}
                  className="flex w-full items-center justify-between gap-4 px-6 py-5 text-left hover:bg-slate-50 dark:hover:bg-zinc-900/50 transition-colors cursor-pointer"
                >
                  <span className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white">
                    {item.question}
                  </span>
                  <ChevronDown
                    className={`h-5 w-5 text-slate-500 dark:text-zinc-400 shrink-0 transition-transform duration-200 ${
                      isOpen ? 'rotate-180 text-emerald-600 dark:text-emerald-400' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>
                {isOpen && (
                  <div className="px-6 pb-5 text-sm sm:text-base text-slate-600 dark:text-zinc-400 leading-relaxed">
                    {item.answer}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
