import React, { useEffect, useMemo, useState } from 'react';
import { Bell, CheckCircle2, Clock, CreditCard, Download, LogOut, Plus, Printer, ReceiptText, Search, Ticket, User } from 'lucide-react';
import {
  CarLottery,
  CustomerProfile,
  CustomerSessionState,
  PurchasedTicketRecord,
  SmsReceiptRecord,
  isPaidOrder,
} from '../data/lotteries';
import { Language, TRANSLATIONS, formatCurrency as formatEtb } from '../i18n/translations';
import { MemberDirectoryRound, MembersTicketHistory } from './MembersTicketHistory';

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

const copy = {
  en: {
    title: 'Customer Dashboard',
    subtitle: 'Track your active ticket numbers, Telebirr receipts, and saved vehicle draws in one verified account.',
    buyNew: '+ Buy New Ticket',
    myTickets: 'My Tickets',
    myTicketsSubtitle: 'All Pending and Sold ticket numbers (0001–2000) linked to your phone number.',
    signedIn: 'Signed in as',
    buyMore: '+ Buy More Tickets',
    logout: 'Logout',
    pending: 'Pending Tickets',
    sold: 'Sold Tickets',
    all: 'All',
    pendingReview: 'Pending Receipt Review',
    confirmed: 'Confirmed / Sold',
    profile: 'Customer Information',
    name: 'Full Name',
    phone: 'Phone Number',
    account: 'Account ID',
    email: 'Email',
    notifications: 'Notifications & Messages',
    notificationsSubtitle: 'Payment updates and announcements from the lottery team.',
    noNotifications: 'No notifications yet — Payment updates and announcements appear here.',
    activeTickets: 'Active Draw Tickets',
    confirmedEntries: 'Confirmed Entries',
    contributions: 'Total Telebirr Contributions',
    tabTickets: 'My Active Tickets',
    tabReceipts: 'Telebirr Receipts',
    tabSaved: 'Saved Vehicles',
    viewReceipt: 'View Receipt',
    pendingStatus: 'PENDING - Awaiting Operator Approval',
    confirmedStatus: 'CONFIRMED',
    sender: 'Sender Account',
    noTickets: 'No tickets found.',
  },
  am: {
    title: 'የደንበኛ ዳሽቦርድ',
    subtitle: 'የትኬት ቁጥሮችዎን፣ የቴሌብር ደረሰኞችዎን እና የተቀመጡ የመኪና ዕጣዎችን በአንድ የተረጋገጠ መለያ ይከታተሉ።',
    buyNew: '+ አዲስ ትኬት ይግዙ',
    myTickets: 'የእኔ ትኬቶች',
    myTicketsSubtitle: 'ከስልክ ቁጥርዎ ጋር የተገናኙ በመጠባበቅ እና የተሸጡ ትኬት ቁጥሮች (0001–2000)።',
    signedIn: 'የገባው',
    buyMore: '+ ተጨማሪ ትኬቶች ይግዙ',
    logout: 'ውጣ',
    pending: 'በመጠባበቅ ያሉ ትኬቶች',
    sold: 'የተሸጡ ትኬቶች',
    all: 'ሁሉም',
    pendingReview: 'የማረጋገጫ ደረሰኝ ግምገማ',
    confirmed: 'የተረጋገጠ / ተሸጧል',
    profile: 'የደንበኛ መረጃ',
    name: 'ሙሉ ስም',
    phone: 'ስልክ ቁጥር',
    account: 'መለያ መታወቂያ',
    email: 'ኢሜይል',
    notifications: 'ማሳወቂያዎች እና መልዕክቶች',
    notificationsSubtitle: 'ከሎተሪ ቡድኑ የክፍያ ማሻሻያዎች እና ማስታወቂያዎች።',
    noNotifications: 'እስካሁን ማሳወቂያ የለም — የክፍያ ማሻሻያዎች እና ማስታወቂያዎች እዚህ ይታያሉ።',
    activeTickets: 'ንቁ የዕጣ ትኬቶች',
    confirmedEntries: 'የተረጋገጡ ተሳታፊዎች',
    contributions: 'ጠቅላላ የቴሌብር ክፍያ',
    tabTickets: 'የእኔ ንቁ ትኬቶች',
    tabReceipts: 'የቴሌብር ደረሰኞች',
    tabSaved: 'የተቀመጡ መኪኖች',
    viewReceipt: 'ደረሰኝ ይመልከቱ',
    pendingStatus: 'በመጠባበቅ ላይ - የኦፕራተር ማረጋገጫ',
    confirmedStatus: 'የተረጋገጠ',
    sender: 'የላኪ መለያ',
    noTickets: 'ትኬቶች አልተገኙም።',
  },
  om: {
    title: 'Daashboordii Maamilaa',
    subtitle: 'Lakkoofsa tikeetii, nagahee Telebirr fi konkolaataa olkaa’ame tokkummaan herrega mirkanaa’e keessatti hordofi.',
    buyNew: '+ Tikeetii Haaraa Biti',
    myTickets: 'Tikeetota Koo',
    myTicketsSubtitle: 'Lakkoofsota tikeetii eegaa fi gurgurame (0001–2000) lakkoofsa bilbilaa keetiin walqabatan.',
    signedIn: 'Seensaa',
    buyMore: '+ Tikeetota Dabalataa Biti',
    logout: 'Ba’i',
    pending: 'Tikeetota Eegaa',
    sold: 'Tikeetota Gurgurame',
    all: 'Hunda',
    pendingReview: 'Gorsaa Nagahee Kaffaltii',
    confirmed: 'Mirkanaa’e / Gurgurame',
    profile: 'Odeeffannoo Maamilaa',
    name: 'Maqaa Guutuu',
    phone: 'Lakkoofsa Bilbilaa',
    account: 'ID Herregaa',
    email: 'Imeelii',
    notifications: 'Beeksisa fi Ergaawwan',
    notificationsSubtitle: 'Odeeffannoo kaffaltii fi beeksisa garee carraa.',
    noNotifications: 'Beeksisonni hin jiran — Odeeffannoo kaffaltii fi beeksisotni asitti mul’atu.',
    activeTickets: 'Tikeetota Carraa Jiran',
    confirmedEntries: 'Hirmaannaa Mirkanaa’e',
    contributions: 'Kaffaltii Telebirr Waliigalaa',
    tabTickets: 'Tikeetota Jiran',
    tabReceipts: 'Nagahee Telebirr',
    tabSaved: 'Konkolaataa Olkaa’ame',
    viewReceipt: 'Nagahee Ilaali',
    pendingStatus: 'EEGAA – Mirkaneessa Ooppireetaraa',
    confirmedStatus: 'MIRKANAA’E',
    sender: 'Herrega Ergaa',
    noTickets: 'Tikeetonni hin argamne.',
  },
};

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
  const t = copy[lang];
  const [filter, setFilter] = useState<'all' | 'pending' | 'sold'>('all');
  const [tab, setTab] = useState<'tickets' | 'receipts' | 'saved'>('tickets');
  const [receiptOrder, setReceiptOrder] = useState<PurchasedTicketRecord | null>(null);
  const [memberRounds, setMemberRounds] = useState<MemberDirectoryRound[]>([]);
  const [memberLoading, setMemberLoading] = useState(false);
  const [memberError, setMemberError] = useState('');
  const orders = customerTickets?.orders ?? [];
  const pending = customerTickets?.pendingTickets ?? [];
  const sold = customerTickets?.soldTickets ?? [];
  const messages = customerTickets?.messages ?? [];

  useEffect(() => {
    if (!customerSession) return;
    let active = true;
    setMemberLoading(true);
    fetch('/api/members-by-lottery?view=customer', { credentials: 'same-origin' })
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.detail || 'Unable to load ticket history.');
        if (active) setMemberRounds(Array.isArray(data.rounds) ? data.rounds : []);
      })
      .catch((error: unknown) => {
        if (active) setMemberError(error instanceof Error ? error.message : 'Unable to load ticket history.');
      })
      .finally(() => active && setMemberLoading(false));
    return () => { active = false; };
  }, [customerSession?.id]);

  if (!customerSession) {
    return (
      <section id="dashboard" className="py-16 bg-white dark:bg-[#0D1015]">
        <div className="mx-auto max-w-5xl px-4">
          <button type="button" onClick={() => onOpenAuth?.('login')} className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white">
            {TRANSLATIONS[lang].nav.loginRegister}
          </button>
        </div>
      </section>
    );
  }

  const paidOrders = orders.filter(isPaidOrder);
  const activeCount = paidOrders.reduce((sum, order) => sum + order.ticketNumbers.length, 0);
  const totalContributions = paidOrders.reduce((sum, order) => sum + (order.totalPaidEtb || 0), 0);
  const savedLotteries = lotteries.filter((lottery) => savedIds.includes(lottery.id));

  const statusForOrder = (order: PurchasedTicketRecord) =>
    isPaidOrder(order) ? 'sold' : order.status === 'PENDING' ? 'pending' : 'reserved';

  return (
    <section id="dashboard" className="py-10 sm:py-14 bg-white dark:bg-[#0D1015]">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <h2 className="font-display text-3xl sm:text-4xl font-bold text-slate-900 dark:text-white">{t.title}</h2>
            <p className="mt-2 max-w-2xl text-sm text-slate-600 dark:text-zinc-400">{t.subtitle}</p>
          </div>
          {lotteries[0] && (
            <button type="button" onClick={() => onJoinRaffle(lotteries[0])} className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2.5 text-sm font-bold text-zinc-950 hover:bg-amber-400">
              <Plus className="h-4 w-4" /> {t.buyNew}
            </button>
          )}
        </div>

        <article className="overflow-hidden rounded-2xl border border-emerald-500/30 bg-slate-50 dark:bg-[#11151B]">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-zinc-800">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"><Ticket className="h-5 w-5" /></div>
              <div><h3 className="font-display text-lg font-bold">{t.myTickets}</h3><p className="text-xs text-slate-500 dark:text-zinc-400">{t.myTicketsSubtitle}</p></div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs"><span className="text-slate-500 dark:text-zinc-400">{t.signedIn}: </span><strong>{customerSession.participantName}</strong> ({customerSession.phoneNumber})</span>
              {lotteries[0] && <button type="button" onClick={() => onJoinRaffle(lotteries[0])} className="rounded-lg bg-amber-500 px-3 py-2 text-xs font-bold text-zinc-950">{t.buyMore}</button>}
              {onLogout && <button type="button" onClick={onLogout} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold dark:border-zinc-700">{t.logout}</button>}
            </div>
          </div>
          <div className="p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex gap-2">
                <span className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300">{t.pending}: <strong>{pending.length}</strong></span>
                <span className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300">{t.sold}: <strong>{sold.length}</strong></span>
              </div>
              <div className="flex rounded-lg border border-slate-200 p-1 dark:border-zinc-700">
                {(['all', 'pending', 'sold'] as const).map((value) => (
                  <button key={value} type="button" onClick={() => setFilter(value)} className={`rounded-md px-3 py-1.5 text-xs font-semibold ${filter === value ? 'bg-emerald-600 text-white' : 'text-slate-600 dark:text-zinc-400'}`}>
                    {value === 'all' ? t.all : value === 'pending' ? (lang === 'am' ? 'በመጠባበቅ ላይ' : lang === 'om' ? 'Eegaa Jira' : 'Pending') : (lang === 'am' ? 'የተሸጠ' : lang === 'om' ? 'Gurgurame' : 'Sold')}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {(filter === 'sold' ? [] : pending).concat(filter === 'pending' ? [] : sold).map((item) => {
                const status = 'status' in item && item.status === 'PAID' ? 'sold' : 'pending';
                return (
                  <article key={`${item.orderId}-${item.ticketNumber}`} className="rounded-xl border border-slate-200 bg-white p-4 dark:border-zinc-800 dark:bg-[#090B0E]">
                    <div className="flex items-start justify-between gap-2">
                      <span data-status={status} className="rounded-md border px-2 py-1 font-mono text-base font-bold">#{String(item.ticketNumber).replace(/^#/, '')}</span>
                      <span className={`rounded px-2 py-0.5 text-[10px] font-bold ${status === 'pending' ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300' : 'bg-red-500/15 text-red-700 dark:text-red-300'}`}>{status === 'pending' ? (lang === 'am' ? 'በመጠባበቅ ላይ' : lang === 'om' ? 'Eegaa Jira' : 'Pending') : (lang === 'am' ? 'የተሸጠ' : lang === 'om' ? 'Gurgurame' : 'Sold')}</span>
                    </div>
                    <p className="mt-3 text-xs font-mono text-slate-500 dark:text-zinc-400">{item.orderId}</p>
                    <p className="mt-1 text-sm font-semibold">{item.carName}</p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">{item.drawDateDisplay}</p>
                    <p className="mt-2 text-xs text-slate-500 dark:text-zinc-400">{item.paymentChannel || 'Telebirr'}</p>
                  </article>
                );
              })}
            </div>
            {pending.length + sold.length === 0 && <p className="rounded-xl border border-dashed p-6 text-center text-sm text-slate-500 dark:border-zinc-700">{t.noTickets}</p>}
          </div>
        </article>

        <article className="rounded-2xl border border-slate-200 p-5 dark:border-zinc-800">
          <h3 className="flex items-center gap-2 font-display text-lg font-bold"><Bell className="h-5 w-5 text-emerald-500" /> {t.notifications}</h3>
          <p className="mt-1 text-sm text-slate-500 dark:text-zinc-400">{t.notificationsSubtitle}</p>
          {messages.length === 0 ? <p className="mt-4 text-sm text-slate-500 dark:text-zinc-400">{t.noNotifications}</p> : (
            <div className="mt-4 space-y-2">{messages.map((message) => (
              <button key={message.id} type="button" onClick={() => onMarkMessageRead?.(message.id)} className="w-full rounded-xl border border-slate-200 p-3 text-left dark:border-zinc-800">
                <p className="text-sm font-semibold">{message.title}</p><p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">{message.body}</p>
              </button>
            ))}</div>
          )}
        </article>

        <MembersTicketHistory lang={lang} rounds={memberRounds} loading={memberLoading} error={memberError} />

        <article className="overflow-hidden rounded-2xl border border-slate-200 dark:border-zinc-800">
          <div className="grid grid-cols-1 gap-4 border-b border-slate-200 p-5 md:grid-cols-3 dark:border-zinc-800">
            <div><p className="text-xs text-slate-500 dark:text-zinc-400">{t.profile}</p><p className="mt-1 font-semibold">{customerSession.participantName} · {customerSession.phoneNumber}</p></div>
            <div><p className="text-xs text-slate-500 dark:text-zinc-400">{t.activeTickets}</p><p className="mt-1 font-mono font-semibold">{activeCount} {t.confirmedEntries}</p></div>
            <div><p className="text-xs text-slate-500 dark:text-zinc-400">{t.contributions}</p><p className="mt-1 font-mono font-semibold">{formatEtb(totalContributions, lang)}</p></div>
          </div>
          <div className="flex gap-2 border-b border-slate-200 p-3 dark:border-zinc-800">
            {(['tickets', 'receipts', 'saved'] as const).map((value) => (
              <button key={value} type="button" onClick={() => setTab(value)} className={`rounded-lg px-3 py-2 text-xs font-semibold ${tab === value ? 'bg-emerald-600 text-white' : 'text-slate-600 dark:text-zinc-400'}`}>
                {value === 'tickets' ? `${t.tabTickets} (${activeCount})` : value === 'receipts' ? `${t.tabReceipts} (${orders.length})` : `${t.tabSaved} (${savedLotteries.length})`}
              </button>
            ))}
          </div>
          <div className="p-5">
            {tab === 'tickets' && (
              <div className="grid gap-3">
                {orders.map((order) => (
                  <div key={order.id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200 p-4 dark:border-zinc-800">
                    <div><p className="text-xs text-slate-500 dark:text-zinc-400">{order.participantName} · {order.id} · {order.drawDateDisplay}</p><p className="mt-1 font-semibold">{order.carName}</p><div className="mt-2 flex flex-wrap gap-2">{order.ticketNumbers.map((number) => <span key={number} data-status={statusForOrder(order)} className="rounded-md border px-2 py-1 font-mono text-xs font-bold">#{number.replace(/^#/, '')}</span>)}</div></div>
                    <div className="text-right"><span className={`rounded px-2 py-1 text-[10px] font-bold ${isPaidOrder(order) ? 'bg-red-500/15 text-red-700 dark:text-red-300' : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'}`}>{isPaidOrder(order) ? t.confirmedStatus : t.pendingStatus}</span>{order.receiptUrl && <button type="button" onClick={() => setReceiptOrder(order)} className="mt-2 block text-xs font-semibold text-emerald-600 dark:text-emerald-400">{t.viewReceipt} ({order.receiptFilename || 'receipt'})</button>}</div>
                  </div>
                ))}
              </div>
            )}
            {tab === 'receipts' && (
              <div className="grid gap-3">
                {orders.map((order) => (
                  <button key={order.id} type="button" onClick={() => order.receiptUrl && setReceiptOrder(order)} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-4 text-left dark:border-zinc-800">
                    <div><p className="font-mono text-xs text-slate-500 dark:text-zinc-400">{order.id}</p><p className="mt-1 font-semibold">{order.carName}</p><p className="mt-1 text-xs">{t.sender}: {order.senderAccountNumber || '—'} · {order.paymentChannel || 'Telebirr'}</p></div>
                    {order.receiptUrl && <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">{t.viewReceipt}</span>}
                  </button>
                ))}
              </div>
            )}
            {tab === 'saved' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {savedLotteries.map((lottery) => (
                  <button key={lottery.id} type="button" onClick={() => onToggleSave(lottery.id)} className="overflow-hidden rounded-xl border border-slate-200 text-left dark:border-zinc-800">
                    {lottery.image && <img src={lottery.image} alt={lottery.name} className="h-36 w-full object-cover" />}<p className="p-3 font-semibold">{lottery.name}</p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </article>
      </div>

      {receiptOrder && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 dark:bg-[#11151B]">
            <div className="mb-4 flex items-center justify-between"><h3 className="font-display text-xl font-bold">{t.viewReceipt}</h3><button type="button" onClick={() => setReceiptOrder(null)}>×</button></div>
            {receiptOrder.receiptUrl && <img src={receiptOrder.receiptUrl} alt="Payment receipt" className="mb-4 max-h-72 w-full rounded-xl object-contain" />}
            <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <div><dt className="text-slate-500">Reference</dt><dd className="font-mono">{receiptOrder.transactionRef || receiptOrder.telebirrRef || '-'}</dd></div>
              <div><dt className="text-slate-500">Amount</dt><dd className="font-mono font-bold">{formatEtb(receiptOrder.totalPaidEtb, lang)}</dd></div>
              <div><dt className="text-slate-500">Payment Date</dt><dd>{receiptOrder.paidAt || receiptOrder.approvedAt || receiptOrder.purchasedAt}</dd></div>
              <div><dt className="text-slate-500">Payment Status</dt><dd>{isPaidOrder(receiptOrder) ? t.confirmedStatus : t.pendingStatus}</dd></div>
            </dl>
            <div className="mt-4 flex gap-2">{receiptOrder.receiptUrl && <a href={receiptOrder.receiptUrl} download className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white"><Download className="h-4 w-4" /> Download</a>}<button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-semibold"><Printer className="h-4 w-4" /> Print</button></div>
          </div>
        </div>
      )}
    </section>
  );
};
