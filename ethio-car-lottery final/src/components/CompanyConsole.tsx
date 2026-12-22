import React, { useEffect, useMemo, useState } from 'react';
import { User, signOut } from 'firebase/auth';
import { doc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import {
  Banknote,
  Car,
  Check,
  CheckCircle2,
  Clock,
  CopyPlus,
  Dices,
  Eye,
  Globe,
  LayoutDashboard,
  Loader2,
  LogOut,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  Search,
  ShieldCheck,
  Ticket,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import {
  AuditRecord,
  CarLottery,
  DEFAULT_LOTTERY_TERMS,
  DrawRoundResultRecord,
  MAX_PARTICIPANTS_PER_LOTTERY,
  OperatorAuditLogEntry,
  OperatorSessionProfile,
  PrizeClaimStatus,
  PrizeRecord,
  PurchasedTicketRecord,
  RECENT_WINNERS,
  RecentWinner,
  SEEDED_DRAW_RESULTS,
  SEEDED_PRIZES,
  computeFinancialSummariesFromState,
  formatCombinationBracket,
  formatPendingExpiryRemaining,
  isPaidOrder,
  parseMarketValueInput,
  parseTicketNumber001To2000,
} from '../data/lotteries';
import { LANG_OPTIONS, Language, TRANSLATIONS, formatCurrency } from '../i18n/translations';
import tsegayeLogo from '../assets/images/tsegaye-car-lottery-logo.png';
import {
  DrawLockBadge,
  FinancialSummaryPanel,
  OfflineCashBookingModal,
  OperatorAuditLogPanel,
  OperatorNotificationsControl,
  RejectOrderModal,
  VerifyRefLinks,
} from './PortalSharedModals';
import { OperationType, auth, db, handleFirestoreError } from '../lib/firebase';
import {
  DigitalDrawMachine,
  LiveDrawResult,
  LockedDrawPool,
} from './DigitalDrawMachine';
import { MemberDirectoryRound, MembersTicketHistory } from './MembersTicketHistory';

interface CompanyConsoleProps {
  lang: Language;
  onSelectLang: (next: Language) => void;
  user?: User | null;
  operatorSession?: OperatorSessionProfile | null;
  onOperatorLogout?: () => Promise<void>;
  isAdminPreview: boolean;
  onSwitchRoleView?: (target: 'admin' | 'company' | 'customer') => void;
  lotteries: CarLottery[];
  hasRemoteLotteries: boolean;
  orders: PurchasedTicketRecord[];
  winners?: RecentWinner[];
  prizes?: PrizeRecord[];
  drawResults?: DrawRoundResultRecord[];
  onUpdatePrizeStatus?: (prizeId: string, nextStatus: PrizeClaimStatus) => Promise<void>;
  onRefreshBackendState?: () => Promise<void>;
}

type CompanySection =
  | 'overview'
  | 'lotteries'
  | 'members'
  | 'draw'
  | 'orders'
  | 'prizes'
  | 'results';

const DEFAULT_SHOWROOM_IMAGE = '/src/assets/images/car_hyundai_tucson_2024_1795673880237.jpg';

function toLocalDateTimeInput(iso: string): string {
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})/.exec(iso);
  if (match) return match[1];
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '2026-12-25T18:00';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}T${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`;
}

function formatEatDrawDisplay(localDateTime: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(localDateTime);
  if (!match) return 'Jan 20, 2027 · 6:00 PM EAT';
  const dateObj = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5])
  );
  const datePart = dateObj.toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  });
  const timePart = dateObj.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return `${datePart} · ${timePart} EAT`;
}

export const CompanyConsole: React.FC<CompanyConsoleProps> = ({
  lang,
  onSelectLang,
  user = null,
  operatorSession = null,
  onOperatorLogout,
  isAdminPreview,
  onSwitchRoleView,
  lotteries,
  hasRemoteLotteries,
  orders,
  winners = RECENT_WINNERS,
  prizes = SEEDED_PRIZES,
  drawResults = SEEDED_DRAW_RESULTS,
  onUpdatePrizeStatus,
  onRefreshBackendState,
}) => {
  const t = TRANSLATIONS[lang].portal;
  const tl = TRANSLATIONS[lang];
  const effectiveOperatorEmail = (operatorSession?.email || user?.email || '').trim().toLowerCase();

  const buildStaffHeaders = async (withJson = false): Promise<Record<string, string>> => {
    const headers: Record<string, string> = {
      'X-Requested-With': 'XMLHttpRequest',
    };
    if (withJson) {
      headers['Content-Type'] = 'application/json';
    }
    if (user) {
      const idToken = await user.getIdToken();
      if (idToken) {
        headers.Authorization = `Bearer ${idToken}`;
      }
    }
    return headers;
  };

  const [section, setSection] = useState<CompanySection>('overview');
  const [actionBusy, setActionBusy] = useState(false);
  const [statusBanner, setStatusBanner] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [resultsFilter, setResultsFilter] = useState<
    'all' | 'REGISTERED_MATCH' | 'UNREGISTERED_REDRAW'
  >('all');

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newTrim, setNewTrim] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [newCarModelYear, setNewCarModelYear] = useState('');
  const [newStartingTicket, setNewStartingTicket] = useState('');
  const [newMarketValue, setNewMarketValue] = useState('');
  const [newTicketPrice, setNewTicketPrice] = useState('');
  const [newTotalTickets, setNewTotalTickets] = useState('');
  const [newRequireFullSold, setNewRequireFullSold] = useState(false);
  const [newDrawDate, setNewDrawDate] = useState('');
  const [newSpecs, setNewSpecs] = useState('');
  const [createError, setCreateError] = useState('');

  const [editingLottery, setEditingLottery] = useState<CarLottery | null>(null);
  const [editName, setEditName] = useState('');
  const [editDrawDate, setEditDrawDate] = useState('');
  const [editOperatorEmail, setEditOperatorEmail] = useState('');
  const [editTicketPrice, setEditTicketPrice] = useState('');
  const [editTotalTickets, setEditTotalTickets] = useState('');
  const [editRequireFullSold, setEditRequireFullSold] = useState(false);
  const [editStatus, setEditStatus] = useState<'active' | 'paused' | 'drawn'>('active');
  const [editError, setEditError] = useState('');

  const [drawLotteryId, setDrawLotteryId] = useState('');
  const [winnerCity, setWinnerCity] = useState('Addis Ababa');
  const [observerName, setObserverName] = useState('Addis Notary & Audit LLP');
  const [orderActionId, setOrderActionId] = useState<string | null>(null);
  const [orderTab, setOrderTab] = useState<'all' | 'pending' | 'confirmed' | 'declined'>('all');
  const [previewReceiptOrder, setPreviewReceiptOrder] =
    useState<PurchasedTicketRecord | null>(null);
  const [rejectingOrder, setRejectingOrder] = useState<PurchasedTicketRecord | null>(null);
  const [showOfflineModal, setShowOfflineModal] = useState(false);
  const [operatorAuditLogs, setOperatorAuditLogs] = useState<OperatorAuditLogEntry[]>([]);
  const [memberRounds, setMemberRounds] = useState<MemberDirectoryRound[]>([]);
  const [memberHistoryLoading, setMemberHistoryLoading] = useState(true);
  const [memberHistoryError, setMemberHistoryError] = useState('');

  const loadOperatorAuditLogs = async () => {
    try {
      const headers = await buildStaffHeaders(false);
      const res = await fetch('/api/operator/audit-logs', {
        credentials: 'same-origin',
        headers,
      });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.logs)) {
        setOperatorAuditLogs(data.logs);
      }
    } catch {
      // ignore offline
    }
  };

  React.useEffect(() => {
    loadOperatorAuditLogs();
  }, [orders.length, lotteries.length, prizes.length, effectiveOperatorEmail]);

  useEffect(() => {
    let active = true;
    setMemberHistoryLoading(true);
    setMemberHistoryError('');
    const loadMembers = async () => {
      try {
        const headers = await buildStaffHeaders(false);
        const response = await fetch('/api/members-by-lottery?view=operator', {
          credentials: 'same-origin',
          headers,
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(data.detail || 'Unable to load member ticket history.');
        }
        if (active) {
          setMemberRounds(Array.isArray(data.rounds) ? data.rounds : []);
        }
      } catch (error: unknown) {
        if (active) {
          setMemberHistoryError(
            error instanceof Error ? error.message : 'Unable to load member ticket history.'
          );
        }
      } finally {
        if (active) setMemberHistoryLoading(false);
      }
    };
    void loadMembers();
    return () => {
      active = false;
    };
  }, [effectiveOperatorEmail, isAdminPreview, lotteries.length, user]);

  const assignedLotteries = useMemo(() => {
    if (isAdminPreview) return lotteries;
    return lotteries.filter((l) => (l.operatorEmail || '').toLowerCase() === effectiveOperatorEmail);
  }, [lotteries, isAdminPreview, effectiveOperatorEmail]);

  const activeAssigned = useMemo(
    () => assignedLotteries.filter((l) => (l.status ?? 'active') === 'active'),
    [assignedLotteries]
  );

  const assignedOrdersBase = useMemo(() => {
    return isAdminPreview
      ? orders
      : orders.filter((o) => (o.operatorEmail || '').toLowerCase() === effectiveOperatorEmail);
  }, [orders, isAdminPreview, effectiveOperatorEmail]);

  const orderTabCounts = useMemo(() => {
    let pending = 0;
    let confirmed = 0;
    let declined = 0;
    for (const o of assignedOrdersBase) {
      if (o.status === 'PENDING') pending += 1;
      else if (o.status === 'FAILED') declined += 1;
      else if (isPaidOrder(o)) confirmed += 1;
    }
    return { all: assignedOrdersBase.length, pending, confirmed, declined };
  }, [assignedOrdersBase]);

  const assignedOrders = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return assignedOrdersBase.filter((o) => {
      if (orderTab === 'pending' && o.status !== 'PENDING') return false;
      if (orderTab === 'confirmed' && !isPaidOrder(o)) return false;
      if (orderTab === 'declined' && o.status !== 'FAILED') return false;
      if (!q) return true;
      return (
        o.id.toLowerCase().includes(q) ||
        o.carName.toLowerCase().includes(q) ||
        o.telebirrRef.toLowerCase().includes(q) ||
        o.phoneNumber.toLowerCase().includes(q) ||
        (o.participantName || '').toLowerCase().includes(q) ||
        (o.senderAccountNumber || '').toLowerCase().includes(q)
      );
    });
  }, [assignedOrdersBase, orderTab, searchTerm]);

  const [pendingPreviewOrderId, setPendingPreviewOrderId] = useState<string | null>(null);

  useEffect(() => {
    if (!pendingPreviewOrderId) return;
    const matched = orders.find((o) => o.id === pendingPreviewOrderId);
    if (matched) {
      if (matched.receiptUrl) {
        setPreviewReceiptOrder(matched);
      }
      setPendingPreviewOrderId(null);
    }
  }, [orders, pendingPreviewOrderId]);

  const handleJumpToOrder = async (orderId: string) => {
    setSection('orders');
    setOrderTab('all');
    setSearchTerm(orderId);
    setPendingPreviewOrderId(orderId);
    await onRefreshBackendState?.();
  };

  const totalTicketsSold = useMemo(
    () => assignedLotteries.reduce((sum, l) => sum + l.ticketsSold, 0),
    [assignedLotteries]
  );

  const assignedLotteryIdSet = useMemo(
    () => new Set(assignedLotteries.map((l) => l.id)),
    [assignedLotteries]
  );

  const visiblePrizes = useMemo(() => {
    if (isAdminPreview) return prizes;
    return prizes.filter((p) => assignedLotteryIdSet.has(p.lotteryId));
  }, [prizes, isAdminPreview, assignedLotteryIdSet]);

  const visibleResults = useMemo(() => {
    const base = isAdminPreview
      ? drawResults
      : drawResults.filter((r) => assignedLotteryIdSet.has(r.lotteryId));
    if (resultsFilter === 'all') return base;
    return base.filter((r) => r.outcomeStatus === resultsFilter);
  }, [drawResults, isAdminPreview, assignedLotteryIdSet, resultsFilter]);

  const assignedFinancialSummaries = useMemo(
    () => computeFinancialSummariesFromState(assignedLotteries, assignedOrders),
    [assignedLotteries, assignedOrders]
  );

  const selectedDrawLottery = useMemo(
    () =>
      assignedLotteries.find((l) => l.id === (drawLotteryId || activeAssigned[0]?.id)) ??
      activeAssigned[0] ??
      null,
    [assignedLotteries, drawLotteryId, activeAssigned]
  );

  const selectedDrawPendingCount = useMemo(
    () =>
      selectedDrawLottery
        ? orders.filter(
            (o) => o.lotteryId === selectedDrawLottery.id && o.status === 'PENDING'
          ).length
        : 0,
    [orders, selectedDrawLottery]
  );

  const resetCreateModalFields = () => {
    setNewName('');
    setNewTrim('');
    setNewCategory('');
    setNewCarModelYear('');
    setNewStartingTicket('0001');
    setNewMarketValue('');
    setNewTicketPrice('');
    setNewTotalTickets(String(MAX_PARTICIPANTS_PER_LOTTERY));
    setNewRequireFullSold(false);
    setNewDrawDate('');
    setNewSpecs('');
    setCreateError('');
  };

  const handleCloneForNextRound = (car: CarLottery) => {
    const nextName = /\bRound\s+(\d+)/i.test(car.name)
      ? car.name.replace(/\bRound\s+(\d+)/i, (_, n) => `Round ${Number(n) + 1}`)
      : `${car.name} — Next Round`;
    setNewName(nextName);
    setNewTrim(car.trim);
    setNewCategory(car.category);
    setNewCarModelYear(car.carModelYear || '');
    setNewStartingTicket('0001');
    setNewMarketValue(car.marketValueDisplay || String(car.marketValueEtb));
    setNewTicketPrice(String(car.ticketPriceEtb));
    setNewTotalTickets(String(MAX_PARTICIPANTS_PER_LOTTERY));
    setNewRequireFullSold(Boolean(car.requireFullSoldBeforeDraw));
    setNewDrawDate('');
    setNewSpecs(car.specs);
    setCreateError('');
    setShowCreateModal(true);
  };

  const handleCreateAssignedLottery = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError('');

    const name = newName.trim();
    const trim = newTrim.trim();
    const category = newCategory.trim();
    const carModelYear = newCarModelYear.trim();
    const startingTicketNumber = newStartingTicket.trim();
    const marketValueDisplay = newMarketValue.trim();
    const marketValueEtb = parseMarketValueInput(marketValueDisplay);
    const ticketPriceEtb = Math.round(Number(newTicketPrice));
    const totalTickets = Math.round(Number(newTotalTickets));
    const specs = newSpecs.trim();
    const requireFullSoldBeforeDraw = Boolean(newRequireFullSold);
    const operatorEmail = operatorSession?.email || user?.email || 'operator@tsegayecarlottery.com';

    if (name.length < 2 || trim.length < 2 || category.length < 2 || carModelYear.length < 2) {
      setCreateError('Please fill in Vehicle Name, Trim / Edition, Category, and Car Model & Year.');
      return;
    }
    if (!startingTicketNumber) {
      setCreateError(t.invalidStartTicketErr);
      return;
    }
    if (!Number.isFinite(marketValueEtb) || marketValueEtb <= 0) {
      setCreateError(t.invalidMarketValueErr);
      return;
    }
    if (!Number.isFinite(ticketPriceEtb) || ticketPriceEtb < 1) {
      setCreateError('Ticket price must be at least 1 ETB.');
      return;
    }
    if (
      !Number.isFinite(totalTickets) ||
      totalTickets < 1 ||
      totalTickets > MAX_PARTICIPANTS_PER_LOTTERY
    ) {
      setCreateError(`Total tickets must be between 1 and ${MAX_PARTICIPANTS_PER_LOTTERY}.`);
      return;
    }
    if (!newDrawDate.trim()) {
      setCreateError('Please choose a scheduled draw date and time.');
      return;
    }
    setActionBusy(true);
    const slug = `${name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'vehicle'}-${Date.now().toString().slice(-4)}`;
    const displayDate = formatEatDrawDisplay(newDrawDate);
    const drawDateIso = `${newDrawDate}:00+03:00`;

    try {
      const headers = await buildStaffHeaders(true);
      const apiRes = await fetch('/api/lotteries', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({
          id: slug,
          name,
          trim,
          category,
          carModelYear,
          startingTicketNumber,
          marketValueDisplay,
          marketValueEtb,
          ticketPriceEtb,
          requireFullSoldBeforeDraw,
          totalTickets,
          drawDateLocal: newDrawDate,
          drawDateIso,
          drawDateDisplay: displayDate,
          specs,
          operatorEmail,
          image: DEFAULT_SHOWROOM_IMAGE,
        }),
      });
      if (!apiRes.ok) {
        const errData = await apiRes.json().catch(() => ({}));
        throw new Error(errData.detail || `Unable to create lottery (HTTP ${apiRes.status})`);
      }
      const createdLottery: { serviceFeeEtb: number } = await apiRes.json();

      if (user && user.emailVerified) {
        try {
          await setDoc(doc(db, 'lotteries', slug), {
            id: slug,
            name,
            trim,
            category,
            carModelYear,
            startingTicketNumber,
            marketValueDisplay,
            image: DEFAULT_SHOWROOM_IMAGE,
            marketValueEtb,
            ticketPriceEtb,
            serviceFeeEtb: createdLottery.serviceFeeEtb,
            requireFullSoldBeforeDraw,
            totalTickets,
            ticketsSold: 0,
            drawDateIso,
            drawDateDisplay: displayDate,
            specs,
            terms: DEFAULT_LOTTERY_TERMS,
            operatorEmail,
            status: 'active',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `lotteries/${slug}`);
        }
      }

      await onRefreshBackendState?.();
      await loadOperatorAuditLogs();
      setShowCreateModal(false);
      resetCreateModalFields();
      setStatusBanner(`Created assigned lottery "${name}".`);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Unable to create lottery.');
    } finally {
      setActionBusy(false);
    }
  };

  const openEditModal = (lottery: CarLottery) => {
    setEditingLottery(lottery);
    setEditName(lottery.name);
    setEditDrawDate(toLocalDateTimeInput(lottery.drawDateIso));
    setEditOperatorEmail(lottery.operatorEmail || effectiveOperatorEmail || '');
    setEditTicketPrice(String(lottery.ticketPriceEtb));
    setEditTotalTickets(String(Math.min(lottery.totalTickets, MAX_PARTICIPANTS_PER_LOTTERY)));
    setEditRequireFullSold(Boolean(lottery.requireFullSoldBeforeDraw));
    setEditStatus(lottery.status ?? 'active');
    setEditError('');
  };

  const handleSaveEditLottery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLottery) return;

    const cleanName = editName.trim();
    const cleanEmail = isAdminPreview
      ? editOperatorEmail.trim()
      : editingLottery.operatorEmail || effectiveOperatorEmail || '';
    const parsedPrice = Number(editTicketPrice);
    const parsedTotal = Number(editTotalTickets);

    if (cleanName.length < 2 || cleanName.length > 120) {
      setEditError('Vehicle name must be between 2 and 120 characters.');
      return;
    }
    if (!cleanEmail.includes('@') || cleanEmail.length < 5) {
      setEditError('Please enter a valid operator email address.');
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice < 1) {
      setEditError('Ticket price must be greater than 0 ETB.');
      return;
    }
    if (
      !Number.isFinite(parsedTotal) ||
      parsedTotal < Math.min(Math.max(1, editingLottery.ticketsSold), MAX_PARTICIPANTS_PER_LOTTERY)
    ) {
      setEditError(
        `${t.limitTooLowErr} (${Math.min(editingLottery.ticketsSold, MAX_PARTICIPANTS_PER_LOTTERY).toLocaleString('en-US')}).`
      );
      return;
    }
    if (parsedTotal > MAX_PARTICIPANTS_PER_LOTTERY) {
      setEditError(
        `Total participant limit cannot exceed ${MAX_PARTICIPANTS_PER_LOTTERY.toLocaleString('en-US')}.`
      );
      return;
    }

    const drawDateIso = editDrawDate ? `${editDrawDate}:00+03:00` : editingLottery.drawDateIso;
    const drawDateDisplay = editDrawDate
      ? formatEatDrawDisplay(editDrawDate)
      : editingLottery.drawDateDisplay;

    setEditError('');
    setActionBusy(true);
    try {
      const headers = await buildStaffHeaders(true);
      const putRes = await fetch(`/api/lotteries/${encodeURIComponent(editingLottery.id)}`, {
        method: 'PUT',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({
          name: cleanName,
          drawDateIso,
          drawDateDisplay,
          operatorEmail: cleanEmail,
          ticketPriceEtb: Math.round(parsedPrice),
          requireFullSoldBeforeDraw: editRequireFullSold,
          totalTickets: Math.round(parsedTotal),
          status: editStatus,
        }),
      });
      if (!putRes.ok) {
        const errData = await putRes.json().catch(() => ({}));
        throw new Error(errData.detail || `Unable to update lottery (HTTP ${putRes.status})`);
      }

      if (user && user.emailVerified && hasRemoteLotteries) {
        try {
          await updateDoc(doc(db, 'lotteries', editingLottery.id), {
            name: cleanName,
            drawDateIso,
            drawDateDisplay,
            operatorEmail: cleanEmail,
            ticketPriceEtb: Math.round(parsedPrice),
            requireFullSoldBeforeDraw: editRequireFullSold,
            totalTickets: Math.round(parsedTotal),
            status: editStatus,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `lotteries/${editingLottery.id}`);
        }
      }

      await onRefreshBackendState?.();
      await loadOperatorAuditLogs();
      setStatusBanner(`Updated "${cleanName}".`);
      setEditingLottery(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Unable to save lottery updates.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleToggleRequireFullSold = async (lottery: CarLottery) => {
    const nextVal = !Boolean(lottery.requireFullSoldBeforeDraw);
    setActionBusy(true);
    try {
      const headers = await buildStaffHeaders(true);
      const res = await fetch(
        `/api/lotteries/${encodeURIComponent(lottery.id)}/rules`,
        {
          method: 'PATCH',
          credentials: 'same-origin',
          headers,
          body: JSON.stringify({ requireFullSoldBeforeDraw: nextVal }),
        }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || `HTTP ${res.status}`);
      }
      if (user && user.emailVerified && hasRemoteLotteries) {
        await updateDoc(doc(db, 'lotteries', lottery.id), {
          requireFullSoldBeforeDraw: nextVal,
          updatedAt: serverTimestamp(),
        });
      }
      await onRefreshBackendState?.();
      await loadOperatorAuditLogs();
      setStatusBanner(
        `${lottery.name}: full-sold draw lock ${nextVal ? 'ENABLED' : 'DISABLED'}.`
      );
    } catch (err) {
      setStatusBanner(err instanceof Error ? err.message : 'Failed to toggle draw rule.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleToggleStatus = async (lottery: CarLottery) => {
    const nextStatus = lottery.status === 'paused' ? 'active' : 'paused';
    setActionBusy(true);
    try {
      const headers = await buildStaffHeaders(true);
      const res = await fetch(`/api/lotteries/${encodeURIComponent(lottery.id)}`, {
        method: 'PUT',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || `HTTP ${res.status}`);
      }
      if (user && user.emailVerified && hasRemoteLotteries) {
        try {
          await updateDoc(doc(db, 'lotteries', lottery.id), {
            status: nextStatus,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `lotteries/${lottery.id}`);
        }
      }
      await onRefreshBackendState?.();
      await loadOperatorAuditLogs();
      setStatusBanner(`${lottery.name} → ${nextStatus}`);
    } catch (err) {
      setStatusBanner(err instanceof Error ? err.message : 'Unable to update lottery status.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleOrderVerification = async (
    order: PurchasedTicketRecord,
    action: 'approve' | 'reject',
    rejectionReason?: string
  ) => {
    setOrderActionId(order.id);
    try {
      const headers = await buildStaffHeaders(action === 'reject');
      const res = await fetch(`/api/orders/${encodeURIComponent(order.id)}/${action}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body:
          action === 'reject'
            ? JSON.stringify({ rejectionReason: rejectionReason || '' })
            : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || `Unable to ${action} order.`);
      }
      await onRefreshBackendState?.();
      await loadOperatorAuditLogs();
      setPreviewReceiptOrder((prev) =>
        prev && prev.id === order.id ? (data.order as PurchasedTicketRecord) || null : prev
      );
      setRejectingOrder(null);
      setStatusBanner(
        action === 'approve'
          ? `${t.orderApprovedNotice} (${order.id})`
          : `${t.orderDeclinedNotice} (${order.id})`
      );
    } catch (err) {
      setStatusBanner(
        err instanceof Error ? err.message : `Unable to ${action} order.`
      );
    } finally {
      setOrderActionId(null);
    }
  };

  const lockOfficialDrawPool = async (targetLotteryId: string): Promise<LockedDrawPool> => {
    const target = assignedLotteries.find((l) => l.id === targetLotteryId);
    if (!target) throw new Error('No active assigned lottery selected.');
    const response = await fetch('/api/draws/lock', {
      method: 'POST',
      credentials: 'same-origin',
      headers: await buildStaffHeaders(true),
      body: JSON.stringify({ lotteryId: target.id }),
    });
    const data = (await response.json().catch(() => ({}))) as LockedDrawPool & { detail?: string };
    if (!response.ok) throw new Error(data.detail || `Unable to lock ticket pool (HTTP ${response.status}).`);
    return data;
  };

  const executeOfficialDrawForLottery = async (
    targetLotteryId: string,
    lockId: string
  ): Promise<LiveDrawResult> => {
    const target =
      assignedLotteries.find((l) => l.id === targetLotteryId) ??
      activeAssigned[0];
    if (!target) {
      throw new Error('No active assigned lottery selected.');
    }

    setActionBusy(true);
    try {
      const headers = await buildStaffHeaders(true);
      const apiRes = await fetch('/api/draws', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({
          lotteryId: target.id,
          lockId,
          winnerCity: winnerCity.trim() || 'Addis Ababa',
          observer: observerName.trim() || 'Addis Notary & Audit LLP',
        }),
      });

      const apiData = (await apiRes.json().catch(() => ({}))) as Partial<
        LiveDrawResult & {
          detail?: string;
          winnerRecord?: RecentWinner;
          winnerRecords?: RecentWinner[];
          auditRecord?: AuditRecord;
          auditRecords?: AuditRecord[];
        }
      >;

      if (!apiRes.ok) {
        const errMsg =
          apiData.detail ||
          `Unable to execute official draw (HTTP ${apiRes.status}).`;
        setStatusBanner(errMsg);
        throw new Error(errMsg);
      }

      const drawId = apiData.drawId!;
      const winnerRecord = apiData.winnerRecord;
      const auditRecord = apiData.auditRecord;
      const winnerRecords = apiData.winnerRecords?.length
        ? apiData.winnerRecords
        : winnerRecord ? [winnerRecord] : [];
      const auditRecords = apiData.auditRecords?.length
        ? apiData.auditRecords
        : auditRecord ? [auditRecord] : [];

      if (user && user.emailVerified && winnerRecords.length && auditRecords.length) {
        try {
          const batch = writeBatch(db);
          auditRecords.forEach((record, index) => {
            batch.set(doc(db, 'auditLogs', `${record.drawId}-${index + 1}`), {
              drawId: record.drawId,
              vehicle: record.vehicle,
              drawDate: record.drawDate,
              totalPool: record.totalPool,
              winningTicket: record.winningTicket,
              lockedParticipantCount: apiData.lockedParticipantCount,
              drawTimestamp: apiData.drawTimestamp,
              actorEmail: apiData.actorEmail,
              verificationHash: record.verificationHash,
              observer: record.observer,
              prizeTier: record.prizeTier,
              createdAt: serverTimestamp(),
            });
          });
          winnerRecords.forEach((record) => {
            batch.set(doc(db, 'winners', record.id), {
              ...record,
              createdAt: serverTimestamp(),
            });
          });
          if (hasRemoteLotteries) {
            batch.update(doc(db, 'lotteries', target.id), {
              status: 'drawn',
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `auditLogs/${auditRecords[0].drawId}`);
        }
      }

      await onRefreshBackendState?.();

      setStatusBanner(
        `Draw ${drawId} completed: ${target.name} · ${apiData.lockedParticipantCount} tickets locked · ${apiData.prizeWinners?.length || 0} prize winners · ${(apiData.drawAttempts?.length || 0).toLocaleString()} rolls logged.`
      );

      return apiData as LiveDrawResult;
    } finally {
      setActionBusy(false);
    }
  };

  const drawBackupWinner = async (lockId: string): Promise<LiveDrawResult> => {
    const target = assignedLotteries.find((l) => l.id === drawLotteryId) ?? activeAssigned[0];
    if (!target) throw new Error('No active assigned lottery selected.');
    const response = await fetch('/api/draws/backup', {
      method: 'POST',
      credentials: 'same-origin',
      headers: await buildStaffHeaders(true),
      body: JSON.stringify({ lotteryId: target.id, lockId, winnerCity }),
    });
    const data = (await response.json().catch(() => ({}))) as LiveDrawResult & {
      detail?: string;
      winnerRecord?: RecentWinner;
      auditRecord?: AuditRecord;
    };
    if (!response.ok) throw new Error(data.detail || `Unable to select backup winner (HTTP ${response.status}).`);
    if (user?.emailVerified && data.winnerRecord && data.auditRecord) {
      try {
        const batch = writeBatch(db);
        batch.set(doc(db, 'auditLogs', data.auditRecord.drawId), {
          ...data.auditRecord,
          lockedParticipantCount: data.lockedParticipantCount,
          actorEmail: data.actorEmail,
          drawTimestamp: data.drawTimestamp,
          createdAt: serverTimestamp(),
        });
        batch.set(doc(db, 'winners', data.winnerRecord.id), {
          ...data.winnerRecord,
          createdAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `auditLogs/${data.auditRecord.drawId}`);
      }
    }
    await onRefreshBackendState?.();
    return data;
  };

  const sendWinnerSms = async (lockId: string, ticketId: string): Promise<void> => {
    const target = assignedLotteries.find((l) => l.id === drawLotteryId) ?? activeAssigned[0];
    if (!target) throw new Error('No active assigned lottery selected.');
    const response = await fetch('/api/draws/winner-sms', {
      method: 'POST',
      credentials: 'same-origin',
      headers: await buildStaffHeaders(true),
      body: JSON.stringify({ lotteryId: target.id, lockId, ticketId }),
    });
    const data = (await response.json().catch(() => ({}))) as { detail?: string };
    if (!response.ok) throw new Error(data.detail || `Unable to send winner SMS (HTTP ${response.status}).`);
    setStatusBanner(`Winner SMS sent for ticket ${ticketId}.`);
  };

  const navItems: {
    id: CompanySection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'overview', label: t.overview, icon: LayoutDashboard },
    { id: 'lotteries', label: t.lotteries, icon: Car },
    { id: 'members', label: 'Members & Ticket History', icon: Users },
    { id: 'draw', label: t.draw, icon: Dices },
    { id: 'orders', label: t.orders, icon: Ticket },
    { id: 'prizes', label: t.prizes, icon: Trophy },
    { id: 'results', label: t.results, icon: Clock },
  ];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#090B0E] text-slate-900 dark:text-zinc-100 flex flex-col lg:flex-row">
      <aside className="w-full lg:w-64 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#0D1015] shrink-0 flex flex-col justify-between">
        <div>
          <div className="h-[2px] w-full bg-gradient-to-r from-emerald-600 via-amber-500 to-red-600" />
          <div className="px-5 py-4 border-b border-slate-200 dark:border-zinc-800">
            <img
              src={tsegayeLogo}
              alt={tl.brand}
              className="h-12 w-auto max-w-[196px] object-contain block"
            />
            <span className="text-xs text-amber-600 dark:text-amber-400 font-medium">
              {t.companyTitle}
            </span>
          </div>

          <nav className="p-3 flex lg:flex-col gap-1 overflow-x-auto">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-900 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="hidden lg:block p-4 border-t border-slate-200 dark:border-zinc-800 space-y-2">
          {operatorSession?.companyName && (
            <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 truncate">
              {operatorSession.companyName}
            </p>
          )}
          <p className="text-xs text-slate-500 dark:text-zinc-400 truncate">
            {operatorSession?.email || user?.email || ''}
          </p>
          <button
            type="button"
            onClick={() => {
              if (operatorSession && onOperatorLogout) {
                onOperatorLogout().catch(() => {});
              } else {
                signOut(auth).catch(() => {});
              }
            }}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-zinc-700 px-3 py-2 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:text-red-500 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.signOut}</span>
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="min-h-16 border-b border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#0D1015] px-4 sm:px-8 py-2 flex flex-wrap items-center justify-between gap-4">
          <div className="text-sm font-semibold text-slate-900 dark:text-white">
            {t.companyTitle}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {isAdminPreview && onSwitchRoleView && (
              <div className="flex items-center gap-1 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] p-1">
                <button
                  type="button"
                  onClick={() => onSwitchRoleView('admin')}
                  className="rounded-md px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  {t.roleAdmin}
                </button>
                <button
                  type="button"
                  onClick={() => onSwitchRoleView('company')}
                  className="rounded-md px-2.5 py-1 text-xs font-semibold bg-amber-600 text-white cursor-pointer"
                >
                  {t.roleCompany}
                </button>
                <button
                  type="button"
                  onClick={() => onSwitchRoleView('customer')}
                  className="rounded-md px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  {t.roleCustomer}
                </button>
              </div>
            )}

            <OperatorNotificationsControl
              lang={lang}
              user={user}
              onJumpToOrder={handleJumpToOrder}
            />

            <div
              role="group"
              aria-label="Language"
              className="inline-flex items-center gap-0.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-[#11151B] p-0.5"
            >
              <Globe className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 ml-1.5 mr-0.5 hidden sm:block" aria-hidden="true" />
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
                      active
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {opt.short}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setShowOfflineModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/10 hover:bg-amber-500/20 px-3.5 py-2 text-xs sm:text-sm font-semibold text-amber-700 dark:text-amber-300 cursor-pointer whitespace-nowrap"
            >
              <Banknote className="h-4 w-4" aria-hidden="true" />
              <span>{t.bookOfflineCashBtn}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSection('lotteries');
                resetCreateModalFields();
                setShowCreateModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-xs sm:text-sm font-semibold text-white cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{t.newLottery}</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 space-y-6 max-w-6xl w-full">
          {statusBanner && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{statusBanner}</span>
              </div>
              <button
                type="button"
                onClick={() => setStatusBanner('')}
                className="cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {section === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] p-5">
                  <p className="text-xs text-slate-500 dark:text-zinc-400">{t.lotteries}</p>
                  <p className="mt-2 font-mono-tabular text-2xl font-bold">
                    {activeAssigned.length} / {assignedLotteries.length}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] p-5">
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    {tl.lotteries.sold}
                  </p>
                  <p className="mt-2 font-mono-tabular text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                    {totalTicketsSold.toLocaleString('en-US')}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] p-5">
                  <p className="text-xs text-slate-500 dark:text-zinc-400">{t.orders}</p>
                  <p className="mt-2 font-mono-tabular text-2xl font-bold">
                    {assignedOrders.length}
                  </p>
                </div>
              </div>

              <FinancialSummaryPanel
                lang={lang}
                user={user}
                summaries={assignedFinancialSummaries}
                onError={(msg) => setStatusBanner(msg)}
              />

              <OperatorAuditLogPanel lang={lang} logs={operatorAuditLogs} />
            </div>
          )}

          {section === 'lotteries' && (
            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 dark:border-zinc-800 text-xs text-slate-500 dark:text-zinc-400">
                  <tr>
                    <th className="py-3 px-5 font-medium">{tl.rules.colVehicle}</th>
                    <th className="py-3 px-4 font-medium">{tl.lotteries.ticketPrice}</th>
                    <th className="py-3 px-4 font-medium">{tl.lotteries.sold}</th>
                    <th className="py-3 px-4 font-medium">{tl.rules.colDate}</th>
                    <th className="py-3 px-5 font-medium text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-zinc-800">
                  {assignedLotteries.map((car) => {
                    const status = car.status ?? 'active';
                    return (
                      <tr key={car.id}>
                        <td className="py-3.5 px-5">
                          <p className="font-medium">{car.name}</p>
                          <p className="text-xs text-slate-500 dark:text-zinc-400">
                            {car.trim}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 font-mono-tabular text-xs font-semibold">
                          {formatCurrency(car.ticketPriceEtb, lang)}
                        </td>
                        <td className="py-3.5 px-4 font-mono-tabular text-xs">
                          {car.ticketsSold.toLocaleString('en-US')} /{' '}
                          {Math.min(car.totalTickets, MAX_PARTICIPANTS_PER_LOTTERY).toLocaleString('en-US')}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-500 dark:text-zinc-400">
                          {car.drawDateDisplay}
                        </td>
                        <td className="py-3.5 px-5 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleCloneForNextRound(car)}
                              disabled={actionBusy}
                              title={t.cloneForNextRound}
                              aria-label={t.cloneForNextRound}
                              className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 transition-colors cursor-pointer"
                            >
                              <CopyPlus className="h-3.5 w-3.5" aria-hidden="true" />
                              <span className="hidden xl:inline">{t.cloneForNextRound}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(car)}
                              disabled={actionBusy}
                              title={t.editLottery}
                              aria-label={t.editLottery}
                              className="rounded-md border border-slate-200 dark:border-zinc-700 p-1.5 text-slate-600 dark:text-zinc-300 hover:border-emerald-500 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors cursor-pointer"
                            >
                              <Pencil className="h-4 w-4" aria-hidden="true" />
                            </button>
                            {status !== 'drawn' ? (
                              <button
                                type="button"
                                onClick={() => handleToggleStatus(car)}
                                disabled={actionBusy}
                                title={status === 'paused' ? 'Resume' : 'Pause'}
                                aria-label={status === 'paused' ? 'Resume' : 'Pause'}
                                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-zinc-700 px-2.5 py-1 text-xs font-medium cursor-pointer"
                              >
                                {status === 'paused' ? (
                                  <PlayCircle className="h-3.5 w-3.5 text-emerald-500" />
                                ) : (
                                  <PauseCircle className="h-3.5 w-3.5 text-amber-500" />
                                )}
                                <span className="capitalize">{status}</span>
                              </button>
                            ) : (
                              <span className="text-xs capitalize text-slate-500">{status}</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {section === 'members' && (
            <MembersTicketHistory
              lang={lang}
              rounds={memberRounds}
              operatorView
              showTestMembers
              loading={memberHistoryLoading}
              error={memberHistoryError}
            />
          )}

          {section === 'draw' && (
            <div className="space-y-6">
              <div className="max-w-2xl rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] p-6 space-y-5">
                <h2 className="font-display text-xl font-bold">{t.draw}</h2>
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium mb-1.5">
                      {tl.rules.colVehicle}
                    </label>
                    <select
                      value={drawLotteryId || activeAssigned[0]?.id || ''}
                      onChange={(e) => setDrawLotteryId(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3.5 py-2.5 text-sm"
                    >
                      {activeAssigned.map((car) => (
                        <option key={car.id} value={car.id}>
                          {car.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1.5">Winner Neighborhood / City</label>
                    <input
                      type="text"
                      value={winnerCity}
                      onChange={(e) => setWinnerCity(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1.5">
                      {tl.rules.colObserver}
                    </label>
                    <input
                      type="text"
                      value={observerName}
                      onChange={(e) => setObserverName(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3.5 py-2.5 text-sm"
                    />
                  </div>
                  {selectedDrawLottery && (
                    <DrawLockBadge
                      lang={lang}
                      lottery={selectedDrawLottery}
                      pendingCount={selectedDrawPendingCount}
                      busy={actionBusy}
                      onToggleRule={() => handleToggleRequireFullSold(selectedDrawLottery)}
                    />
                  )}
                </div>
              </div>

              <DigitalDrawMachine
                lotteryId={drawLotteryId || activeAssigned[0]?.id || ''}
                vehicle={selectedDrawLottery?.name || 'Select a vehicle'}
                image={selectedDrawLottery?.image}
                onLock={lockOfficialDrawPool}
                winnerCity={winnerCity.trim() || 'Addis Ababa'}
                observer={observerName.trim() || 'Addis Notary & Audit LLP'}
                onDraw={(lockId) =>
                  executeOfficialDrawForLottery(
                    drawLotteryId || activeAssigned[0]?.id || '',
                    lockId
                  )
                }
                onBackup={drawBackupWinner}
                onSendSms={sendWinnerSms}
              />
            </div>
          )}

          {section === 'orders' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] p-1 text-xs">
                  {(
                    [
                      { id: 'all', label: `${t.ordersTabAll} (${orderTabCounts.all})` },
                      { id: 'pending', label: `${t.ordersTabPending} (${orderTabCounts.pending})` },
                      { id: 'confirmed', label: `${t.ordersTabConfirmed} (${orderTabCounts.confirmed})` },
                      { id: 'declined', label: `${t.ordersTabDeclined} (${orderTabCounts.declined})` },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setOrderTab(tab.id)}
                      className={`rounded-lg px-3 py-1.5 font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        orderTab === tab.id
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="relative w-full sm:max-w-xs">
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search order, name, phone, sender account..."
                    className="w-full rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] pl-9 pr-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 dark:border-zinc-800 text-xs text-slate-500 dark:text-zinc-400">
                    <tr>
                      <th className="py-3 px-5 font-medium">{tl.checkout.orderRef}</th>
                      <th className="py-3 px-4 font-medium">{tl.rules.colVehicle}</th>
                      <th className="py-3 px-4 font-medium">{tl.dashboard.colTickets}</th>
                      <th className="py-3 px-4 font-medium">{t.senderCol}</th>
                      <th className="py-3 px-4 font-medium">{t.receiptCol}</th>
                      <th className="py-3 px-4 font-medium">{tl.dashboard.colTotalPaid}</th>
                      <th className="py-3 px-5 font-medium text-right">{t.actionsCol}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-zinc-800">
                    {assignedOrders.map((ord) => {
                      const isRowBusy = orderActionId === ord.id;
                      const isPending = ord.status === 'PENDING';
                      const hold = isPending
                        ? formatPendingExpiryRemaining(ord.expiresAtIso, ord.purchasedAtMs)
                        : null;
                      const txRefVal = ord.transactionRef || ord.telebirrRef;
                      return (
                        <tr key={ord.id}>
                          <td className="py-3 px-5">
                            <p className="font-mono-tabular text-xs font-semibold">{ord.id}</p>
                            {ord.participantName && (
                              <p className="text-xs font-medium text-slate-700 dark:text-zinc-200">
                                {ord.participantName}
                              </p>
                            )}
                            <p className="font-mono-tabular text-[11px] text-slate-500 dark:text-zinc-400">
                              {ord.phoneNumber} · {ord.paymentChannel || 'Telebirr'} · {txRefVal}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              {hold && (
                                <span className="inline-flex rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                  {hold.label}
                                </span>
                              )}
                              {ord.duplicateReceiptImage && (
                                <span
                                  title={`${t.duplicateReceiptHint} ${(ord.duplicateReceiptOrderIds || []).join(', ')}`}
                                  className="inline-flex rounded border border-amber-500/60 bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-200"
                                >
                                  {t.duplicateReceiptBadge}
                                </span>
                              )}
                              {ord.agentCode && (
                                <span className="inline-flex rounded border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                                  {ord.agentCode}
                                </span>
                              )}
                            </div>
                            <div className="mt-1">
                              <VerifyRefLinks lang={lang} txRef={txRefVal} />
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs">{ord.carName}</td>
                          <td className="py-3 px-4 font-mono-tabular text-xs">
                            {ord.ticketIndexNumbers &&
                              ord.ticketIndexNumbers.length > 0 &&
                              ord.ticketIndexNumbers.some(
                                (idx, i) =>
                                  idx.replace(/^#/, '') !==
                                  String(ord.ticketNumbers[i] || '').replace(/^#/, '')
                              ) && (
                                <span className="block font-semibold text-emerald-700 dark:text-emerald-400">
                                  {ord.ticketIndexNumbers
                                    .map((idx) => parseTicketNumber001To2000(idx) ?? idx)
                                    .join(', ')}
                                </span>
                              )}
                            <span
                              data-status={isPending ? 'pending' : ord.status === 'PAID' ? 'sold' : 'available'}
                              className="rounded border px-1.5 py-0.5"
                            >
                              {ord.ticketNumbers.map(formatCombinationBracket).join(', ')}
                            </span>
                          </td>
                          <td className="py-3 px-4 font-mono-tabular text-xs text-slate-600 dark:text-zinc-300">
                            {ord.senderAccountNumber || '—'}
                          </td>
                          <td className="py-3 px-4 text-xs">
                            {ord.receiptUrl ? (
                              <button
                                type="button"
                                onClick={() => setPreviewReceiptOrder(ord)}
                                className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 cursor-pointer whitespace-nowrap"
                              >
                                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>{t.viewReceipt}</span>
                              </button>
                            ) : (
                              <span className="text-slate-400 dark:text-zinc-500">
                                {t.noReceipt}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 font-mono-tabular text-xs font-semibold">
                            {formatCurrency(ord.totalPaidEtb, lang)}
                          </td>
                          <td className="py-3 px-5 text-right">
                            {isPending ? (
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  disabled={isRowBusy}
                                  onClick={() => handleOrderVerification(ord, 'approve')}
                                  className="inline-flex items-center gap-1 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-2.5 py-1.5 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
                                >
                                  {isRowBusy ? (
                                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                                  ) : (
                                    <Check className="h-3 w-3" aria-hidden="true" />
                                  )}
                                  <span>{t.approveOrder}</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isRowBusy}
                                  onClick={() => setRejectingOrder(ord)}
                                  className="inline-flex items-center gap-1 rounded-md border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 hover:bg-red-100 dark:hover:bg-red-950/60 disabled:opacity-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 cursor-pointer whitespace-nowrap"
                                >
                                  <X className="h-3 w-3" aria-hidden="true" />
                                  <span>{t.declineOrder}</span>
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex flex-col items-end gap-1">
                                <span
                                  className={`inline-flex items-center rounded px-2 py-0.5 text-xs font-semibold ${
                                    ord.status === 'FAILED'
                                      ? 'bg-red-500/10 text-red-600 dark:text-red-400'
                                      : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                                  }`}
                                >
                                  {ord.status === 'FAILED'
                                    ? tl.customerAuth.declinedBadge
                                    : isPaidOrder(ord)
                                    ? tl.customerAuth.soldBadge
                                    : ord.status}
                                </span>
                                {ord.status === 'FAILED' && ord.rejectionReason && (
                                  <span className="max-w-[200px] truncate text-[10px] text-red-600 dark:text-red-400" title={ord.rejectionReason}>
                                    {ord.rejectionReason}
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {section === 'prizes' && (
            <div className="space-y-5">
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-50 dark:bg-emerald-950/25 px-5 py-4 flex items-start gap-3">
                <ShieldCheck className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-emerald-900 dark:text-emerald-200">
                    {t.repeatWinProtection}
                  </p>
                  <p className="text-xs text-emerald-700 dark:text-emerald-300/90 mt-0.5">
                    {t.excludedWinnersHint}
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] overflow-x-auto">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-zinc-800">
                  <h2 className="font-display text-base font-semibold">
                    {t.prizes} ({visiblePrizes.length})
                  </h2>
                </div>
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 dark:border-zinc-800 text-xs text-slate-500 dark:text-zinc-400">
                    <tr>
                      <th className="py-3 px-5 font-medium">{t.prizeId}</th>
                      <th className="py-3 px-4 font-medium">{tl.winners.colDrawId}</th>
                      <th className="py-3 px-4 font-medium">{tl.rules.colVehicle}</th>
                      <th className="py-3 px-4 font-medium">{tl.winners.colTicketId}</th>
                      <th className="py-3 px-4 font-medium">{tl.rules.colWinning}</th>
                      <th className="py-3 px-4 font-medium">{tl.liveDraw.winnerFullNameLabel}</th>
                      <th className="py-3 px-4 font-medium">{tl.liveDraw.maskedPhoneLabel}</th>
                      <th className="py-3 px-5 font-medium text-right">{t.claimStatus}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-zinc-800">
                    {visiblePrizes.map((pr) => (
                      <tr key={pr.prizeId}>
                        <td className="py-3.5 px-5 font-mono-tabular text-xs font-semibold text-amber-600 dark:text-amber-300">
                          {pr.prizeId}
                        </td>
                        <td className="py-3.5 px-4 font-mono-tabular text-xs">{pr.drawId}</td>
                        <td className="py-3.5 px-4 text-xs font-medium">{pr.vehicle}</td>
                        <td className="py-3.5 px-4 font-mono-tabular text-xs text-emerald-600 dark:text-emerald-400 font-semibold">
                          {pr.winningTicketId}
                        </td>
                        <td className="py-3.5 px-4 font-mono-tabular text-xs font-bold">
                          {formatCombinationBracket(pr.winningCombination)}
                        </td>
                        <td className="py-3.5 px-4 text-xs">{pr.participantName}</td>
                        <td className="py-3.5 px-4 font-mono-tabular text-xs text-slate-500 dark:text-zinc-400">
                          {pr.maskedPhone}
                        </td>
                        <td className="py-3.5 px-5 text-right">
                          <select
                            aria-label={`${t.claimStatus} — ${pr.prizeId}`}
                            value={pr.claimStatus}
                            onChange={async (e) => {
                              const nextStatus = e.target.value as PrizeClaimStatus;
                              await onUpdatePrizeStatus?.(pr.prizeId, nextStatus);
                              setStatusBanner(`Prize ${pr.prizeId} updated to "${nextStatus}".`);
                            }}
                            className="rounded-md border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-2.5 py-1 text-xs cursor-pointer"
                          >
                            <option value="Assigned">{t.claimAssigned}</option>
                            <option value="Verification Pending">{t.claimPending}</option>
                            <option value="Handed Over">{t.claimHandedOver}</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {section === 'results' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-lg font-bold">
                  {tl.winners.resultsTitle} ({visibleResults.length})
                </h2>
                <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] p-1">
                  {(
                    [
                      { id: 'all', label: t.filterAll },
                      { id: 'REGISTERED_MATCH', label: t.filterMatched },
                      { id: 'UNREGISTERED_REDRAW', label: t.filterRedraw },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setResultsFilter(tab.id)}
                      className={`rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap ${
                        resultsFilter === tab.id
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-600 dark:text-zinc-400'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 dark:border-zinc-800 text-xs text-slate-500 dark:text-zinc-400">
                    <tr>
                      <th className="py-3 px-5 font-medium">{tl.winners.colDrawId}</th>
                      <th className="py-3 px-4 font-medium">{tl.winners.colRound}</th>
                      <th className="py-3 px-4 font-medium">{tl.rules.colVehicle}</th>
                      <th className="py-3 px-4 font-medium">{tl.winners.colNumbers}</th>
                      <th className="py-3 px-4 font-medium">{tl.winners.colOutcome}</th>
                      <th className="py-3 px-4 font-medium">{tl.winners.colTicketId}</th>
                      <th className="py-3 px-5 font-medium text-right">{tl.winners.colTime}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-zinc-800">
                    {visibleResults.map((row) => {
                      const isMatch = row.outcomeStatus === 'REGISTERED_MATCH';
                      return (
                        <tr key={row.id}>
                          <td className="py-3 px-5 font-mono-tabular text-xs font-semibold">
                            {row.drawId}
                          </td>
                          <td className="py-3 px-4 font-mono-tabular text-xs font-semibold">
                            R{row.roundNumber}
                          </td>
                          <td className="py-3 px-4 text-xs">{row.vehicle}</td>
                          <td className="py-3 px-4 font-mono-tabular text-xs font-bold text-amber-600 dark:text-amber-300">
                            {row.displayCombination}
                          </td>
                          <td className="py-3 px-4 text-xs">
                            <span
                              className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                                isMatch
                                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                              }`}
                            >
                              {isMatch ? tl.winners.outcomeMatched : tl.winners.outcomeRedraw}
                            </span>
                          </td>
                          <td className="py-3 px-4 font-mono-tabular text-xs">
                            {row.winningTicketId
                              ? `${row.winningTicketId}${row.participantName ? ` · ${row.participantName}` : ''}`
                              : '—'}
                          </td>
                          <td className="py-3 px-5 text-xs text-slate-500 dark:text-zinc-400 text-right whitespace-nowrap">
                            {row.timestampDisplay}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </main>
      </div>

      {showCreateModal && (
        <div
          id="create-lottery-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="company-create-lottery-title"
        >
          <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] p-6 space-y-4 my-auto shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-zinc-800 pb-3">
              <h3
                id="company-create-lottery-title"
                className="font-display text-lg font-bold text-slate-900 dark:text-white"
              >
                {t.newLottery}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowCreateModal(false);
                  resetCreateModalFields();
                }}
                aria-label={t.cancel}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreateAssignedLottery} className="space-y-4">
              {createError && (
                <div className="rounded-lg border border-red-500/50 bg-red-500/10 px-3.5 py-2.5 text-xs font-semibold text-red-600 dark:text-red-300">
                  {createError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label
                    htmlFor="company-new-name"
                    className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5"
                  >
                    {t.vehicleMakeLabel}
                  </label>
                  <input
                    id="company-new-name"
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder={t.vehicleMakePlaceholder}
                    className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="company-new-trim"
                    className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5"
                  >
                    {t.trimEditionLabel}
                  </label>
                  <input
                    id="company-new-trim"
                    type="text"
                    required
                    value={newTrim}
                    onChange={(e) => setNewTrim(e.target.value)}
                    placeholder={t.trimEditionPlaceholder}
                    className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label
                    htmlFor="company-new-category"
                    className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5"
                  >
                    {t.vehicleCategoryLabel}
                  </label>
                  <select
                    id="company-new-category"
                    required
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2.5 text-sm text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                  >
                    <option value="">{t.categoryPlaceholder}</option>
                    <option value="Minivan / Starex">{t.categoryMinivan}</option>
                    <option value="SUV">{t.categorySuv}</option>
                    <option value="Sedan">{t.categorySedan}</option>
                    <option value="Flagship SUV">Flagship SUV</option>
                    <option value="Executive SUV">Executive SUV</option>
                    <option value="Compact Hybrid">Compact Hybrid</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="company-new-model-year"
                    className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5"
                  >
                    {t.carModelYearLabel}
                  </label>
                  <input
                    id="company-new-model-year"
                    type="text"
                    required
                    value={newCarModelYear}
                    onChange={(e) => setNewCarModelYear(e.target.value)}
                    placeholder={t.carModelYearPlaceholder}
                    className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label
                    htmlFor="company-new-starting-ticket"
                    className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5"
                  >
                    {t.startingTicketLabel}
                  </label>
                  <input
                    id="company-new-starting-ticket"
                    type="text"
                    required
                    value={newStartingTicket}
                    readOnly
                    placeholder={t.startingTicketPlaceholder}
                    className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2.5 font-mono-tabular text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="company-new-ticket-price"
                    className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5"
                  >
                    {t.ticketPriceEtbLabel}
                  </label>
                  <input
                    id="company-new-ticket-price"
                    type="number"
                    required
                    min={1}
                    value={newTicketPrice}
                    onChange={(e) => setNewTicketPrice(e.target.value)}
                    placeholder={t.ticketPricePlaceholder}
                    className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2.5 font-mono-tabular text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="company-new-total-tickets"
                    className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5"
                  >
                    {t.totalTicketsLabel}
                  </label>
                  <input
                    id="company-new-total-tickets"
                    type="number"
                    required
                    min={1}
                    max={MAX_PARTICIPANTS_PER_LOTTERY}
                    value={newTotalTickets}
                    onChange={(e) => setNewTotalTickets(e.target.value)}
                    placeholder={t.totalTicketsPlaceholder}
                    className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2.5 font-mono-tabular text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label
                    htmlFor="company-new-draw-date"
                    className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5"
                  >
                    {t.scheduledDrawLabel}
                  </label>
                  <input
                    id="company-new-draw-date"
                    type="datetime-local"
                    required
                    value={newDrawDate}
                    onChange={(e) => setNewDrawDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2.5 text-sm text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="company-new-market-value"
                    className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5"
                  >
                    {t.marketValuePlateLabel}
                  </label>
                  <input
                    id="company-new-market-value"
                    type="text"
                    required
                    value={newMarketValue}
                    onChange={(e) => setNewMarketValue(e.target.value)}
                    placeholder={t.marketValuePlatePlaceholder}
                    className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2.5 font-mono-tabular text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newRequireFullSold}
                  onChange={(e) => setNewRequireFullSold(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span>{t.requireFullSoldLabel}</span>
              </label>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowCreateModal(false);
                    resetCreateModalFields();
                  }}
                  className="rounded-lg border border-slate-200 dark:border-zinc-700 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  disabled={actionBusy}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 px-5 py-2.5 text-sm font-semibold text-white cursor-pointer"
                >
                  {actionBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{t.newLottery}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editingLottery && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="company-edit-lottery-modal-title"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] p-6 space-y-4 my-auto shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-zinc-800 pb-3">
              <div>
                <h3
                  id="company-edit-lottery-modal-title"
                  className="font-display text-lg font-bold text-slate-900 dark:text-white"
                >
                  {t.editModalTitle}
                </h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400 font-mono-tabular mt-0.5">
                  {editingLottery.id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingLottery(null)}
                aria-label={t.cancel}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {editError && (
              <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-600 dark:text-red-300">
                {editError}
              </div>
            )}

            <form onSubmit={handleSaveEditLottery} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-zinc-300 mb-1">
                  {t.vehicleNameLabel}
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-300 mb-1">
                    {t.drawDateTimeLabel}
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={editDrawDate}
                    onChange={(e) => setEditDrawDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-300 mb-1">
                    {t.statusLabel}
                  </label>
                  <select
                    value={editStatus}
                    onChange={(e) =>
                      setEditStatus(e.target.value as 'active' | 'paused' | 'drawn')
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                  >
                    <option value="active">{t.statusActive}</option>
                    <option value="paused">{t.statusPaused}</option>
                    <option value="drawn">{t.statusDrawn}</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-zinc-300 mb-1">
                  {t.operatorEmailLabel}
                </label>
                <input
                  type="email"
                  required
                  readOnly={!isAdminPreview}
                  value={editOperatorEmail}
                  onChange={(e) => setEditOperatorEmail(e.target.value)}
                  className={`w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none ${
                    !isAdminPreview ? 'opacity-70 cursor-not-allowed' : ''
                  }`}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-300 mb-1">
                    {t.ticketPriceLabel}
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={editTicketPrice}
                    onChange={(e) => setEditTicketPrice(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2 font-mono-tabular text-sm text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-300 mb-1">
                    {t.totalTicketLimitLabel}
                  </label>
                  <input
                    type="number"
                    required
                    min={Math.min(Math.max(1, editingLottery.ticketsSold), MAX_PARTICIPANTS_PER_LOTTERY)}
                    max={MAX_PARTICIPANTS_PER_LOTTERY}
                    value={editTotalTickets}
                    onChange={(e) => setEditTotalTickets(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2 font-mono-tabular text-sm text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                  />
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-zinc-400 font-mono-tabular">
                    {t.soldTicketsHint}: {editingLottery.ticketsSold.toLocaleString('en-US')}
                  </p>
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editRequireFullSold}
                  onChange={(e) => setEditRequireFullSold(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span>{t.requireFullSoldLabel}</span>
              </label>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => setEditingLottery(null)}
                  className="rounded-lg border border-slate-200 dark:border-zinc-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  disabled={actionBusy}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 px-5 py-2 text-sm font-semibold text-white cursor-pointer"
                >
                  {actionBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{actionBusy ? t.saving : t.saveChanges}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {previewReceiptOrder && previewReceiptOrder.receiptUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-zinc-800 px-5 py-4">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  {t.receiptCol} · {previewReceiptOrder.id}
                </h2>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                  {previewReceiptOrder.participantName || previewReceiptOrder.phoneNumber} ·{' '}
                  {formatCurrency(previewReceiptOrder.totalPaidEtb, lang)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewReceiptOrder(null)}
                aria-label="Close receipt preview"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-[#090B0E] p-2 flex items-center justify-center max-h-[60vh] overflow-auto">
                <img
                  src={previewReceiptOrder.receiptUrl}
                  alt={previewReceiptOrder.receiptFilename || 'Payment receipt'}
                  className="max-h-[55vh] w-auto rounded-lg object-contain"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-zinc-400">
                <span className="font-mono-tabular truncate">
                  {previewReceiptOrder.receiptFilename || previewReceiptOrder.receiptUrl}
                </span>
                {previewReceiptOrder.senderAccountNumber && (
                  <span className="font-mono-tabular">
                    {t.senderCol}: <strong className="text-slate-900 dark:text-white">{previewReceiptOrder.senderAccountNumber}</strong>
                  </span>
                )}
              </div>
              {previewReceiptOrder.duplicateReceiptImage && (
                <div className="rounded-lg border border-amber-500/50 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-200">
                  {t.duplicateReceiptBadge} · {t.duplicateReceiptHint}{' '}
                  {(previewReceiptOrder.duplicateReceiptOrderIds || []).join(', ')}
                </div>
              )}
              <VerifyRefLinks
                lang={lang}
                txRef={previewReceiptOrder.transactionRef || previewReceiptOrder.telebirrRef}
              />
              {previewReceiptOrder.status === 'PENDING' && (
                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-zinc-800">
                  <button
                    type="button"
                    disabled={orderActionId === previewReceiptOrder.id}
                    onClick={() => setRejectingOrder(previewReceiptOrder)}
                    className="rounded-lg border border-red-300 dark:border-red-900/60 px-4 py-2 text-xs font-semibold text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                  >
                    {t.declineOrder}
                  </button>
                  <button
                    type="button"
                    disabled={orderActionId === previewReceiptOrder.id}
                    onClick={() => handleOrderVerification(previewReceiptOrder, 'approve')}
                    className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                  >
                    {t.approveOrder}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {rejectingOrder && (
        <RejectOrderModal
          lang={lang}
          orderId={rejectingOrder.id}
          buyerLabel={rejectingOrder.participantName || rejectingOrder.phoneNumber}
          busy={orderActionId === rejectingOrder.id}
          onCancel={() => setRejectingOrder(null)}
          onConfirm={(reason) => handleOrderVerification(rejectingOrder, 'reject', reason)}
        />
      )}

      {showOfflineModal && (
        <OfflineCashBookingModal
          lang={lang}
          user={user}
          lotteries={assignedLotteries}
          onClose={() => setShowOfflineModal(false)}
          onSuccess={async (msg) => {
            await onRefreshBackendState?.();
            await loadOperatorAuditLogs();
            setStatusBanner(msg);
          }}
        />
      )}
    </div>
  );
};
