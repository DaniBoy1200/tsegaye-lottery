import React, { useMemo } from 'react';
import { Award } from 'lucide-react';
import {
  DrawRoundResultRecord,
  OfficialLiveDrawState,
  PrizeRecord,
  PurchasedTicketRecord,
  RecentWinner,
  VerifiedParticipantEntry,
  CarLottery,
} from '../data/lotteries';
import { Language } from '../i18n/translations';

interface RecentWinnersProps {
  lang: Language;
  winners: RecentWinner[];
  orders: PurchasedTicketRecord[];
  lotteries?: CarLottery[];
  prizes?: PrizeRecord[];
  drawResults?: DrawRoundResultRecord[];
  officialDraw?: OfficialLiveDrawState | null;
  verifiedParticipants?: VerifiedParticipantEntry[];
}

export const RecentWinners: React.FC<RecentWinnersProps> = ({
  lang,
  winners,
  lotteries = [],
  officialDraw = null,
}) => {
  const copy = {
    en: {
      title: 'Official Winners',
      subtitle: 'Published winners from completed, verified draws.',
      empty: 'No official draw winners posted yet. Winners will appear here immediately after the live draw.',
      ticket: 'Winning Ticket',
      draw: 'Draw',
    },
    am: {
      title: 'ኦፊሴላዊ አሸናፊዎች',
      subtitle: 'ከተጠናቀቁ እና ከተረጋገጡ ዕጣዎች የተለጠፉ አሸናፊዎች።',
      empty: 'እስካሁን ኦፊሴላዊ የዕጣ አሸናፊዎች አልተለጠፉም። የቀጥታ ዕጣው ካለቀ በኋላ አሸናፊዎች እዚህ ይታያሉ።',
      ticket: 'አሸናፊ ትኬት',
      draw: 'ዕጣ',
    },
    om: {
      title: 'Mo’attoota Ofiishalaa',
      subtitle: 'Mo’attoota carraa xumuramee fi mirkanaa’e irraa maxxanfaman.',
      empty: 'Ammas mo’attonni carraa ifaa hin maxxanfamin. Carraan booda mo’attoonni kallattiin asitti mul’atu.',
      ticket: 'Tikeetii Mo’atamaa',
      draw: 'Carraa',
    },
  }[lang];

  const officialWinners = useMemo(() => {
    const drawnIds = new Set(
      lotteries.filter((lottery) => lottery.status === 'drawn').map((lottery) => lottery.id)
    );
    const officialTicketIds = new Set<string>();
    if (officialDraw?.lotteryId && drawnIds.has(officialDraw.lotteryId)) {
      for (const prize of officialDraw.prizeWinners || []) {
        if (prize.winningTicketId) officialTicketIds.add(prize.winningTicketId);
      }
    }
    return winners.filter(
      (winner) =>
        winner.winningTicketId &&
        officialTicketIds.has(winner.winningTicketId) &&
        Boolean(winner.ticketNumber) &&
        Boolean(winner.auditRef)
    );
  }, [winners, lotteries, officialDraw]);

  return (
    <section id="winners" className="py-16 sm:py-20 bg-slate-50 dark:bg-[#090B0E] border-b border-slate-200 dark:border-zinc-800/80">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl mb-10">
          <h2 className="font-display text-3xl sm:text-4xl font-bold text-slate-900 dark:text-white">{copy.title}</h2>
          <p className="mt-3 text-base text-slate-600 dark:text-zinc-400">{copy.subtitle}</p>
        </div>

        {officialWinners.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] p-8 text-center text-sm text-slate-600 dark:text-zinc-400">
            {copy.empty}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {officialWinners.map((winner) => (
              <article key={winner.id} className="rounded-2xl border border-amber-400/30 bg-white dark:bg-[#11151B] p-5">
                <div className="mb-4 flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-300">
                    <Award className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="font-display font-bold text-slate-900 dark:text-white">{winner.participantName || winner.maskedName}</p>
                    <p className="text-xs text-slate-500 dark:text-zinc-400">{winner.carWon}</p>
                  </div>
                </div>
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  <div><dt className="text-xs text-slate-500 dark:text-zinc-400">{copy.ticket}</dt><dd className="mt-1 font-mono font-bold text-emerald-600 dark:text-emerald-300">#{winner.ticketNumber}</dd></div>
                  <div><dt className="text-xs text-slate-500 dark:text-zinc-400">{copy.draw}</dt><dd className="mt-1 text-slate-700 dark:text-zinc-300">{winner.drawDate}</dd></div>
                </dl>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
