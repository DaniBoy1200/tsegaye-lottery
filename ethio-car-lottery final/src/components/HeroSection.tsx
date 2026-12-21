import React, { useState } from 'react';
import { ArrowRight, Car, ShieldCheck } from 'lucide-react';
import { HERO_BANNER_IMAGE } from '../data/lotteries';
import { Language, TRANSLATIONS, formatCurrency } from '../i18n/translations';

interface HeroSectionProps {
  lang: Language;
  startingTicketPriceEtb: number;
  onJoinNow: () => void;
  onViewLotteries: () => void;
}

export const HeroSection: React.FC<HeroSectionProps> = ({
  lang,
  startingTicketPriceEtb,
  onJoinNow,
  onViewLotteries,
}) => {
  const [imgError, setImgError] = useState(false);
  const t = TRANSLATIONS[lang].hero;

  return (
    <section id="top" className="app-hero relative w-full max-w-full overflow-hidden bg-[#090B0E] text-white">
      <div className="relative min-h-[560px] lg:min-h-[640px] w-full max-w-full flex items-center">
        {!imgError ? (
          <img
            src={HERO_BANNER_IMAGE}
            alt="Luxury 2024 Toyota Land Cruiser and executive SUVs showcased in an architectural pavilion"
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="absolute inset-0 h-full w-full max-w-full object-cover object-center"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-[#090B0E] via-[#111922] to-[#0D1A15] flex items-center justify-end pr-16">
            <Car className="h-48 w-48 text-zinc-800" aria-hidden="true" />
          </div>
        )}

        <div
          className="absolute inset-0 bg-gradient-to-r from-[#090B0E] via-[#090B0E]/82 to-[#090B0E]/35"
          aria-hidden="true"
        />
        <div
          className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-[#090B0E] to-transparent"
          aria-hidden="true"
        />

        <div className="app-hero-content relative z-10 mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8 py-16 lg:py-24">
          <div className="max-w-2xl">
            <p className="text-xs sm:text-sm font-medium tracking-wide text-amber-400 mb-4 flex flex-wrap items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
              <span>{t.badge1}</span>
              <span aria-hidden="true" className="text-zinc-500">·</span>
              <span>{t.badge2}</span>
              <span aria-hidden="true" className="text-zinc-500">·</span>
              <span>{t.badge3}</span>
            </p>

            <h1
              className="font-display font-bold tracking-tight text-white leading-[1.08] mb-5"
              style={{
                fontSize: 'clamp(2.25rem, 4vw, 3.75rem)',
                textWrap: 'balance',
              }}
            >
              {t.headline}
            </h1>

            <p className="text-base sm:text-lg text-zinc-300 leading-relaxed max-w-xl mb-8">
              {t.subheadline}
            </p>

            <div className="app-hero-actions flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={onJoinNow}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 px-6 py-3.5 text-sm sm:text-base font-semibold text-white transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                <span>{t.joinNow}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={onViewLotteries}
                className="inline-flex items-center justify-center rounded-lg border border-zinc-600 bg-zinc-900/70 hover:bg-zinc-800 hover:border-zinc-500 px-6 py-3.5 text-sm sm:text-base font-medium text-white backdrop-blur-sm transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
              >
                {t.viewLotteries}
              </button>
            </div>

            <div className="mt-10 pt-6 border-t border-zinc-800/80 grid grid-cols-1 sm:grid-cols-3 gap-5 sm:gap-8 max-w-2xl text-sm">
              <div>
                <p className="text-zinc-400 text-xs">{t.startingTicket}</p>
                <p className="font-mono-tabular text-base sm:text-lg font-semibold text-white mt-0.5 whitespace-nowrap">
                  {formatCurrency(startingTicketPriceEtb, lang)}
                </p>
              </div>
              <div>
                <p className="text-zinc-400 text-xs">{t.paymentGateway}</p>
                <p className="text-base sm:text-lg font-semibold text-amber-400 mt-0.5 whitespace-nowrap">
                  CBE &amp; Telebirr
                </p>
              </div>
              <div>
                <p className="text-zinc-400 text-xs">{t.serviceFee}</p>
                <p className="font-mono-tabular text-base sm:text-lg font-semibold text-emerald-400 mt-0.5 whitespace-nowrap">
                  {t.serviceFeeValue}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
