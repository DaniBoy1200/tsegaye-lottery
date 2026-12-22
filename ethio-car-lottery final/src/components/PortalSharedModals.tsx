import React, { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertTriangle,
  Banknote,
  Bell,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileSpreadsheet,
  History,
  Loader2,
  Lock,
  Search,
  Unlock,
  X,
} from 'lucide-react';
import {
  CarLottery,
  LotteryFinancialSummary,
  OperatorAuditLogEntry,
  OperatorNotificationRecord,
  buildLotteryTicketGrid,
  getLotteryServiceFee,
} from '../data/lotteries';
import { Language, TRANSLATIONS, formatCurrency } from '../i18n/translations';

const OFFLINE_PAGE_SIZE = 40;

export function getSafeTransactionLookupUrls(txRef?: string): {
  valid: boolean;
  cleanRef: string;
  telebirrUrl: string;
  cbeUrl: string;
} {
  const cleanRef = String(txRef || '').trim();
  const valid = /^[A-Za-z0-9_-]{3,64}$/.test(cleanRef);
  if (!valid) {
    return { valid: false, cleanRef: '', telebirrUrl: '', cbeUrl: '' };
  }
  const encoded = encodeURIComponent(cleanRef);
  return {
    valid: true,
    cleanRef,
    telebirrUrl: `https://transactioninfo.ethiotelecom.et/receipt/${encoded}`,
    cbeUrl: `https://apps.cbe.com.et:100/?id=${encoded}`,
  };
}

interface RejectOrderModalProps {
  lang: Language;
  orderId: string;
  buyerLabel: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}

export const RejectOrderModal: React.FC<RejectOrderModalProps> = ({
  lang,
  orderId,
  buyerLabel,
  busy,
  onCancel,
  onConfirm,
}) => {
  const t = TRANSLATIONS[lang].portal;
  const [reason, setReason] = useState<string>(t.declinePresetUnpaid);

  const presets = [
    t.declinePresetUnpaid,
    t.rejectPresetPartial,
    t.rejectPresetDuplicate,
    t.rejectPresetMismatch,
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reject-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] p-6 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-zinc-800 pb-3">
          <div>
            <h3
              id="reject-modal-title"
              className="font-display text-base font-bold text-slate-900 dark:text-white"
            >
              {t.declineModalTitle}
            </h3>
            <p className="text-xs font-mono-tabular text-slate-500 dark:text-zinc-400 mt-0.5">
              {orderId} · {buyerLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label={t.cancel}
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {presets.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setReason(preset)}
              className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer text-left ${
                reason === preset
                  ? 'border-red-500 bg-red-500/15 text-red-700 dark:text-red-300'
                  : 'border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] text-slate-700 dark:text-zinc-300 hover:border-red-400'
              }`}
            >
              {preset}
            </button>
          ))}
        </div>

        <div>
          <label
            htmlFor="reject-reason-textarea"
            className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5"
          >
            {t.rejectReasonLabel}
          </label>
          <textarea
            id="reject-reason-textarea"
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t.rejectReasonPlaceholder}
            className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-red-500 focus:outline-none"
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-zinc-800">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="rounded-lg border border-slate-200 dark:border-zinc-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            {t.cancel}
          </button>
          <button
            type="button"
            disabled={busy || reason.trim().length < 3}
            onClick={() => onConfirm(reason.trim())}
            className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{t.confirmDeclineBtn}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

interface OfflineCashBookingModalProps {
  lang: Language;
  user?: User | null;
  lotteries: CarLottery[];
  onClose: () => void;
  onSuccess: (message: string) => Promise<void>;
}

export const OfflineCashBookingModal: React.FC<OfflineCashBookingModalProps> = ({
  lang,
  user,
  lotteries,
  onClose,
  onSuccess,
}) => {
  const t = TRANSLATIONS[lang].portal;
  const ct = TRANSLATIONS[lang].checkout;
  const activeList = useMemo(
    () => lotteries.filter((l) => (l.status ?? 'active') === 'active'),
    [lotteries]
  );

  const [lotteryId, setLotteryId] = useState(activeList[0]?.id || lotteries[0]?.id || '');
  const [participantName, setParticipantName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('+251 9');
  const [agentCode, setAgentCode] = useState('');
  const [cashReceiptRef, setCashReceiptRef] = useState('');
  const [selectedNumbers, setSelectedNumbers] = useState<string[]>([]);
  const [searchNum, setSearchNum] = useState('');
  const [page, setPage] = useState(1);
  const [takenNumbers, setTakenNumbers] = useState<string[]>([]);
  const [pendingNumbers, setPendingNumbers] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const selectedLottery = useMemo(
    () => lotteries.find((l) => l.id === lotteryId) ?? activeList[0] ?? lotteries[0] ?? null,
    [lotteries, activeList, lotteryId]
  );

  useEffect(() => {
    if (!selectedLottery?.id) return;
    let cancelled = false;
    setSelectedNumbers([]);
    fetch(`/api/lotteries/${encodeURIComponent(selectedLottery.id)}/availability`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        setTakenNumbers(Array.isArray(data.takenTicketNumbers) ? data.takenTicketNumbers : []);
        setPendingNumbers(Array.isArray(data.pendingTicketNumbers) ? data.pendingTicketNumbers : []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedLottery?.id]);

  const gridItems = useMemo(() => {
    if (!selectedLottery) return [];
    const all = buildLotteryTicketGrid({
      lottery: selectedLottery,
      takenTicketNumbers: takenNumbers,
      pendingTicketNumbers: pendingNumbers,
      selectedTickets: selectedNumbers,
    });
    const q = searchNum.trim();
    return all.filter((item) => {
      if (q && !item.ticketNumber.includes(q)) return false;
      return true;
    });
  }, [selectedLottery, takenNumbers, pendingNumbers, selectedNumbers, searchNum]);

  const totalPages = Math.max(1, Math.ceil(gridItems.length / OFFLINE_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedItems = gridItems.slice(
    (safePage - 1) * OFFLINE_PAGE_SIZE,
    safePage * OFFLINE_PAGE_SIZE
  );

  const perTicketFee = getLotteryServiceFee(selectedLottery);
  const subtotal = (selectedLottery?.ticketPriceEtb || 0) * selectedNumbers.length;
  const serviceFee = perTicketFee * selectedNumbers.length;
  const totalDue = subtotal + serviceFee;

  const toggleNumber = (num: string) => {
    setErrorMsg('');
    if (selectedNumbers.includes(num)) {
      setSelectedNumbers((prev) => prev.filter((item) => item !== num));
      return;
    }
    setSelectedNumbers((prev) => [...prev, num]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLottery) return;
    if (selectedNumbers.length === 0) {
      setErrorMsg(ct.selectTicketFirstErr);
      return;
    }
    if (participantName.trim().length < 2) {
      setErrorMsg(ct.nameErr);
      return;
    }
    setBusy(true);
    setErrorMsg('');
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (user) {
        const idToken = await user.getIdToken();
        if (idToken) headers.Authorization = `Bearer ${idToken}`;
      }
      const res = await fetch('/api/operator/offline-bookings', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({
          lotteryId: selectedLottery.id,
          participantName: participantName.trim(),
          phoneNumber: phoneNumber.trim(),
          ticketNumbers: selectedNumbers,
          agentCode: agentCode.trim(),
          cashReceiptRef: cashReceiptRef.trim(),
          lang,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || `HTTP ${res.status}`);
      }
      await onSuccess(
        `Offline cash sale confirmed (${data.order?.id || ''}) — ${selectedNumbers.join(', ')}`
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to book offline ticket.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="offline-booking-modal-title"
    >
      <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] p-6 space-y-4 my-auto shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-zinc-800 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <Banknote className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h3
                id="offline-booking-modal-title"
                className="font-display text-base sm:text-lg font-bold text-slate-900 dark:text-white"
              >
                {t.offlineModalTitle}
              </h3>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                {t.offlineCashSubtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.cancel}
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {errorMsg && (
          <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs font-semibold text-red-600 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                {t.vehicleNameLabel}
              </label>
              <select
                value={lotteryId}
                onChange={(e) => {
                  setLotteryId(e.target.value);
                  setPage(1);
                }}
                className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2 text-sm text-slate-900 dark:text-white"
              >
                {(activeList.length > 0 ? activeList : lotteries).map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} ({formatCurrency(l.ticketPriceEtb, lang)})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                {t.cashRefLabel}
              </label>
              <input
                type="text"
                value={cashReceiptRef}
                onChange={(e) => setCashReceiptRef(e.target.value)}
                placeholder={t.cashRefPlaceholder}
                className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2 font-mono-tabular text-sm text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                {ct.fullNameLabel}
              </label>
              <input
                type="text"
                required
                value={participantName}
                onChange={(e) => setParticipantName(e.target.value)}
                placeholder={ct.fullNameInputPlaceholder}
                className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                {ct.mobileLabel}
              </label>
              <input
                type="tel"
                required
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder={ct.phoneInputPlaceholder}
                className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2 font-mono-tabular text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                {ct.agentCodeLabel}
              </label>
              <input
                type="text"
                value={agentCode}
                onChange={(e) => setAgentCode(e.target.value)}
                placeholder={ct.agentCodePlaceholder}
                className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2 font-mono-tabular text-sm text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-[#090B0E] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-zinc-200">
                {t.selectAvailableTicketsLabel}{' '}
                <span className="font-mono-tabular text-emerald-600 dark:text-emerald-400">
                  ({selectedNumbers.length}: {selectedNumbers.join(', ') || '—'})
                </span>
              </span>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={searchNum}
                  onChange={(e) => {
                    setSearchNum(e.target.value.replace(/[^0-9]/g, '').slice(0, 4));
                    setPage(1);
                  }}
                  placeholder="042..."
                  className="w-28 rounded-md border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#11151B] pl-8 pr-2 py-1 font-mono-tabular text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5 max-h-40 overflow-y-auto">
              {pagedItems.map((item) => {
                const isSel = selectedNumbers.includes(item.ticketNumber);
                const canonicalStatus =
                  item.status === 'sold' ? 'sold'
                  : item.status === 'pending' ? 'pending'
                  : isSel ? 'selected'
                  : 'available';
                return (
                  <button
                    key={item.ticketNumber}
                    type="button"
                    data-status={canonicalStatus}
                    disabled={item.status === 'sold' || item.status === 'pending'}
                    onClick={() => toggleNumber(item.ticketNumber)}
                    className={`rounded-md border px-2 py-1.5 font-mono-tabular text-xs font-bold transition-colors cursor-pointer ${
                      isSel
                        ? 'border-emerald-500 bg-emerald-600 text-white'
                        : 'border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#11151B] text-slate-800 dark:text-zinc-200 hover:border-emerald-500'
                    }`}
                  >
                    {item.ticketNumber}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between text-xs text-slate-500">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-zinc-700 px-2 py-1 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="h-3 w-3" />
                <span>{ct.prevPage}</span>
              </button>
              <span className="font-mono-tabular">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-zinc-700 px-2 py-1 disabled:opacity-40 cursor-pointer"
              >
                <span>{ct.nextPage}</span>
                <ChevronRight className="h-3 w-3" />
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-emerald-500/30 bg-emerald-50 dark:bg-emerald-950/20 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-mono-tabular text-slate-700 dark:text-zinc-300">
              {ct.baseSubtotalLabel}: {formatCurrency(subtotal, lang)} +{' '}
              {ct.fixedServiceFeeLabel} ({perTicketFee}/tkt): {formatCurrency(serviceFee, lang)}
            </span>
            <span className="font-mono-tabular text-sm font-bold text-emerald-700 dark:text-emerald-300">
              {formatCurrency(totalDue, lang)}
            </span>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-zinc-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 dark:border-zinc-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-zinc-300 cursor-pointer"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 px-5 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{t.confirmOfflineBooking}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface FinancialSummaryPanelProps {
  lang: Language;
  user?: User | null;
  summaries: LotteryFinancialSummary[];
  onError?: (msg: string) => void;
}

export const FinancialSummaryPanel: React.FC<FinancialSummaryPanelProps> = ({
  lang,
  user,
  summaries,
  onError,
}) => {
  const t = TRANSLATIONS[lang].portal;
  const tl = TRANSLATIONS[lang].lotteries;
  const [exportingId, setExportingId] = useState<string | null>(null);

  const handleExportCsv = async (lotteryId: string) => {
    setExportingId(lotteryId);
    try {
      const headers: Record<string, string> = {};
      if (user) {
        const idToken = await user.getIdToken();
        if (idToken) headers.Authorization = `Bearer ${idToken}`;
      }
      const res = await fetch(
        `/api/operator/lotteries/${encodeURIComponent(lotteryId)}/export.csv`,
        {
          credentials: 'same-origin',
          headers,
        }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || `CSV export failed (HTTP ${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `tsegaye-car-lottery-${lotteryId}-participants.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Unable to export CSV.');
    } finally {
      setExportingId(null);
    }
  };

  if (summaries.length === 0) return null;

  return (
    <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-200 dark:border-zinc-800 flex items-center gap-2">
        <FileSpreadsheet className="h-5 w-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
          {t.financialSummaryTitle}
        </h2>
      </div>
      <div className="divide-y divide-slate-200 dark:divide-zinc-800">
        {summaries.map((item) => (
          <div key={item.lotteryId} className="p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                  {item.vehicleName}
                </h3>
                <p className="font-mono-tabular text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                  {tl.sold}: <strong className="text-emerald-600 dark:text-emerald-400">{item.soldTickets}</strong> ·{' '}
                  {TRANSLATIONS[lang].checkout.legendPending}: <strong className="text-amber-600 dark:text-amber-400">{item.pendingTickets}</strong> ·{' '}
                  {tl.remaining}: <strong>{item.availableTickets}</strong> / {item.totalTickets}
                </p>
              </div>
              <button
                type="button"
                disabled={exportingId === item.lotteryId}
                onClick={() => handleExportCsv(item.lotteryId)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-600 hover:text-white disabled:opacity-50 px-3.5 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300 transition-colors cursor-pointer"
              >
                {exportingId === item.lotteryId ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>
                  {exportingId === item.lotteryId ? t.exportingCsvBtn : t.exportCsvBtn}
                </span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
              <div className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-[#090B0E] p-3">
                <span className="block text-[11px] text-slate-500 dark:text-zinc-400">
                  {t.telebirrApprovedLabel}
                </span>
                <span className="font-mono-tabular font-bold text-slate-900 dark:text-white">
                  {formatCurrency(item.telebirrApprovedEtb, lang)}
                </span>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-[#090B0E] p-3">
                <span className="block text-[11px] text-slate-500 dark:text-zinc-400">
                  {t.cbeApprovedLabel}
                </span>
                <span className="font-mono-tabular font-bold text-slate-900 dark:text-white">
                  {formatCurrency(item.cbeApprovedEtb, lang)}
                </span>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-[#090B0E] p-3">
                <span className="block text-[11px] text-slate-500 dark:text-zinc-400">
                  {t.cashApprovedLabel}
                </span>
                <span className="font-mono-tabular font-bold text-slate-900 dark:text-white">
                  {formatCurrency(item.cashApprovedEtb, lang)}
                </span>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-[#090B0E] p-3">
                <span className="block text-[11px] text-slate-500 dark:text-zinc-400">
                  {t.serviceFeesCollectedLabel}
                </span>
                <span className="font-mono-tabular font-bold text-amber-600 dark:text-amber-400">
                  {formatCurrency(item.totalServiceFeesEtb, lang)}
                </span>
              </div>
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3">
                <span className="block text-[11px] text-emerald-700 dark:text-emerald-300">
                  {t.grandTotalRevenueLabel}
                </span>
                <span className="font-mono-tabular font-bold text-emerald-700 dark:text-emerald-300">
                  {formatCurrency(item.grandTotalRevenueEtb, lang)}
                </span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

interface OperatorAuditLogPanelProps {
  lang: Language;
  logs: OperatorAuditLogEntry[];
}

export const OperatorAuditLogPanel: React.FC<OperatorAuditLogPanelProps> = ({
  lang,
  logs,
}) => {
  const t = TRANSLATIONS[lang].portal;
  return (
    <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] overflow-x-auto">
      <div className="px-6 py-4 border-b border-slate-200 dark:border-zinc-800 flex items-center gap-2">
        <History className="h-5 w-5 text-amber-500 shrink-0" aria-hidden="true" />
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            {t.auditLogTitle} ({logs.length})
          </h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            {t.auditLogSubtitle}
          </p>
        </div>
      </div>

      {logs.length === 0 ? (
        <div className="p-8 text-center text-xs text-slate-500 dark:text-zinc-400">
          {t.auditNoLogs}
        </div>
      ) : (
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400">
            <tr>
              <th className="py-3 px-5 font-medium">{t.colAuditTime}</th>
              <th className="py-3 px-4 font-medium">{t.colAuditActor}</th>
              <th className="py-3 px-4 font-medium">{t.colAuditAction}</th>
              <th className="py-3 px-5 font-medium">{t.colAuditSummary}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-zinc-800">
            {logs.slice(0, 60).map((log) => (
              <tr key={log.id}>
                <td className="py-3 px-5 font-mono-tabular text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                  {log.createdAt}
                </td>
                <td className="py-3 px-4 font-mono-tabular text-slate-700 dark:text-zinc-300">
                  {log.actorEmail}
                </td>
                <td className="py-3 px-4">
                  <span className="inline-flex rounded border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-2 py-0.5 font-mono-tabular text-[10px] font-semibold uppercase">
                    {log.action}
                  </span>
                </td>
                <td className="py-3 px-5 text-slate-800 dark:text-zinc-200">
                  <p className="font-medium">{log.summary}</p>
                  {log.details && (
                    <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                      {log.details}
                    </p>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
};

export const DrawLockBadge: React.FC<{
  lang: Language;
  lottery: CarLottery;
  pendingCount: number;
  busy?: boolean;
  onToggleRule?: () => void;
}> = ({ lang, lottery, pendingCount, busy, onToggleRule }) => {
  const t = TRANSLATIONS[lang].portal;
  const requireFull = Boolean(lottery.requireFullSoldBeforeDraw);
  const fullLocked = requireFull && lottery.ticketsSold < lottery.totalTickets;
  return (
    <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-[#090B0E] p-4 space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="inline-flex items-center gap-2 font-semibold text-slate-800 dark:text-zinc-200 cursor-pointer">
          <input
            type="checkbox"
            checked={requireFull}
            disabled={busy}
            onChange={() => onToggleRule?.()}
            className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
          />
          <span>{t.requireFullSoldLabel}</span>
        </label>
        <span
          className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold ${
            fullLocked || pendingCount > 0
              ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
              : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
          }`}
        >
          {fullLocked || pendingCount > 0 ? (
            <Lock className="h-3 w-3" aria-hidden="true" />
          ) : (
            <Unlock className="h-3 w-3" aria-hidden="true" />
          )}
          <span>
            {lottery.ticketsSold}/{lottery.totalTickets}
          </span>
        </span>
      </div>
      <p className="text-[11px] text-slate-500 dark:text-zinc-400">{t.requireFullSoldHint}</p>
      {pendingCount > 0 && (
        <div className="flex items-center gap-1.5 text-amber-700 dark:text-amber-300 font-semibold">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            {t.drawLockPendingErr} ({pendingCount})
          </span>
        </div>
      )}
      {fullLocked && (
        <div className="flex items-center gap-1.5 text-amber-700 dark:text-amber-300 font-semibold">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{t.drawLockFullSoldErr}</span>
        </div>
      )}
    </div>
  );
};

export const VerifyRefLinks: React.FC<{
  lang: Language;
  txRef?: string;
}> = ({ lang, txRef }) => {
  const t = TRANSLATIONS[lang].portal;
  const info = getSafeTransactionLookupUrls(txRef);
  if (!info.valid) return null;
  return (
    <div className="inline-flex flex-wrap items-center gap-1.5">
      <a
        href={info.telebirrUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 hover:underline"
      >
        <span>{t.verifyTelebirrBtn}</span>
        <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
      </a>
      <a
        href={info.cbeUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 rounded border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300 hover:underline"
      >
        <span>{t.verifyCbeBtn}</span>
        <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
      </a>
    </div>
  );
};

interface OperatorNotificationsControlProps {
  lang: Language;
  user?: User | null;
  onJumpToOrder: (orderId: string, lotteryId?: string) => void;
}

export const OperatorNotificationsControl: React.FC<OperatorNotificationsControlProps> = ({
  lang,
  user,
  onJumpToOrder,
}) => {
  const t = TRANSLATIONS[lang].portal;
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<OperatorNotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [busy, setBusy] = useState(false);

  const loadNotifications = async () => {
    try {
      const headers: Record<string, string> = {};
      if (user) {
        const idToken = await user.getIdToken();
        if (idToken) headers.Authorization = `Bearer ${idToken}`;
      }
      const res = await fetch('/api/operator/notifications', {
        credentials: 'same-origin',
        headers,
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        notifications?: OperatorNotificationRecord[];
        unreadCount?: number;
      };
      if (Array.isArray(data.notifications)) {
        setItems(data.notifications);
      }
      if (typeof data.unreadCount === 'number') {
        setUnreadCount(data.unreadCount);
      }
    } catch {
      // ignore offline
    }
  };

  useEffect(() => {
    loadNotifications();
    const timer = window.setInterval(() => {
      loadNotifications();
    }, 12000);
    return () => window.clearInterval(timer);
  }, [user?.uid]);

  const markRead = async (notificationId?: string, markAll = false) => {
    setBusy(true);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      };
      if (user) {
        const idToken = await user.getIdToken();
        if (idToken) headers.Authorization = `Bearer ${idToken}`;
      }
      const res = await fetch('/api/operator/notifications/read', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify(markAll ? { all: true } : { notificationId }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        notifications?: OperatorNotificationRecord[];
        unreadCount?: number;
      };
      if (Array.isArray(data.notifications)) {
        setItems(data.notifications);
      }
      if (typeof data.unreadCount === 'number') {
        setUnreadCount(data.unreadCount);
      }
    } catch {
      // ignore offline
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) loadNotifications();
        }}
        aria-label={t.notificationsTitle}
        aria-expanded={open}
        className="relative inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-[#12161E] hover:border-emerald-500/60 px-2.5 py-1.5 text-xs font-semibold text-zinc-200 transition-colors cursor-pointer"
      >
        <Bell className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
        <span className="hidden md:inline">{t.notificationsTitle}</span>
        {unreadCount > 0 && (
          <span className="inline-flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-red-600 px-1 font-mono-tabular text-[10px] font-bold text-white">
            {unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl border border-zinc-800 bg-[#11151B] shadow-2xl z-50 overflow-hidden">
          <div className="flex items-center justify-between gap-2 border-b border-zinc-800 px-4 py-3 bg-[#090B0E]">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-emerald-400" aria-hidden="true" />
              <span className="text-xs font-bold text-white">{t.notificationsTitle}</span>
              {unreadCount > 0 && (
                <span className="rounded-full bg-red-600 px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold text-white">
                  {unreadCount}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {unreadCount > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => markRead(undefined, true)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400 hover:underline cursor-pointer disabled:opacity-50"
                >
                  <Check className="h-3 w-3" aria-hidden="true" />
                  <span>{t.markAllReadBtn}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close notifications"
                className="rounded p-0.5 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-zinc-800/80">
            {items.length === 0 ? (
              <div className="p-6 text-center text-xs text-zinc-400">
                {t.notificationsEmpty}
              </div>
            ) : (
              items.slice(0, 30).map((notif) => {
                const isReceipt = notif.type === 'RECEIPT_SUBMITTED';
                return (
                  <div
                    key={notif.id}
                    className={`p-3.5 text-xs space-y-1.5 transition-colors ${
                      notif.read ? 'opacity-65 bg-[#0D1015]' : 'bg-[#121822]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                          isReceipt
                            ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                            : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                        }`}
                      >
                        {isReceipt ? t.notifReceiptTag : t.notifRegisteredTag}
                      </span>
                      <span className="text-[10px] text-zinc-400 font-mono-tabular">
                        {notif.createdAt}
                      </span>
                    </div>
                    <p className="text-zinc-200 leading-relaxed">{notif.message}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="font-mono-tabular text-[11px] text-zinc-400">
                        {notif.participantName} · {notif.phoneNumber}
                      </span>
                      <div className="flex items-center gap-2">
                        {!notif.read && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => markRead(notif.id, false)}
                            className="text-[11px] font-medium text-zinc-400 hover:text-white cursor-pointer"
                          >
                            <Check className="h-3.5 w-3.5 inline" aria-hidden="true" />
                          </button>
                        )}
                        {notif.orderId && (
                          <button
                            type="button"
                            onClick={() => {
                              if (!notif.read) markRead(notif.id, false);
                              setOpen(false);
                              onJumpToOrder(notif.orderId!, notif.lotteryId);
                            }}
                            className="rounded border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-600 hover:text-white px-2 py-0.5 text-[11px] font-semibold text-emerald-300 transition-colors cursor-pointer"
                          >
                            {t.jumpToOrderBtn}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
