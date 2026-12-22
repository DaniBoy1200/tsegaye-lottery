import React, { useMemo, useState } from 'react';
import { CheckCircle2, Clock, CreditCard, Download, Printer, ReceiptText, Ticket, User } from 'lucide-react';
import {
  CarLottery,
  CustomerProfile,
  CustomerSessionState,
  PurchasedTicketRecord,
  SmsReceiptRecord,
  isPaidOrder,
} from '../data/lotteries';
import { Language, TRANSLATIONS } from '../i18n/translations';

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
    profile: 'Customer Information',
    tickets: 'My Tickets',
    receipt: 'Payment Receipt',
    viewReceipt: 'View Receipt',
    download: 'Download',
    print: 'Print',
    pending: 'Pending Verification',
    paid: 'Confirmed / Paid',
    reserved: 'Reserved',
    unpaid: 'Unpaid',
    amount: 'Amount Paid',
    method: 'Payment Method',
    reference: 'Transaction Reference',
    date: 'Payment Date',
    numbers: 'Ticket Numbers',
    status: 'Payment Status',
    name: 'Full Name',
    phone: 'Phone Number',
    account: 'Account ID',
    login: 'Sign in to view your dashboard',
  },
  am: {
    title: 'የደንበኛ ዳሽቦርድ',
    profile: 'የደንበኛ መረጃ',
    tickets: 'የእኔ ትኬቶች',
    receipt: 'የክፍያ ደረሰኝ',
    viewReceipt: 'ደረሰኝ ይመልከቱ',
    download: 'አውርድ',
    print: 'አትም',
    pending: 'ማረጋገጫ በመጠባበቅ ላይ',
    paid: 'የተረጋገጠ / ተከፍሏል',
    reserved: 'ተይዟል',
    unpaid: 'ያልተከፈለ',
    amount: 'የተከፈለ መጠን',
    method: 'የክፍያ መንገድ',
    reference: 'የግብይት ማጣቀሻ',
    date: 'የክፍያ ቀን',
    numbers: 'የትኬት ቁጥሮች',
    status: 'የክፍያ ሁኔታ',
    name: 'ሙሉ ስም',
    phone: 'ስልክ ቁጥር',
    account: 'መለያ መታወቂያ',
    login: 'ዳሽቦርድዎን ለማየት ይግቡ',
  },
  om: {
    title: 'Daashboordii Maamilaa',
    profile: 'Odeeffannoo Maamilaa',
    tickets: 'Tikeetota Koo',
    receipt: 'Nagahee Kaffaltii',
    viewReceipt: 'Nagahee Ilaali',
    download: 'Buufadhu',
    print: 'Maxxansi',
    pending: 'Mirkaneessa Eegaa Jira',
    paid: 'Mirkanaa’e / Kaffalame',
    reserved: 'Qabamee',
    unpaid: 'Hin Kaffalamne',
    amount: 'Gatii Kaffalame',
    method: 'Haala Kaffaltii',
    reference: 'Wabii Daldalaa',
    date: 'Guyyaa Kaffaltii',
    numbers: 'Lakkoofsota Tikeetii',
    status: 'Haala Kaffaltii',
    name: 'Maqaa Guutuu',
    phone: 'Lakkoofsa Bilbilaa',
    account: 'ID Herregaa',
    login: 'Daashboordii argachuuf seeni',
  },
};

export const UserDashboard: React.FC<UserDashboardProps> = ({
  lang,
  customerSession,
  customerTickets,
  onOpenAuth,
  onOpenTelebirrCheckout,
}) => {
  const [receiptOrder, setReceiptOrder] = useState<PurchasedTicketRecord | null>(null);
  const text = copy[lang];
  const orders = useMemo(() => customerTickets?.orders ?? [], [customerTickets?.orders]);

  const ticketRows = useMemo(() => {
    const rows: Array<{
      key: string;
      orderId: string;
      lotteryId: string;
      ticketNumber: string;
      carName: string;
      drawDateDisplay: string;
      status: 'pending' | 'sold' | 'reserved';
    }> = [];
    const seen = new Set<string>();

    for (const order of orders) {
      const status: 'pending' | 'sold' | 'reserved' =
        isPaidOrder(order) ? 'sold' : order.status === 'PENDING' ? 'pending' : 'reserved';
      for (const number of order.ticketNumbers || []) {
        const key = `${order.lotteryId}:${number}`;
        if (!seen.has(key)) {
          seen.add(key);
          rows.push({
            key,
            orderId: order.id,
            lotteryId: order.lotteryId,
            ticketNumber: number,
            carName: order.carName,
            drawDateDisplay: order.drawDateDisplay,
            status,
          });
        }
      }
    }

    for (const entry of customerTickets?.pendingTickets ?? []) {
      const key = `${entry.lotteryId}:${entry.ticketNumber}`;
      if (!seen.has(key)) {
        seen.add(key);
        rows.push({
          key,
          orderId: entry.orderId,
          lotteryId: entry.lotteryId,
          ticketNumber: entry.ticketNumber,
          carName: entry.carName,
          drawDateDisplay: entry.drawDateDisplay,
          status: 'pending',
        });
      }
    }

    for (const entry of customerTickets?.soldTickets ?? []) {
      const key = `${entry.lotteryId}:${entry.ticketNumber}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push({
        key,
        orderId: entry.orderId,
        lotteryId: entry.lotteryId,
        ticketNumber: entry.ticketNumber,
        carName: entry.carName,
        drawDateDisplay: entry.drawDateDisplay,
        status: 'sold',
      });
    }
    return rows;
  }, [orders, customerTickets?.pendingTickets, customerTickets?.soldTickets]);

  if (!customerSession) {
    return (
      <section id="dashboard" className="py-16 bg-white dark:bg-[#0D1015]">
        <div className="mx-auto max-w-5xl px-4">
          <div className="rounded-2xl border border-slate-200 dark:border-zinc-800 p-6 text-sm text-slate-600 dark:text-zinc-300">
            {text.login}
            {onOpenAuth && (
              <button type="button" onClick={() => onOpenAuth('login')} className="ml-4 rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white">
                {TRANSLATIONS[lang].nav.loginRegister}
              </button>
            )}
          </div>
        </div>
      </section>
    );
  }

  const isReceiptAvailable = (order: PurchasedTicketRecord) =>
    isPaidOrder(order) || order.status === 'PENDING' && Boolean(order.receiptUrl);

  const printReceipt = () => window.print();

  return (
    <section id="dashboard" className="py-10 sm:py-14 bg-white dark:bg-[#0D1015]">
      <div className="mx-auto max-w-5xl px-4 sm:px-6 space-y-6">
        <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">{text.title}</h2>

        <article className="rounded-2xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-[#11151B] p-5">
          <h3 className="mb-4 flex items-center gap-2 font-display text-lg font-bold text-slate-900 dark:text-white">
            <User className="h-5 w-5 text-emerald-500" /> {text.profile}
          </h3>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div><dt className="text-slate-500 dark:text-zinc-400">{text.name}</dt><dd className="mt-1 font-semibold text-slate-900 dark:text-white">{customerSession.participantName}</dd></div>
            <div><dt className="text-slate-500 dark:text-zinc-400">{text.phone}</dt><dd className="mt-1 font-mono font-semibold text-slate-900 dark:text-white">{customerSession.phoneNumber}</dd></div>
            <div><dt className="text-slate-500 dark:text-zinc-400">{text.account}</dt><dd className="mt-1 font-mono text-slate-900 dark:text-white">{customerSession.id}</dd></div>
            {customerSession.email && (
              <div><dt className="text-slate-500 dark:text-zinc-400">{lang === 'am' ? 'ኢሜይል' : lang === 'om' ? 'Imeelii' : 'Email'}</dt><dd className="mt-1 text-slate-900 dark:text-white">{customerSession.email}</dd></div>
            )}
          </dl>
        </article>

        <article className="rounded-2xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-[#11151B] p-5">
          <h3 className="mb-4 flex items-center gap-2 font-display text-lg font-bold text-slate-900 dark:text-white">
            <Ticket className="h-5 w-5 text-emerald-500" /> {text.tickets}
          </h3>
          {ticketRows.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-zinc-400">No tickets yet.</p>
          ) : (
            <div className="space-y-3">
              {ticketRows.map((row) => {
                const order = orders.find((item) => item.id === row.orderId);
                const paid = row.status === 'sold';
                const receiptPending = row.status === 'pending' && Boolean(order?.receiptUrl);
                return (
                  <div key={order.id} className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#090B0E] p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="font-semibold text-slate-900 dark:text-white">{row.carName}</p>
                        <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">{row.drawDateDisplay}</p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          <span
                            key={row.key}
                            data-status={paid ? 'sold' : receiptPending ? 'pending' : 'available'}
                            className="rounded-md border px-2 py-1 font-mono text-xs font-bold"
                          >
                            #{row.ticketNumber.replace(/^#/, '')}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-2">
                        <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${paid ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : receiptPending ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300' : 'bg-slate-200 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300'}`}>
                          {paid ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
                          {paid ? text.paid : receiptPending ? text.pending : text.reserved}
                        </span>
                        {order && isReceiptAvailable(order) ? (
                          <button type="button" onClick={() => setReceiptOrder(order)} className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                            <ReceiptText className="h-3.5 w-3.5" /> {text.viewReceipt}
                          </button>
                        ) : !paid && onOpenTelebirrCheckout && order ? (
                          <button type="button" onClick={() => onOpenTelebirrCheckout(order.id)} className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                            {text.unpaid}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </article>
      </div>

      {receiptOrder && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] p-5">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h3 className="flex items-center gap-2 font-display text-xl font-bold text-slate-900 dark:text-white">
                <CreditCard className="h-5 w-5 text-emerald-500" /> {text.receipt}
              </h3>
              <button type="button" onClick={() => setReceiptOrder(null)} className="rounded-full border border-slate-300 dark:border-zinc-700 px-3 py-1.5 text-sm">×</button>
            </div>
            {receiptOrder.receiptUrl && (
              <a href={receiptOrder.receiptUrl} target="_blank" rel="noopener noreferrer" className="mb-4 block">
                <img src={receiptOrder.receiptUrl} alt={text.receipt} className="mx-auto max-h-72 rounded-xl border border-slate-200 dark:border-zinc-700 object-contain" />
              </a>
            )}
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl bg-slate-50 dark:bg-[#090B0E] p-4 text-sm">
              <div><dt className="text-slate-500 dark:text-zinc-400">{text.method}</dt><dd className="mt-1 font-semibold">{receiptOrder.paymentChannel || 'Telebirr'}</dd></div>
              <div><dt className="text-slate-500 dark:text-zinc-400">{text.reference}</dt><dd className="mt-1 font-mono">{receiptOrder.transactionRef || receiptOrder.telebirrRef || '-'}</dd></div>
              <div><dt className="text-slate-500 dark:text-zinc-400">{text.amount}</dt><dd className="mt-1 font-mono font-bold text-emerald-600">{receiptOrder.totalPaidEtb.toLocaleString()} ETB</dd></div>
              <div><dt className="text-slate-500 dark:text-zinc-400">{text.date}</dt><dd className="mt-1">{receiptOrder.paidAt || receiptOrder.approvedAt || receiptOrder.purchasedAt}</dd></div>
              <div className="sm:col-span-2"><dt className="text-slate-500 dark:text-zinc-400">{text.numbers}</dt><dd className="mt-1 font-mono">{receiptOrder.ticketNumbers.join(', ')}</dd></div>
              <div className="sm:col-span-2"><dt className="text-slate-500 dark:text-zinc-400">{text.status}</dt><dd className="mt-1 font-semibold">{isPaidOrder(receiptOrder) ? text.paid : text.pending}</dd></div>
            </dl>
            <div className="mt-4 flex flex-wrap gap-2">
              {receiptOrder.receiptUrl && (
                <a href={receiptOrder.receiptUrl} download className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white">
                  <Download className="h-4 w-4" /> {text.download}
                </a>
              )}
              <button type="button" onClick={printReceipt} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-zinc-700 px-4 py-2 text-sm font-semibold">
                <Printer className="h-4 w-4" /> {text.print}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
