import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Bookmark,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  LogOut,
  Mail,
  Plus,
  ShieldCheck,
  Smartphone,
  Ticket,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import {
  CarLottery,
  CustomerProfile,
  CustomerSessionState,
  SmsReceiptRecord,
  formatCombinationBracket,
  formatPendingExpiryRemaining,
  isPaidOrder,
  parseTicketNumber001To2000,
} from '../data/lotteries';
import { Language, TRANSLATIONS, formatCurrency } from '../i18n/translations';
import { MemberDirectoryRound, MembersTicketHistory } from './MembersTicketHistory';
import {
  DigitalTicketCardPayload,
  downloadDigitalTicketPng,
} from '../lib/qrAndTicketCard';
import { OfficialTicketCard } from './OfficialTicketCard';

interface UserDashboardProps {
  lang: Language;
  smsReceipts: SmsReceiptRecord[];
  lotteries: CarLottery[];
  savedIds: string[];
  customerSession?: CustomerProfile | null;
  customerTickets?: CustomerSessionState | null;
  onOpenAuth?: (tab?: 'login' | 'register') => void;
  onLogout?: () => void;
  onJoinRaffle: (lottery: CarLottery) => void;
  onToggleSave: (id: string) => void;
  onOpenTelebirrCheckout?: (orderId: string) => void;
  onMarkMessageRead?: (messageId?: string, markAll?: boolean) => void;
}

export const UserDashboard: React.FC<UserDashboardProps> = ({
  lang,
  smsReceipts,
  lotteries,
  savedIds,
  customerSession,
  customerTickets,
  onOpenAuth,
  onLogout,
  onJoinRaffle,
  onToggleSave,
  onOpenTelebirrCheckout,
  onMarkMessageRead,
}) => {
  const [activeTab, setActiveTab] = useState<'tickets' | 'payments' | 'saved'>(
    'tickets'
  );
  const [myTicketsFilter, setMyTicketsFilter] = useState<'all' | 'pending' | 'sold'>('all');
  const t = TRANSLATIONS[lang].dashboard;
  const authT = TRANSLATIONS[lang].customerAuth;
  const tbT = TRANSLATIONS[lang].telebirrCheckout;
  const [memberRounds, setMemberRounds] = useState<MemberDirectoryRound[]>([]);
  const [memberHistoryLoading, setMemberHistoryLoading] = useState(Boolean(customerSession));
  const [memberHistoryError, setMemberHistoryError] = useState('');

  useEffect(() => {
    if (!customerSession) {
      setMemberRounds([]);
      setMemberHistoryLoading(false);
      setMemberHistoryError('');
      return;
    }

    let active = true;
    setMemberHistoryLoading(true);
    setMemberHistoryError('');
    fetch('/api/members-by-lottery?view=customer', { credentials: 'same-origin' })
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(data.detail || 'Unable to load member ticket history.');
        }
        if (active) {
          setMemberRounds(Array.isArray(data.rounds) ? data.rounds : []);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setMemberHistoryError(
            error instanceof Error ? error.message : 'Unable to load member ticket history.'
          );
        }
      })
      .finally(() => {
        if (active) setMemberHistoryLoading(false);
      });

    return () => {
      active = false;
    };
  }, [customerSession?.phoneNumber]);
  const joinLabel = TRANSLATIONS[lang].lotteries.joinRaffle;

  const scopedOrders = customerSession ? customerTickets?.orders ?? [] : [];
  const scopedSmsReceipts = customerSession ? smsReceipts : [];

  const paidTickets = scopedOrders.filter((rec) => isPaidOrder(rec));
  const totalTicketsCount = paidTickets.reduce(
    (sum, rec) => sum + rec.ticketNumbers.length,
    0
  );
  const totalSpent = paidTickets.reduce((sum, rec) => sum + rec.totalPaidEtb, 0);
  const savedLotteries = lotteries.filter((l) => savedIds.includes(l.id));

  const pendingEntries = customerTickets?.pendingTickets ?? [];
  const soldEntries = customerTickets?.soldTickets ?? [];
  const rejectedOrders = useMemo(() => {
    if (customerTickets?.rejectedOrders && customerTickets.rejectedOrders.length > 0) {
      return customerTickets.rejectedOrders;
    }
    return scopedOrders.filter((rec) => rec.status === 'FAILED');
  }, [customerTickets?.rejectedOrders, scopedOrders]);
  const customerMessages = customerTickets?.messages ?? [];
  const unreadMessageCount = customerTickets?.unreadMessageCount ?? 0;
  if (!customerSession) {
    return (
      <section
        id="dashboard"
        className="py-16 sm:py-20 bg-white dark:bg-[#0D1015] border-b border-slate-200 dark:border-zinc-800/80"
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="rounded-2xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-[#11151B] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <p className="text-sm text-slate-600 dark:text-zinc-300">
              {authT.signInToViewTickets}
            </p>
            {onOpenAuth && (
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="inline-flex items-center justify-center rounded-lg bg-emerald-600 hover:bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-white cursor-pointer"
              >
                {TRANSLATIONS[lang].nav.loginRegister}
              </button>
            )}
          </div>
        </div>
      </section>
    );
  }
  const visibleEntries = [
    ...(myTicketsFilter !== 'sold'
      ? pendingEntries.map((entry) => ({ ...entry, kind: 'pending' as const }))
      : []),
    ...(myTicketsFilter !== 'pending'
      ? soldEntries.map((entry) => ({ ...entry, kind: 'sold' as const }))
      : []),
  ];

  return (
    <section
      id="dashboard"
      className="py-16 sm:py-20 bg-white dark:bg-[#0D1015] border-b border-slate-200 dark:border-zinc-800/80"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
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

          {lotteries.length > 0 && (
            <button
              type="button"
              onClick={() => onJoinRaffle(lotteries[0])}
              className="inline-flex items-center gap-2 self-start md:self-auto rounded-lg bg-emerald-600 hover:bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{t.buyNew}</span>
            </button>
          )}
        </div>

        <div className="mb-8">
          <MembersTicketHistory
            lang={lang}
            rounds={memberRounds}
            loading={memberHistoryLoading}
            error={memberHistoryError}
          />
        </div>

        {/* Member Account & Dedicated My Tickets Panel */}
        <div
          id="my-tickets"
          className="mb-8 rounded-2xl border border-emerald-500/30 bg-slate-50 dark:bg-[#11151B] overflow-hidden"
        >
          <div className="border-b border-slate-200 dark:border-zinc-800 px-6 py-4 bg-white dark:bg-[#090B0E] flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0">
                <Ticket className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  {authT.myTicketsTitle}
                </h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  {authT.myTicketsSubtitle}
                </p>
              </div>
            </div>

            {customerSession ? (
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs">
                  <span className="text-slate-500 dark:text-zinc-400 mr-1.5">
                    {authT.loggedInAs}:
                  </span>
                  <strong className="text-emerald-700 dark:text-emerald-300">
                    {customerSession.participantName}
                  </strong>
                  <span className="font-mono-tabular text-slate-600 dark:text-zinc-300 ml-1.5">
                    ({customerSession.phoneNumber})
                  </span>
                </div>
                {lotteries.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onJoinRaffle(lotteries[0])}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{authT.buyMoreTickets}</span>
                  </button>
                )}
                {onLogout && (
                  <button
                    type="button"
                    onClick={onLogout}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-[#11151B] hover:border-red-500/50 hover:text-red-600 dark:hover:text-red-400 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-zinc-300 transition-colors cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{authT.logoutBtn}</span>
                  </button>
                )}
              </div>
            ) : (
              onOpenAuth && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenAuth('login')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-xs sm:text-sm font-semibold text-white transition-colors cursor-pointer"
                  >
                    <UserCheck className="h-4 w-4" aria-hidden="true" />
                    <span>{authT.loginTab}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenAuth('register')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/50 bg-emerald-500/10 hover:bg-emerald-500/20 px-4 py-2 text-xs sm:text-sm font-semibold text-emerald-700 dark:text-emerald-300 transition-colors cursor-pointer"
                  >
                    <UserPlus className="h-4 w-4" aria-hidden="true" />
                    <span>{authT.registerTab}</span>
                  </button>
                </div>
              )
            )}
          </div>

          <div className="p-6">
            {!customerSession ? (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-zinc-700 bg-white dark:bg-[#090B0E] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <p className="text-sm text-slate-600 dark:text-zinc-300">
                  {authT.signInToViewTickets}
                </p>
                {onOpenAuth && (
                  <button
                    type="button"
                    onClick={() => onOpenAuth('login')}
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <UserCheck className="h-4 w-4" aria-hidden="true" />
                    <span>{TRANSLATIONS[lang].nav.loginRegister}</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 font-semibold text-amber-700 dark:text-amber-300">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {authT.pendingTicketsCount}:{' '}
                        <strong className="font-mono-tabular">{pendingEntries.length}</strong>
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 font-semibold text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {authT.soldTicketsCount}:{' '}
                        <strong className="font-mono-tabular">{soldEntries.length}</strong>
                      </span>
                    </span>
                  </div>

                  <div className="inline-flex rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#090B0E] p-0.5 text-xs">
                    {(
                      [
                        { id: 'all', label: `${authT.filterAll} (${pendingEntries.length + soldEntries.length})` },
                        { id: 'pending', label: `${authT.filterPending} (${pendingEntries.length})` },
                        { id: 'sold', label: `${authT.filterSold} (${soldEntries.length})` },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setMyTicketsFilter(f.id)}
                        className={`rounded-md px-3 py-1.5 font-semibold transition-colors cursor-pointer ${
                          myTicketsFilter === f.id
                            ? 'bg-emerald-600 text-white'
                            : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {visibleEntries.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#090B0E] p-6 text-center space-y-2">
                    <p className="text-sm font-semibold text-slate-800 dark:text-zinc-200">
                      {authT.noCustomerTickets}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-zinc-400">
                      {authT.noCustomerTicketsDesc}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-5">
                    {myTicketsFilter !== 'sold' && pendingEntries.length > 0 && (
                      <div className="space-y-2.5">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            {authT.pendingReviewListTitle} ({pendingEntries.length})
                          </span>
                        </h4>
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                          {pendingEntries.map((item, idx) => {
                            const holdInfo = formatPendingExpiryRemaining(
                              item.expiresAtIso,
                              item.purchasedAtMs
                            );
                            return (
                              <div
                                key={`${item.orderId}-${item.ticketNumber}-${idx}`}
                                className="rounded-xl border border-amber-500/35 bg-white dark:bg-[#090B0E] p-4 flex items-center justify-between gap-3"
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span className="font-mono-tabular text-base font-bold text-amber-600 dark:text-amber-400">
                                      {item.displayTicket}
                                    </span>
                                    <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-zinc-400">
                                      {item.orderId}
                                    </span>
                                  </div>
                                  <p className="text-xs font-semibold text-slate-900 dark:text-white truncate mt-1">
                                    {item.carName}
                                  </p>
                                  <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                                    {item.drawDateDisplay}
                                  </p>
                                  <p className="mt-1 font-mono-tabular text-[11px] font-semibold text-amber-600 dark:text-amber-300">
                                    {authT.expiresInLabel}: {holdInfo.label}
                                  </p>
                                </div>
                                <div className="text-right shrink-0 flex flex-col items-end gap-1">
                                  <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold border border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400">
                                    <Clock className="h-3 w-3" aria-hidden="true" />
                                    <span>{authT.pendingBadge}</span>
                                  </span>
                                  <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-zinc-400">
                                    {item.paymentChannel || 'Telebirr'} · {item.telebirrRef}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {myTicketsFilter !== 'pending' && soldEntries.length > 0 && (
                      <div className="space-y-2.5">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            {authT.confirmedOrderListTitle} ({soldEntries.length})
                          </span>
                        </h4>
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                          {soldEntries.map((item, idx) => {
                            const ticketCodeClean = item.ticketNumber.replace(/^#/, '');
                            const ticketId = item.ticketId || `${item.orderId}-${ticketCodeClean}`;
                            const linkedLottery = lotteries.find((entry) => entry.id === item.lotteryId);
                            const cardPayload: DigitalTicketCardPayload = {
                              orderId: item.orderId,
                              ticketId,
                              ticketNumber: ticketCodeClean,
                              participantName:
                                item.participantName || customerSession.participantName,
                              maskedPhone: item.maskedPhone || customerSession.maskedPhone,
                              carName: item.carName,
                              drawDateDisplay: item.drawDateDisplay,
                              paymentChannel: item.paymentChannel || 'Telebirr',
                              transactionRef: item.telebirrRef,
                              totalPaidEtb: item.totalPaidEtb,
                              approvedAt:
                                item.approvedAt || item.paidAt || item.purchasedAt || 'Verified',
                              vehicleImageUrl: linkedLottery?.image,
                              drawStatus:
                                linkedLottery?.status === 'drawn'
                                  ? 'Draw complete'
                                  : linkedLottery?.status === 'paused'
                                    ? 'Draw paused'
                                    : 'Draw scheduled',
                              verificationCode: ticketId,
                            };

                            return (
                              <OfficialTicketCard
                                key={`${item.orderId}-${item.ticketNumber}-${idx}`}
                                ticket={cardPayload}
                              />
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {rejectedOrders.length > 0 && (
                  <div className="mt-4 rounded-xl border border-red-500/30 bg-red-50/60 dark:bg-red-950/20 p-4 space-y-2.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-red-700 dark:text-red-300 flex items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {authT.declinedOrderListTitle} ({rejectedOrders.length})
                      </span>
                    </h4>
                    <div className="space-y-2">
                      {rejectedOrders.map((rej) => (
                        <div
                          key={rej.id}
                          className="rounded-lg border border-red-500/25 bg-white dark:bg-[#090B0E] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono-tabular font-semibold text-slate-900 dark:text-white">
                                {rej.id}
                              </span>
                              <span className="inline-flex items-center rounded border border-red-500/40 bg-red-500/10 px-2 py-0.5 text-[10px] font-bold uppercase text-red-700 dark:text-red-300">
                                {authT.declinedBadge}
                              </span>
                              <span>
                                · {rej.carName} ({rej.ticketNumbers.map(formatCombinationBracket).join(', ')})
                              </span>
                            </div>
                            {rej.rejectionReason && (
                              <p className="text-[11px] text-red-600 dark:text-red-400 mt-1">
                                {authT.rejectionReasonLabel}: {rej.rejectionReason}
                              </p>
                            )}
                          </div>
                          <span className="font-mono-tabular text-[11px] font-semibold text-red-600 dark:text-red-400">
                            {rej.telebirrRef}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* In-System Operator Messages Inbox */}
                <div
                  id="customer-messages"
                  className="mt-5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#090B0E] p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-zinc-800 pb-3">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0">
                        <Mail className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div>
                        <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                          <span>{authT.messagesTitle}</span>
                          {unreadMessageCount > 0 && (
                            <span className="inline-flex items-center rounded-full bg-red-600 px-2 py-0.5 font-mono-tabular text-[10px] font-bold text-white">
                              {unreadMessageCount} {authT.unreadMessagesLabel}
                            </span>
                          )}
                        </h4>
                        <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                          {authT.messagesSubtitle}
                        </p>
                      </div>
                    </div>
                    {unreadMessageCount > 0 && onMarkMessageRead && (
                      <button
                        type="button"
                        onClick={() => onMarkMessageRead(undefined, true)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-[#11151B] hover:border-emerald-500 px-3 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-zinc-200 cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
                        <span>{authT.markAllReadBtn}</span>
                      </button>
                    )}
                  </div>

                  {customerMessages.length === 0 ? (
                    <div className="py-4 text-center space-y-1">
                      <p className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                        {authT.noMessages}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-zinc-500">
                        {authT.noMessagesDesc}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                      {customerMessages.map((msg) => {
                        const isDeclined = msg.type === 'ORDER_DECLINED';
                        return (
                          <div
                            key={msg.id}
                            className={`rounded-lg border p-3 text-xs space-y-1.5 ${
                              isDeclined
                                ? 'border-red-500/35 bg-red-50/60 dark:bg-red-950/20'
                                : 'border-emerald-500/35 bg-emerald-50/50 dark:bg-emerald-950/15'
                            } ${msg.read ? 'opacity-80' : ''}`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                                    isDeclined
                                      ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                                      : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  }`}
                                >
                                  {isDeclined ? (
                                    <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                                  ) : (
                                    <Bell className="h-3 w-3" aria-hidden="true" />
                                  )}
                                  <span>{msg.title}</span>
                                </span>
                                {msg.orderId && (
                                  <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-zinc-400">
                                    {msg.orderId}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="text-[10px] text-slate-500 dark:text-zinc-400">
                                  {msg.createdAt}
                                </span>
                                {!msg.read && onMarkMessageRead && (
                                  <button
                                    type="button"
                                    onClick={() => onMarkMessageRead(msg.id, false)}
                                    className="rounded border border-emerald-500/40 bg-white dark:bg-[#11151B] px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600 hover:text-white cursor-pointer"
                                  >
                                    {authT.markReadBtn}
                                  </button>
                                )}
                              </div>
                            </div>
                            <p className="text-slate-700 dark:text-zinc-200 leading-relaxed">
                              {msg.body}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-[#11151B] overflow-hidden">
          <div className="border-b border-slate-200 dark:border-zinc-800 p-6 grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0">
                <UserCheck className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  {t.verifiedAccount}
                </p>
                <p className="font-mono-tabular text-sm font-semibold text-slate-900 dark:text-white">
                  {customerSession
                    ? `${customerSession.participantName} · ${customerSession.phoneNumber}`
                    : '+251 911 482 910'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 shrink-0">
                <Ticket className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  {t.activeTicketsLabel}
                </p>
                <p className="font-mono-tabular text-sm font-semibold text-slate-900 dark:text-white">
                  {totalTicketsCount} {t.confirmedEntries}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 shrink-0">
                <CreditCard className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  {t.totalContrib}
                </p>
                <p className="font-mono-tabular text-sm font-semibold text-slate-900 dark:text-white">
                  {formatCurrency(totalSpent, lang)}
                </p>
              </div>
            </div>
          </div>

          <div className="border-b border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#090B0E] px-6 py-3 flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'tickets', label: `${t.tabTickets} (${totalTicketsCount})` },
                { id: 'payments', label: `${t.tabPayments} (${scopedOrders.length})` },
                { id: 'saved', label: `${t.tabSaved} (${savedLotteries.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`rounded-lg px-3.5 py-2 text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === tab.id
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="p-6">
            {activeTab === 'tickets' && (
              <div className="space-y-4">
                {scopedOrders.map((record) => (
                  <div
                    key={record.id}
                    className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#090B0E] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
                        {record.participantName && (
                          <>
                            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                              {record.participantName}
                            </span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <span className="font-mono-tabular font-semibold text-slate-700 dark:text-zinc-300">
                          {record.id}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{record.drawDateDisplay}</span>
                      </div>
                      <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white mt-1">
                        {record.carName}
                      </h3>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        {record.ticketNumbers.map((num, idx) => {
                          const ticketIdx = record.ticketIndexNumbers?.[idx];
                          const showIdxPrefix =
                            ticketIdx &&
                            ticketIdx.replace(/^#/, '') !== String(num || '').replace(/^#/, '');
                          return (
                            <span
                              key={num}
                              className="font-mono-tabular text-xs font-semibold text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 rounded-md px-2.5 py-1"
                            >
                              {showIdxPrefix
                                ? `${parseTicketNumber001To2000(ticketIdx) ?? ticketIdx} · `
                                : ''}
                              {formatCombinationBracket(num)}
                            </span>
                          );
                        })}
                      </div>
                      {record.rejectionReason && (
                        <p className="mt-2 text-xs font-medium text-red-600 dark:text-red-400">
                          {authT.rejectionReasonLabel}: {record.rejectionReason}
                        </p>
                      )}
                      {(record.senderAccountNumber || record.receiptUrl || record.paymentChannel) && (
                        <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-zinc-400">
                          {record.paymentChannel && (
                            <span className="font-mono-tabular">
                              {authT.channelLabel}:{' '}
                              <strong className="text-slate-700 dark:text-zinc-200">
                                {record.paymentChannel}
                              </strong>
                            </span>
                          )}
                          {record.senderAccountNumber && (
                            <span className="font-mono-tabular">
                              {TRANSLATIONS[lang].checkout.senderAccountSummaryLabel}:{' '}
                              <strong className="text-slate-700 dark:text-zinc-200">
                                {record.senderAccountNumber}
                              </strong>
                            </span>
                          )}
                          {record.receiptUrl && (
                            <a
                              href={record.receiptUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                            >
                              {TRANSLATIONS[lang].portal.viewReceipt} (
                              {record.receiptFilename || 'receipt'})
                            </a>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="sm:text-right flex sm:flex-col items-center sm:items-end justify-between gap-2">
                      {record.status === 'PENDING' ? (
                        <div className="flex flex-col sm:items-end gap-1.5">
                          <span className="inline-flex items-center gap-1.5 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-xs font-semibold text-amber-600 dark:text-amber-400">
                            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {record.receiptUrl
                                ? TRANSLATIONS[lang].checkout.pendingApprovalBadge
                                : 'PENDING'}
                            </span>
                          </span>
                          <span className="font-mono-tabular text-[11px] text-amber-600 dark:text-amber-300">
                            {formatPendingExpiryRemaining(record.expiresAtIso, record.purchasedAtMs).label}
                          </span>
                          {!record.receiptUrl && onOpenTelebirrCheckout && (
                            <button
                              type="button"
                              onClick={() => onOpenTelebirrCheckout(record.id)}
                              className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                            >
                              {tbT.authorizeBtn} →
                            </button>
                          )}
                        </div>
                      ) : record.status === 'FAILED' ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-600 dark:text-red-400">
                          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{authT.declinedBadge}</span>
                        </span>
                      ) : (
                        <div className="flex flex-col sm:items-end gap-1.5">
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{authT.soldBadge}</span>
                          </span>
                          {record.ticketNumbers[0] && (
                            <button
                              type="button"
                              onClick={() =>
                                downloadDigitalTicketPng({
                                  orderId: record.id,
                                  ticketId: record.ticketIds?.[0] || record.id,
                                  ticketNumber: record.ticketNumbers[0].replace(/^#/, ''),
                                  participantName:
                                    record.participantName ||
                                    customerSession?.participantName ||
                                    'Verified Buyer',
                                  maskedPhone: record.maskedPhone,
                                  carName: record.carName,
                                  drawDateDisplay: record.drawDateDisplay,
                                  paymentChannel: record.paymentChannel || 'Telebirr',
                                  transactionRef: record.transactionRef || record.telebirrRef,
                                  totalPaidEtb: record.totalPaidEtb,
                                  approvedAt:
                                    record.approvedAt || record.paidAt || record.purchasedAt,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600 hover:text-white transition-colors cursor-pointer"
                            >
                              <Download className="h-3 w-3" aria-hidden="true" />
                              <span>{authT.downloadTicketPng}</span>
                            </button>
                          )}
                        </div>
                      )}
                      <span className="font-mono-tabular text-sm font-semibold text-slate-900 dark:text-white">
                        {formatCurrency(record.totalPaidEtb, lang)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {activeTab === 'payments' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 dark:border-zinc-800 text-xs text-slate-500 dark:text-zinc-400">
                    <tr>
                      <th className="py-3 pr-4 font-medium">{t.colRef}</th>
                      <th className="py-3 px-4 font-medium">{t.colVehicle}</th>
                      <th className="py-3 px-4 font-medium">{t.colTickets}</th>
                      <th className="py-3 px-4 font-medium">{t.colServiceFee}</th>
                      <th className="py-3 px-4 font-medium">{t.colTotalPaid}</th>
                      <th className="py-3 pl-4 font-medium text-right">{t.colDate}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-zinc-800 text-slate-700 dark:text-zinc-300">
                    {scopedOrders.map((rec) => (
                      <tr key={rec.id}>
                        <td
                          className={`py-3.5 pr-4 font-mono-tabular text-xs font-semibold ${
                            rec.status === 'PENDING'
                              ? 'text-amber-600 dark:text-amber-400'
                              : rec.status === 'FAILED'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {rec.telebirrRef}{' '}
                          <span className="ml-1 text-[10px] uppercase">
                            (
                            {rec.status === 'FAILED'
                              ? authT.declinedBadge
                              : isPaidOrder(rec)
                              ? authT.soldBadge
                              : rec.status}
                            )
                          </span>
                        </td>
                        <td className="py-3.5 px-4 font-medium text-slate-900 dark:text-white">
                          {rec.carName}
                        </td>
                        <td className="py-3.5 px-4 font-mono-tabular text-xs">
                          {rec.ticketNumbers.length}
                        </td>
                        <td className="py-3.5 px-4 font-mono-tabular text-xs">
                          {formatCurrency(rec.serviceFeeEtb, lang)}
                        </td>
                        <td className="py-3.5 px-4 font-mono-tabular font-semibold text-slate-900 dark:text-white">
                          {formatCurrency(rec.totalPaidEtb, lang)}
                        </td>
                        <td className="py-3.5 pl-4 text-xs text-slate-500 dark:text-zinc-400 text-right">
                          {rec.purchasedAt}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {activeTab === 'saved' && (
              <div>
                {savedLotteries.length === 0 ? (
                  <div className="py-10 text-center">
                    <Bookmark
                      className="mx-auto h-8 w-8 text-slate-400 dark:text-zinc-600 mb-2"
                      aria-hidden="true"
                    />
                    <p className="text-sm font-medium text-slate-700 dark:text-zinc-300">
                      {t.noSaved}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-zinc-500 mt-1">
                      {t.noSavedDesc}
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {savedLotteries.map((car) => (
                      <div
                        key={car.id}
                        className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#090B0E] p-4 flex items-center justify-between gap-4"
                      >
                        <div>
                          <h3 className="font-display font-semibold text-slate-900 dark:text-white">
                            {car.name}
                          </h3>
                          <p className="font-mono-tabular text-xs text-emerald-600 dark:text-emerald-400 mt-0.5">
                            {formatCurrency(car.ticketPriceEtb, lang)} · {car.drawDateDisplay}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => onToggleSave(car.id)}
                            className="rounded-lg border border-slate-200 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                          >
                            {t.remove}
                          </button>
                          <button
                            type="button"
                            onClick={() => onJoinRaffle(car)}
                            className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
                          >
                            {joinLabel}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="border-t border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#090B0E] p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h3 className="font-display text-base sm:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Smartphone
                    className="h-4 w-4 text-emerald-600 dark:text-emerald-400"
                    aria-hidden="true"
                  />
                  <span>{t.smsSectionTitle}</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                  {t.smsSectionDesc}
                </p>
              </div>
              <span className="font-mono-tabular text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                {scopedSmsReceipts.length} {t.smsDeliveredBadge}
              </span>
            </div>

            <div className="space-y-3">
              {scopedSmsReceipts.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-zinc-500 py-4">
                  {t.smsEmpty}
                </p>
              ) : (
                scopedSmsReceipts.slice(0, 8).map((sms) => (
                  <div
                    key={sms.id}
                    className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-[#11151B] p-4 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono-tabular text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                          {t.smsDeliveredBadge}
                        </span>
                        <span className="font-mono-tabular font-semibold text-slate-900 dark:text-white">
                          {sms.phoneNumber}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="font-mono-tabular text-emerald-700 dark:text-emerald-400">
                          {sms.telebirrRef}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                        {sms.sentAt}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-zinc-300">
                      <span>
                        {t.smsTicketIds}:{' '}
                        <strong className="font-mono-tabular text-amber-600 dark:text-amber-400">
                          {sms.ticketIds.join(', ')}
                        </strong>
                      </span>
                      <span>·</span>
                      <span>
                        {t.smsNumbers}:{' '}
                        <strong className="font-mono-tabular text-emerald-700 dark:text-emerald-300">
                          {sms.combinations.join(', ')}
                        </strong>
                      </span>
                    </div>
                    <p className="font-mono-tabular text-xs text-slate-700 dark:text-zinc-300 bg-white dark:bg-[#090B0E] rounded-lg border border-slate-200 dark:border-zinc-800 px-3 py-2">
                      {sms.message}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
