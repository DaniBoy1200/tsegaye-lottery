import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  Car,
  Clock,
  MapPin,
  Moon,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import {
  CarLottery,
  DEFAULT_LOTTERY_TERMS,
  MAX_PARTICIPANTS_PER_LOTTERY,
  formatTicketNumber3,
  getTimeRemaining,
} from '../data/lotteries';
import { Language, TRANSLATIONS, formatCurrency } from '../i18n/translations';

interface ActiveLotteriesProps {
  lang: Language;
  lotteries: CarLottery[];
  savedIds: string[];
  onToggleSave: (id: string) => void;
  onJoinRaffle: (lottery: CarLottery) => void;
  isDark: boolean;
  onToggleTheme: () => void;
}

export function isCustomerVisibleLottery(lottery: CarLottery): boolean {
  const normalizedName = lottery.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const hasAssignedOperator =
    'operatorEmail' in lottery &&
    typeof lottery.operatorEmail === 'string' &&
    lottery.operatorEmail.trim().length > 0;
  const isRemovedToyotaRound =
    lottery.id.toLowerCase() === 'land-cruiser-2024' ||
    normalizedName.startsWith('toyota land cruiser 2024');

  return (
    (lottery.status ?? 'active') === 'active' &&
    normalizedName.includes('land cruiser') &&
    hasAssignedOperator &&
    !isRemovedToyotaRound
  );
}

function LiveCountdown({ targetIso, lang }: { targetIso: string; lang: Language }) {
  const [timeLeft, setTimeLeft] = useState(() => getTimeRemaining(targetIso));
  const t = TRANSLATIONS[lang].lotteries;

  useEffect(() => {
    const timer = window.setInterval(() => {
      setTimeLeft(getTimeRemaining(targetIso));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [targetIso]);

  if (timeLeft.expired) {
    return (
      <span className="font-mono-tabular text-xs font-medium text-red-600 dark:text-red-400">
        {t.drawClosed}
      </span>
    );
  }

  const pad = (n: number) => String(n).padStart(2, '0');

  return (
    <div className="flex items-center gap-1.5 font-mono-tabular text-xs sm:text-sm font-semibold text-slate-900 dark:text-amber-400">
      <Clock className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
      <span>{pad(timeLeft.days)}{t.days}</span>
      <span className="text-slate-400 dark:text-zinc-600">:</span>
      <span>{pad(timeLeft.hours)}{t.hours}</span>
      <span className="text-slate-400 dark:text-zinc-600">:</span>
      <span>{pad(timeLeft.minutes)}{t.mins}</span>
      <span className="text-slate-400 dark:text-zinc-600">:</span>
      <span>{pad(timeLeft.seconds)}{t.secs}</span>
    </div>
  );
}

function LotteryCard({
  lang,
  lottery,
  isSaved,
  onToggleSave,
  onJoinRaffle,
}: {
  lang: Language;
  lottery: CarLottery;
  isSaved: boolean;
  onToggleSave: (id: string) => void;
  onJoinRaffle: (lottery: CarLottery) => void;
}) {
  const [imgError, setImgError] = useState(false);
  const t = TRANSLATIONS[lang].lotteries;
  const nav = TRANSLATIONS[lang].nav;
  const drawClosed =
    lottery.status !== 'active' ||
    (lottery.drawDateIso && Date.parse(lottery.drawDateIso) <= Date.now());

  const totalTickets = Math.min(lottery.totalTickets, MAX_PARTICIPANTS_PER_LOTTERY);
  const ticketsRemaining = Math.max(0, totalTickets - lottery.ticketsSold);
  const soldPercent = Math.min(
    100,
    Math.round((lottery.ticketsSold / totalTickets) * 1000) / 10
  );
  const soldLeftText = t.soldLeftBadge
    .replace('{sold}', lottery.ticketsSold.toLocaleString('en-US'))
    .replace('{total}', totalTickets.toLocaleString('en-US'))
    .replace('{left}', ticketsRemaining.toLocaleString('en-US'));

  return (
    <article className="group rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5">
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100 dark:bg-zinc-900">
        {!imgError ? (
          <img
            src={lottery.image}
            alt={`${lottery.name} ${lottery.trim}`}
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-slate-200 to-slate-300 dark:from-zinc-900 dark:to-zinc-800 p-6 text-center">
            <Car className="h-12 w-12 text-slate-500 dark:text-zinc-500 mb-2" aria-hidden="true" />
            <span className="text-sm font-medium text-slate-700 dark:text-zinc-300">
              {lottery.name}
            </span>
          </div>
        )}

        <button
          type="button"
          onClick={() => onToggleSave(lottery.id)}
          aria-label={isSaved ? `Remove ${lottery.name} from saved` : `Save ${lottery.name}`}
          className="absolute top-3 right-3 flex h-10 w-10 items-center justify-center rounded-lg border border-white/20 bg-black/60 text-white backdrop-blur-sm hover:bg-black/80 transition-colors cursor-pointer"
        >
          <Bookmark
            className={`h-4 w-4 ${isSaved ? 'fill-amber-400 text-amber-400' : 'text-white'}`}
          />
        </button>

        {lottery.permitNumber && (
          <div className="absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-md border border-emerald-400/40 bg-black/75 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 backdrop-blur-sm">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
            <span className="font-mono-tabular">
              {t.permitBadge}: {lottery.permitNumber}
            </span>
          </div>
        )}
      </div>

      <div className="p-6 flex flex-1 flex-col justify-between gap-5">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
              <span>{lottery.category}</span>
              <span aria-hidden="true">·</span>
              <span>{lottery.drawDateDisplay}</span>
              {lottery.startingTicketNumber && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular font-semibold text-emerald-700 dark:text-emerald-400">
                    #{formatTicketNumber3(Number(lottery.startingTicketNumber) || 1)}+
                  </span>
                </>
              )}
            </div>
          </div>

          <h3 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            {lottery.name}
          </h3>
          <p className="text-sm text-slate-600 dark:text-zinc-400 mt-1">
            {lottery.trim}
            {lottery.carModelYear ? ` · ${lottery.carModelYear}` : ''}
          </p>
          {lottery.inspectionLocation && (
            <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-zinc-400">
              <MapPin className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
              <span>
                {t.inspectionLabel}: <strong className="font-medium text-slate-700 dark:text-zinc-300">{lottery.inspectionLocation}</strong>
              </span>
            </p>
          )}
          <details className="mt-3 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-[#090B0E] px-3 py-2">
            <summary className="cursor-pointer text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              Terms &amp; Conditions
            </summary>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-zinc-400">
              {lottery.terms?.trim() || DEFAULT_LOTTERY_TERMS}
            </p>
          </details>

          <div className="mt-4 flex items-center justify-between gap-3 border-y border-slate-100 dark:border-zinc-800/80 py-3">
            <div>
              <span className="block text-xs text-slate-500 dark:text-zinc-400">
                {t.marketValue}
              </span>
              <span className="font-mono-tabular text-base font-semibold text-slate-900 dark:text-white">
                {lottery.marketValueDisplay || formatCurrency(lottery.marketValueEtb, lang)}
              </span>
            </div>
            <div className="text-right">
              <span className="block text-xs text-slate-500 dark:text-zinc-400">
                {t.ticketPrice}
              </span>
              <span className="font-mono-tabular text-lg font-bold text-emerald-600 dark:text-emerald-400">
                {formatCurrency(lottery.ticketPriceEtb, lang)}
              </span>
            </div>
          </div>

          <div className="mt-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-1.5">
              <span className="font-medium text-slate-700 dark:text-zinc-300">
                {soldLeftText}
              </span>
              <span className="font-mono-tabular font-semibold text-slate-900 dark:text-white">
                {soldPercent}% {t.soldPercent}
              </span>
            </div>
            <div
              className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-zinc-800"
              role="progressbar"
              aria-valuenow={soldPercent}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-600 to-amber-500 transition-all duration-300"
                style={{ width: `${soldPercent}%` }}
              />
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
              <div>
                <span className="block text-slate-500 dark:text-zinc-500">{t.total}</span>
                <span className="font-mono-tabular font-semibold text-slate-800 dark:text-zinc-200">
                  {totalTickets.toLocaleString('en-US')}
                </span>
              </div>
              <div>
                <span className="block text-slate-500 dark:text-zinc-500">{t.sold}</span>
                <span className="font-mono-tabular font-semibold text-slate-800 dark:text-zinc-200">
                  {lottery.ticketsSold.toLocaleString('en-US')}
                </span>
              </div>
              <div className="text-right">
                <span className="block text-slate-500 dark:text-zinc-500">{t.remaining}</span>
                <span className="font-mono-tabular font-semibold text-amber-600 dark:text-amber-400">
                  {ticketsRemaining.toLocaleString('en-US')}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100 dark:border-zinc-800/80 flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="block text-xs text-slate-500 dark:text-zinc-500 mb-0.5">
              {t.countdown}
            </span>
            <LiveCountdown targetIso={lottery.drawDateIso} lang={lang} />
          </div>

          <button
            type="button"
            onClick={() => onJoinRaffle(lottery)}
            disabled={drawClosed}
            className="inline-flex items-center justify-center rounded-lg bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50 px-5 py-2.5 text-sm font-semibold text-white transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            {nav.buyTicket}
          </button>
        </div>
      </div>
    </article>
  );
}

export const ActiveLotteries: React.FC<ActiveLotteriesProps> = ({
  lang,
  lotteries,
  savedIds,
  onToggleSave,
  onJoinRaffle,
  isDark,
  onToggleTheme,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<
    'all' | 'under-400' | 'closing-soon' | 'flagship'
  >('all');
  const [sortBy, setSortBy] = useState<'draw-soonest' | 'progress-high' | 'price-low'>(
    'draw-soonest'
  );
  const t = TRANSLATIONS[lang].lotteries;

  const filteredLotteries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = lotteries.filter((item) => {
      if (!isCustomerVisibleLottery(item)) return false;

      const matchesQuery =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.trim.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q);

      if (!matchesQuery) return false;

      if (activeFilter === 'under-400') {
        return item.ticketPriceEtb < 400;
      }
      if (activeFilter === 'closing-soon') {
        return item.ticketsSold / Math.min(item.totalTickets, MAX_PARTICIPANTS_PER_LOTTERY) >= 0.75;
      }
      if (activeFilter === 'flagship') {
        return item.category === 'Flagship SUV';
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'draw-soonest') {
        return new Date(a.drawDateIso).getTime() - new Date(b.drawDateIso).getTime();
      }
      if (sortBy === 'progress-high') {
        return (
          b.ticketsSold / Math.min(b.totalTickets, MAX_PARTICIPANTS_PER_LOTTERY) -
          a.ticketsSold / Math.min(a.totalTickets, MAX_PARTICIPANTS_PER_LOTTERY)
        );
      }
      return a.ticketPriceEtb - b.ticketPriceEtb;
    });
  }, [lotteries, searchQuery, activeFilter, sortBy]);

  return (
    <section
      id="lotteries"
      className="py-16 sm:py-20 bg-slate-50 dark:bg-[#090B0E] border-b border-slate-200 dark:border-zinc-800/80"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-8">
          <div className="max-w-2xl">
            <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400 mb-2">
              {t.kicker}
            </p>
            <h2
              className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white"
              style={{ textWrap: 'balance' }}
            >
              {t.title}
            </h2>
            <p className="mt-2.5 text-base text-slate-600 dark:text-zinc-400">
              {t.subtitle}
            </p>
          </div>

          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex items-center gap-2 self-start md:self-auto rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-[#11151B] px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {isDark ? (
              <>
                <Sun className="h-4 w-4 text-amber-400" aria-hidden="true" />
                <span>{t.lightMode}</span>
              </>
            ) : (
              <>
                <Moon className="h-4 w-4 text-slate-700" aria-hidden="true" />
                <span>{t.darkMode}</span>
              </>
            )}
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] p-4 mb-8 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="relative flex-1 max-w-md">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 dark:text-zinc-500"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.searchPlaceholder}
              aria-label={t.searchPlaceholder}
              className="w-full rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-[#090B0E] pl-10 pr-4 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 dark:bg-[#090B0E] p-1 border border-slate-200 dark:border-zinc-800">
              {(
                [
                  { id: 'all', label: t.filterAll },
                  { id: 'flagship', label: t.filterFlagship },
                  { id: 'under-400', label: t.filterUnder400 },
                  { id: 'closing-soon', label: t.filterClosing },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveFilter(tab.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    activeFilter === tab.id
                      ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <SlidersHorizontal
                className="h-4 w-4 text-slate-400 dark:text-zinc-500 shrink-0"
                aria-hidden="true"
              />
              <select
                value={sortBy}
                onChange={(e) =>
                  setSortBy(
                    e.target.value as 'draw-soonest' | 'progress-high' | 'price-low'
                  )
                }
                aria-label="Sort lotteries"
                className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-[#090B0E] px-3 py-2 text-xs font-medium text-slate-700 dark:text-zinc-200 focus:border-emerald-500 focus:outline-none cursor-pointer"
              >
                <option value="draw-soonest">{t.sortSoonest}</option>
                <option value="progress-high">{t.sortProgress}</option>
                <option value="price-low">{t.sortPrice}</option>
              </select>
            </div>
          </div>
        </div>

        {filteredLotteries.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] p-12 text-center">
            <p className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              {t.noResultsTitle}
            </p>
            <p className="mt-1 text-sm text-slate-500 dark:text-zinc-400">
              {t.noResultsDesc}
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setActiveFilter('all');
              }}
              className="mt-4 inline-flex items-center justify-center rounded-lg bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-sm font-medium text-white transition-colors cursor-pointer"
            >
              {t.resetFilters}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-8">
            {filteredLotteries.map((lottery) => (
              <LotteryCard
                key={lottery.id}
                lang={lang}
                lottery={lottery}
                isSaved={savedIds.includes(lottery.id)}
                onToggleSave={onToggleSave}
                onJoinRaffle={onJoinRaffle}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
