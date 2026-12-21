import React, { useState } from 'react';
import { Facebook, Instagram, Send, Share2, X } from 'lucide-react';
import { Language, TRANSLATIONS } from '../i18n/translations';

type PolicyModalType = 'privacy' | 'terms' | null;

interface FooterProps {
  lang: Language;
  onSelectSection: (section: string) => void;
}

export const Footer: React.FC<FooterProps> = ({ lang, onSelectSection }) => {
  const [policyModal, setPolicyModal] = useState<PolicyModalType>(null);
  const t = TRANSLATIONS[lang].footer;
  const brand = TRANSLATIONS[lang].brand;

  const sectionHref = (section: string) => `/?section=${section}&lang=${lang}`;
  const handleLinkClick = (e: React.MouseEvent, section: string) => {
    e.preventDefault();
    onSelectSection(section);
  };

  return (
    <footer className="bg-slate-100 dark:bg-[#090B0E] text-slate-600 dark:text-zinc-400">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-14">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8 pb-10 border-b border-slate-200 dark:border-zinc-800">
          <div className="md:col-span-5 space-y-3">
            <span className="font-display text-xl font-bold text-slate-900 dark:text-white block">
              {brand}
            </span>
            <p className="text-sm leading-relaxed max-w-md">{t.description}</p>
            <div className="flex items-center gap-3 pt-2">
              <a
                href={sectionHref('contact')}
                onClick={(e) => handleLinkClick(e, 'contact')}
                aria-label="Telegram channel"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 dark:border-zinc-800 hover:border-emerald-500 text-slate-600 dark:text-zinc-300 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
              </a>
              <a
                href={sectionHref('contact')}
                onClick={(e) => handleLinkClick(e, 'contact')}
                aria-label="Facebook page"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 dark:border-zinc-800 hover:border-emerald-500 text-slate-600 dark:text-zinc-300 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors"
              >
                <Facebook className="h-4 w-4" aria-hidden="true" />
              </a>
              <a
                href={sectionHref('contact')}
                onClick={(e) => handleLinkClick(e, 'contact')}
                aria-label="Instagram profile"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 dark:border-zinc-800 hover:border-emerald-500 text-slate-600 dark:text-zinc-300 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors"
              >
                <Instagram className="h-4 w-4" aria-hidden="true" />
              </a>
              <a
                href={sectionHref('contact')}
                onClick={(e) => handleLinkClick(e, 'contact')}
                aria-label="Share Yoni Car Ekub"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 dark:border-zinc-800 hover:border-emerald-500 text-slate-600 dark:text-zinc-300 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors"
              >
                <Share2 className="h-4 w-4" aria-hidden="true" />
              </a>
            </div>
          </div>

          <div className="md:col-span-3 space-y-2.5 text-sm">
            <p className="font-semibold text-slate-900 dark:text-white mb-3">
              {t.platformCol}
            </p>
            <a
              href={sectionHref('how-it-works')}
              onClick={(e) => handleLinkClick(e, 'how-it-works')}
              className="block hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              {t.about}
            </a>
            <a
              href={sectionHref('lotteries')}
              onClick={(e) => handleLinkClick(e, 'lotteries')}
              className="block hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              {t.activeLotteries}
            </a>
            <a
              href={sectionHref('winners')}
              onClick={(e) => handleLinkClick(e, 'winners')}
              className="block hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              {t.recentWinners}
            </a>
            <a
              href={sectionHref('faq')}
              onClick={(e) => handleLinkClick(e, 'faq')}
              className="block hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              {t.faq}
            </a>
          </div>

          <div className="md:col-span-4 space-y-2.5 text-sm">
            <p className="font-semibold text-slate-900 dark:text-white mb-3">
              {t.legalCol}
            </p>
            <button
              type="button"
              onClick={() => setPolicyModal('privacy')}
              className="block text-left hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
            >
              {t.privacy}
            </button>
            <button
              type="button"
              onClick={() => setPolicyModal('terms')}
              className="block text-left hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
            >
              {t.terms}
            </button>
            <a
              href={sectionHref('rules')}
              onClick={(e) => handleLinkClick(e, 'rules')}
              className="block hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              {t.rules}
            </a>
          </div>
        </div>

        <div className="pt-8 space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] p-4 text-xs leading-relaxed">
            <strong className="text-slate-900 dark:text-white font-semibold">
              {t.disclaimerTitle}
            </strong>{' '}
            {t.disclaimerBody}
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500 dark:text-zinc-500">
            <span>{t.copyright}</span>
            <span>{t.auditedNote}</span>
          </div>
        </div>
      </div>

      {policyModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-zinc-800 pb-3">
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                {policyModal === 'privacy' ? t.privacy : t.terms}
              </h3>
              <button
                type="button"
                onClick={() => setPolicyModal(null)}
                aria-label="Close legal dialog"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="text-sm text-slate-600 dark:text-zinc-300 space-y-3 leading-relaxed">
              {(policyModal === 'privacy' ? t.privacyParagraphs : t.termsParagraphs).map(
                (paragraph, idx) => (
                  <p key={idx}>{paragraph}</p>
                )
              )}
            </div>
          </div>
        </div>
      )}
    </footer>
  );
};
