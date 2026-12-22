import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Globe,
  Loader2,
  Lock,
  ShieldCheck,
  Smartphone,
  Ticket,
} from 'lucide-react';
import {
  PurchasedTicketRecord,
  SmsReceiptRecord,
  formatCombinationBracket,
  isPaidOrder,
} from '../data/lotteries';
import { LANG_OPTIONS, Language, TRANSLATIONS, formatCurrency } from '../i18n/translations';

interface TelebirrCheckoutViewProps {
  orderId: string;
  lang: Language;
  initialOrder?: PurchasedTicketRecord | null;
  onSelectLang: (next: Language) => void;
  onPaymentConfirmed: (
    order: PurchasedTicketRecord,
    smsReceipt: SmsReceiptRecord | null
  ) => void;
  onReturnDashboard: () => void;
}

export const TelebirrCheckoutView: React.FC<TelebirrCheckoutViewProps> = ({
  orderId,
  lang,
  initialOrder,
  onSelectLang,
  onPaymentConfirmed,
  onReturnDashboard,
}) => {
  const [order, setOrder] = useState<PurchasedTicketRecord | null>(initialOrder ?? null);
  const [smsReceipt, setSmsReceipt] = useState<SmsReceiptRecord | null>(null);
  const [sandboxMode, setSandboxMode] = useState<boolean>(true);
  const [loadingOrder, setLoadingOrder] = useState<boolean>(!initialOrder);
  const [pinInput, setPinInput] = useState('123456');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const fullT = TRANSLATIONS[lang];
  const t = fullT.telebirrCheckout;

  useEffect(() => {
    let active = true;
    setLoadingOrder(!initialOrder);
    Promise.all([
      fetch(`/api/orders/${encodeURIComponent(orderId)}`).then(async (r) => {
        if (!r.ok) throw new Error('Order not found.');
        return r.json() as Promise<{
          order: PurchasedTicketRecord;
          smsReceipt: SmsReceiptRecord | null;
        }>;
      }),
      fetch('/api/telebirr/config')
        .then((r) => (r.ok ? r.json() : { sandboxMode: true }))
        .catch(() => ({ sandboxMode: true })),
    ])
      .then(([orderData, cfg]) => {
        if (!active) return;
        setOrder(orderData.order);
        setSmsReceipt(orderData.smsReceipt);
        setSandboxMode(Boolean(cfg.sandboxMode ?? true));
        setLoadingOrder(false);
      })
      .catch((err) => {
        if (!active) return;
        if (!initialOrder) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to load order.');
        }
        setLoadingOrder(false);
      });
    return () => {
      active = false;
    };
  }, [orderId, initialOrder]);

  const handleAuthorizePay = async () => {
    if (!order) return;
    if (pinInput.trim().length < 4) {
      setErrorMsg(fullT.checkout.telebirrPinErr);
      return;
    }
    setErrorMsg('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/payments/telebirr/notify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          merch_order_id: order.id,
          orderId: order.id,
          trade_status: 'Completed',
          pin: pinInput.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Telebirr payment authorization failed.');
      }
      const updatedOrder = data.order as PurchasedTicketRecord;
      const receipt = (data.smsReceipt as SmsReceiptRecord | null) ?? null;
      setOrder(updatedOrder);
      setSmsReceipt(receipt);
      onPaymentConfirmed(updatedOrder, receipt);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Telebirr payment webhook failed.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const paid = order ? isPaidOrder(order) : false;

  return (
    <div className="min-h-screen flex flex-col bg-[#090B0E] text-zinc-100">
      <div className="h-[3px] w-full bg-gradient-to-r from-emerald-600 via-amber-500 to-red-600" />

      <header className="border-b border-zinc-800 bg-[#0B0E14]">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                if (window.history.length > 1) window.history.back();
                else window.location.assign(`/?lang=${lang}`);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:border-emerald-500 hover:text-white transition-colors cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{fullT.nav.backBtn}</span>
            </button>
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-600 text-white font-bold text-sm">
                tb
              </div>
              <div>
                <p className="font-display text-sm sm:text-base font-bold text-white leading-tight">
                  {t.gatewayTitle}
                </p>
                <p className="text-[11px] text-zinc-400">{fullT.brand}</p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span
              className={`rounded-md border px-2.5 py-1 font-mono-tabular text-[11px] font-bold tracking-wider ${
                sandboxMode
                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                  : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
              }`}
            >
              {sandboxMode ? t.sandboxBadge : t.liveBadge}
            </span>
            <div
              role="group"
              aria-label="Language"
              className="inline-flex items-center gap-0.5 rounded-lg border border-zinc-700 bg-[#11151B] p-0.5"
            >
              <Globe className="h-3.5 w-3.5 text-emerald-400 ml-1.5 mr-0.5 hidden sm:block" aria-hidden="true" />
              {LANG_OPTIONS.map((opt) => {
                const active = opt.code === lang;
                return (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={() => onSelectLang(opt.code)}
                    aria-label={opt.label}
                    aria-pressed={active}
                    className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                      active ? 'bg-emerald-600 text-white' : 'text-zinc-300 hover:text-white'
                    }`}
                  >
                    {opt.short}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-4xl px-4 sm:px-6 py-8 sm:py-12">
        {loadingOrder ? (
          <div className="rounded-2xl border border-zinc-800 bg-[#11151B] p-12 flex items-center justify-center gap-3 text-sm text-zinc-300">
            <Loader2 className="h-5 w-5 animate-spin text-emerald-500" />
            <span>{fullT.checkout.authorizing}</span>
          </div>
        ) : !order ? (
          <div className="rounded-2xl border border-zinc-800 bg-[#11151B] p-8 text-center space-y-4">
            <p className="text-sm text-red-300">{errorMsg || 'Order not found.'}</p>
            <button
              type="button"
              onClick={onReturnDashboard}
              className="inline-flex items-center justify-center rounded-lg bg-emerald-600 hover:bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-white transition-colors cursor-pointer"
            >
              {t.returnDashboardBtn}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section className="lg:col-span-7 rounded-2xl border border-zinc-800 bg-[#11151B] overflow-hidden shadow-xl">
              <div className="border-b border-zinc-800 bg-[#0D1015] px-6 py-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs text-zinc-400">{t.merchantLabel}</p>
                  <p className="font-display text-base font-bold text-white">
                    {t.merchantName}
                  </p>
                </div>
                <span
                  className={`rounded-md border px-3 py-1 font-mono-tabular text-xs font-bold ${
                    paid
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                      : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                  }`}
                >
                  {paid ? t.orderPaidBadge : t.orderPendingBadge}
                </span>
              </div>

              <div className="p-6 space-y-4 text-sm">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-zinc-800 bg-[#090B0E] p-4">
                  <div>
                    <p className="text-xs text-zinc-400">{t.orderIdLabel}</p>
                    <p className="font-mono-tabular font-semibold text-white mt-0.5">
                      {order.id}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-zinc-400">{t.prepayIdLabel}</p>
                    <p className="font-mono-tabular font-semibold text-emerald-400 mt-0.5">
                      {order.prepayId || order.telebirrRef}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-zinc-400">
                      {fullT.checkout.participantLabel}
                    </p>
                    <p className="font-semibold text-white mt-0.5">
                      {order.participantName}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-zinc-400">{t.payerMobile}</p>
                    <p className="font-mono-tabular font-semibold text-white mt-0.5">
                      {order.phoneNumber}
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-800 bg-[#090B0E] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-zinc-400">{t.vehicleLabel}</span>
                    <span className="font-display font-semibold text-white">
                      {order.carName}
                    </span>
                  </div>
                  <div>
                    <p className="text-xs text-zinc-400 mb-1.5">{t.ticketIdsLabel}</p>
                    <div className="flex flex-wrap gap-2">
                      {(order.ticketIds || []).map((tid) => (
                        <span
                          key={tid}
                          className="rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 font-mono-tabular text-xs font-semibold text-amber-300"
                        >
                          {tid}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="text-xs text-zinc-400 mb-1.5">{t.numbersLabel}</p>
                    <div className="flex flex-wrap gap-2">
                      {order.ticketNumbers.map((num) => (
                        <span
                          key={num}
                          className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 font-mono-tabular text-xs font-semibold text-emerald-300"
                        >
                          {formatCombinationBracket(num)}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-800 bg-[#090B0E] divide-y divide-zinc-800">
                  <div className="flex items-center justify-between px-4 py-3">
                    <span className="text-zinc-400">
                      {t.subtotalLabel} ({order.ticketNumbers.length} ×{' '}
                      {formatCurrency(order.ticketPriceEtb, lang)})
                    </span>
                    <span className="font-mono-tabular font-medium text-white">
                      {formatCurrency(
                        order.ticketNumbers.length * order.ticketPriceEtb,
                        lang
                      )}
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-4 py-3">
                    <span className="text-zinc-400">{t.feeLabel}</span>
                    <span className="font-mono-tabular font-medium text-amber-400">
                      {formatCurrency(order.serviceFeeEtb, lang)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-4 py-4 bg-[#11151B]">
                    <span className="font-semibold text-white">{t.totalLabel}</span>
                    <span className="font-mono-tabular text-xl font-bold text-emerald-400">
                      {formatCurrency(order.totalPaidEtb, lang)}
                    </span>
                  </div>
                </div>
              </div>
            </section>

            <section className="lg:col-span-5 rounded-2xl border border-zinc-800 bg-[#11151B] p-6 space-y-5 shadow-xl">
              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-900/60 bg-red-950/40 px-4 py-3 text-xs sm:text-sm text-red-300"
                >
                  {errorMsg}
                </div>
              )}

              {!paid ? (
                <div className="space-y-5">
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400 shrink-0">
                      <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div>
                      <h1 className="font-display text-lg font-bold text-white">
                        {t.gatewayTitle}
                      </h1>
                      <p className="text-xs text-zinc-400 mt-0.5">
                        {fullT.checkout.pendingNotice}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label
                        htmlFor="tb-payer-phone"
                        className="block text-xs font-medium text-zinc-300 mb-1.5"
                      >
                        {t.payerMobile}
                      </label>
                      <input
                        id="tb-payer-phone"
                        type="tel"
                        value={order.phoneNumber}
                        readOnly
                        className="w-full rounded-lg border border-zinc-700 bg-[#090B0E] px-3.5 py-2.5 font-mono-tabular text-sm text-zinc-300 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="tb-pin-input"
                        className="block text-xs font-medium text-zinc-300 mb-1.5"
                      >
                        {t.pinLabel}
                      </label>
                      <input
                        id="tb-pin-input"
                        type="password"
                        maxLength={6}
                        value={pinInput}
                        onChange={(e) => setPinInput(e.target.value)}
                        className="w-full rounded-lg border border-zinc-700 bg-[#090B0E] px-3.5 py-2.5 font-mono-tabular text-center text-lg tracking-[0.4em] text-white focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleAuthorizePay}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 px-5 py-3.5 text-sm font-semibold text-white transition-colors cursor-pointer"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        <span>{t.processingBtn}</span>
                      </>
                    ) : (
                      <>
                        <Lock className="h-4 w-4" aria-hidden="true" />
                        <span>{t.authorizeBtn}</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={onReturnDashboard}
                    className="block w-full text-center rounded-lg border border-zinc-700 px-4 py-2.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800 transition-colors cursor-pointer"
                  >
                    {t.cancelReturn}
                  </button>
                </div>
              ) : (
                <div className="space-y-5">
                  <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 flex items-start gap-3">
                    <CheckCircle2
                      className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="text-sm font-bold text-emerald-300">
                        {t.webhookVerified}
                      </p>
                      <p className="font-mono-tabular text-xs text-zinc-300 mt-1">
                        {fullT.checkout.telebirrTx}:{' '}
                        <strong className="text-white">{order.telebirrRef}</strong>
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl border border-zinc-800 bg-[#090B0E] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-amber-400">
                        <Smartphone className="h-4 w-4" aria-hidden="true" />
                        <span>{t.smsDispatchedTitle}</span>
                      </div>
                      <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono-tabular text-[10px] font-semibold text-emerald-300">
                        {fullT.dashboard.smsDeliveredBadge}
                      </span>
                    </div>

                    <div className="text-xs text-zinc-400 space-y-1">
                      <p>
                        {fullT.dashboard.smsRecipient}:{' '}
                        <span className="font-mono-tabular text-white font-semibold">
                          {smsReceipt?.phoneNumber || order.phoneNumber}
                        </span>
                      </p>
                      <p>
                        {fullT.dashboard.smsTicketIds}:{' '}
                        <span className="font-mono-tabular text-amber-300 font-semibold">
                          {(smsReceipt?.ticketIds || order.ticketIds || []).join(', ')}
                        </span>
                      </p>
                      <p>
                        {fullT.dashboard.smsNumbers}:{' '}
                        <span className="font-mono-tabular text-emerald-300 font-semibold">
                          {(
                            smsReceipt?.combinations ||
                            order.ticketNumbers.map(formatCombinationBracket)
                          ).join(', ')}
                        </span>
                      </p>
                    </div>

                    <div className="rounded-lg border border-zinc-800 bg-[#11151B] p-3 font-mono-tabular text-xs text-zinc-200 leading-relaxed">
                      {smsReceipt?.message ||
                        `Tsegaye Car Lottery: Payment PAID via Telebirr (${order.telebirrRef}).`}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={onReturnDashboard}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-5 py-3 text-sm font-semibold text-white transition-colors cursor-pointer"
                  >
                    <Ticket className="h-4 w-4" aria-hidden="true" />
                    <span>{t.returnDashboardBtn}</span>
                  </button>
                </div>
              )}

              <p className="text-[11px] text-zinc-500 leading-relaxed border-t border-zinc-800 pt-4">
                {t.idempotentNote}
              </p>
            </section>
          </div>
        )}
      </main>
    </div>
  );
};
