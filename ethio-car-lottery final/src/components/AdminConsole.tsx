import React, { useEffect, useMemo, useState } from 'react';
import { User, signOut } from 'firebase/auth';
import {
  deleteDoc,
  doc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertTriangle,
  Award,
  Ban,
  Banknote,
  Building2,
  Car,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CopyPlus,
  Database,
  Dices,
  Eye,
  Globe,
  Inbox,
  KeyRound,
  LayoutDashboard,
  Loader2,
  LogOut,
  Mail,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Ticket,
  Trash2,
  Trophy,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  ACTIVE_LOTTERIES,
  AdminUserRecord,
  AuditRecord,
  CarLottery,
  CompanyOperatorRecord,
  ContactMessageRecord,
  DrawRoundResultRecord,
  MAX_PARTICIPANTS_PER_LOTTERY,
  OperatorApplicationRecord,
  OperatorApplicationStatus,
  OperatorAuditLogEntry,
  DEFAULT_LOTTERY_TERMS,
  PUBLIC_AUDIT_LOG,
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
  getLotteryServiceFee,
  isPaidOrder,
  parseMarketValueInput,
  parseTicketNumber001To2000,
} from '../data/lotteries';
import {
  DigitalDrawMachine,
  LiveDrawResult,
  LockedDrawPool,
} from './DigitalDrawMachine';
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
import {
  OperationType,
  PRIMARY_ADMIN_EMAIL,
  auth,
  db,
  handleFirestoreError,
} from '../lib/firebase';

interface AdminConsoleProps {
  lang: Language;
  onSelectLang: (next: Language) => void;
  user: User;
  lotteries: CarLottery[];
  hasRemoteLotteries: boolean;
  orders: PurchasedTicketRecord[];
  winners: RecentWinner[];
  auditLogs: AuditRecord[];
  prizes?: PrizeRecord[];
  drawResults?: DrawRoundResultRecord[];
  inquiries: ContactMessageRecord[];
  admins: AdminUserRecord[];
  companies: CompanyOperatorRecord[];
  onSwitchRoleView: (target: 'admin' | 'company' | 'customer') => void;
  onUpdatePrizeStatus?: (prizeId: string, nextStatus: PrizeClaimStatus) => Promise<void>;
  onRefreshBackendState?: () => Promise<void>;
}

type AdminSection =
  | 'overview'
  | 'lotteries'
  | 'draw'
  | 'orders'
  | 'winners'
  | 'prizes'
  | 'results'
  | 'inquiries'
  | 'operators'
  | 'access';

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
  if (!match) return 'Jan 15, 2027 · 6:00 PM EAT';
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

export const AdminConsole: React.FC<AdminConsoleProps> = ({
  lang,
  onSelectLang,
  user,
  lotteries,
  hasRemoteLotteries,
  orders,
  winners,
  auditLogs,
  prizes = SEEDED_PRIZES,
  drawResults = SEEDED_DRAW_RESULTS,
  inquiries,
  admins,
  companies,
  onSwitchRoleView,
  onUpdatePrizeStatus,
  onRefreshBackendState,
}) => {
  const t = TRANSLATIONS[lang].portal;
  const tl = TRANSLATIONS[lang];

  const [section, setSection] = useState<AdminSection>('overview');
  const [actionBusy, setActionBusy] = useState(false);
  const [statusBanner, setStatusBanner] = useState('');
  const [resultsFilter, setResultsFilter] = useState<
    'all' | 'REGISTERED_MATCH' | 'UNREGISTERED_REDRAW'
  >('all');

  const [lotterySearch, setLotterySearch] = useState('');
  const [lotteryFilter, setLotteryFilter] = useState<'all' | 'active' | 'paused' | 'drawn'>('all');

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newTrim, setNewTrim] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [newCarModelYear, setNewCarModelYear] = useState('');
  const [newStartingTicket, setNewStartingTicket] = useState('');
  const [newMarketValue, setNewMarketValue] = useState('');
  const [newTicketPrice, setNewTicketPrice] = useState('');
  const [newTotalTickets, setNewTotalTickets] = useState('');
  const [newServiceFee, setNewServiceFee] = useState('50');
  const [newPermitNumber, setNewPermitNumber] = useState('');
  const [newInspectionLocation, setNewInspectionLocation] = useState('');
  const [newRequireFullSold, setNewRequireFullSold] = useState(false);
  const [newDrawDate, setNewDrawDate] = useState('');
  const [newSpecs, setNewSpecs] = useState('');
  const [newLocation, setNewLocation] = useState('');
  const [newOperatorEmail, setNewOperatorEmail] = useState('');
  const [createError, setCreateError] = useState('');

  const [editingLottery, setEditingLottery] = useState<CarLottery | null>(null);
  const [editName, setEditName] = useState('');
  const [editDrawDate, setEditDrawDate] = useState('');
  const [editOperatorEmail, setEditOperatorEmail] = useState('');
  const [editTicketPrice, setEditTicketPrice] = useState('');
  const [editTotalTickets, setEditTotalTickets] = useState('');
  const [editServiceFee, setEditServiceFee] = useState('50');
  const [editPermitNumber, setEditPermitNumber] = useState('');
  const [editInspectionLocation, setEditInspectionLocation] = useState('');
  const [editRequireFullSold, setEditRequireFullSold] = useState(false);
  const [editStatus, setEditStatus] = useState<'active' | 'paused' | 'drawn'>('active');
  const [editError, setEditError] = useState('');

  const [drawLotteryId, setDrawLotteryId] = useState('');
  const [winnerCity, setWinnerCity] = useState('Addis Ababa');
  const [observerName, setObserverName] = useState('Addis Notary & Audit LLP');

  const [orderSearch, setOrderSearch] = useState('');
  const [orderTab, setOrderTab] = useState<'all' | 'pending' | 'confirmed' | 'declined' | 'cancelled'>('all');
  const [orderActionId, setOrderActionId] = useState<string | null>(null);
  const [customerActionPhone, setCustomerActionPhone] = useState<string | null>(null);
  const [disabledCustomerPhones, setDisabledCustomerPhones] = useState<Set<string>>(new Set());
  const [previewReceiptOrder, setPreviewReceiptOrder] =
    useState<PurchasedTicketRecord | null>(null);
  const [rejectingOrder, setRejectingOrder] = useState<PurchasedTicketRecord | null>(null);
  const [showOfflineModal, setShowOfflineModal] = useState(false);
  const [operatorAuditLogs, setOperatorAuditLogs] = useState<OperatorAuditLogEntry[]>([]);

  const [operatorApplications, setOperatorApplications] = useState<OperatorApplicationRecord[]>([]);
  const [appsLoading, setAppsLoading] = useState(false);
  const [appStatusFilter, setAppStatusFilter] = useState<'all' | OperatorApplicationStatus>('all');
  const [appActionId, setAppActionId] = useState<string | null>(null);
  const [latestCredentials, setLatestCredentials] = useState<{
    companyName: string;
    fullName: string;
    email: string;
    phoneNumber: string;
    temporaryPassword: string;
    smtpSent: boolean;
    smtpConfigured: boolean;
    smtpError: string | null;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  const loadOperatorAuditLogs = async () => {
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/operator/audit-logs', {
        credentials: 'same-origin',
        headers: { Authorization: `Bearer ${idToken}` },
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

  const loadOperatorApplications = async () => {
    setAppsLoading(true);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/admin/operators', {
        credentials: 'same-origin',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.applications)) {
        setOperatorApplications(data.applications);
      }
    } catch {
      // ignore offline
    } finally {
      setAppsLoading(false);
    }
  };

  React.useEffect(() => {
    loadOperatorAuditLogs();
  }, [orders.length, lotteries.length, prizes.length]);

  React.useEffect(() => {
    loadOperatorApplications();
  }, [user.uid, section]);

  const [companyUidInput, setCompanyUidInput] = useState('');
  const [companyEmailInput, setCompanyEmailInput] = useState('');
  const [companyNameInput, setCompanyNameInput] = useState('');

  const [adminUidInput, setAdminUidInput] = useState('');
  const [adminEmailInput, setAdminEmailInput] = useState('');
  const [adminLabelInput, setAdminLabelInput] = useState('Operations Officer');

  const handleSeedDatabase = async () => {
    setActionBusy(true);
    setStatusBanner('');
    try {
      const batch = writeBatch(db);
      for (const car of ACTIVE_LOTTERIES) {
        batch.set(doc(db, 'lotteries', car.id), {
          ...car,
          status: car.status ?? 'active',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      for (const win of RECENT_WINNERS) {
        batch.set(doc(db, 'winners', win.id), {
          ...win,
          createdAt: serverTimestamp(),
        });
      }
      for (const log of PUBLIC_AUDIT_LOG) {
        batch.set(doc(db, 'auditLogs', log.drawId), {
          ...log,
          createdAt: serverTimestamp(),
        });
      }
      await batch.commit();
      setStatusBanner('Firestore database synced with initial vehicles, winners, and audit records.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'lotteries');
    } finally {
      setActionBusy(false);
    }
  };

  const resetCreateModalFields = () => {
    setNewName('');
    setNewTrim('');
    setNewCategory('');
    setNewCarModelYear('');
    setNewStartingTicket('0001');
    setNewMarketValue('');
    setNewTicketPrice('');
    setNewTotalTickets(String(MAX_PARTICIPANTS_PER_LOTTERY));
    setNewServiceFee('50');
    setNewPermitNumber('');
    setNewInspectionLocation('');
    setNewRequireFullSold(false);
    setNewDrawDate('');
    setNewSpecs('');
    setNewLocation('');
    setNewOperatorEmail('');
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
    setNewServiceFee(String(getLotteryServiceFee(car)));
    setNewPermitNumber(car.permitNumber || '');
    setNewInspectionLocation(car.inspectionLocation || car.location || '');
    setNewRequireFullSold(Boolean(car.requireFullSoldBeforeDraw));
    setNewDrawDate('');
    setNewSpecs(car.specs);
    setNewLocation(car.location);
    setNewOperatorEmail(car.operatorEmail || PRIMARY_ADMIN_EMAIL);
    setCreateError('');
    setShowCreateModal(true);
  };

  const handleCreateLottery = async (e: React.FormEvent) => {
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
    const serviceFeeEtb = Math.max(0, Math.round(Number(newServiceFee || 50)));
    const permitNumber = newPermitNumber.trim();
    const inspectionLocation = newInspectionLocation.trim();
    const requireFullSoldBeforeDraw = Boolean(newRequireFullSold);
    const location = newLocation.trim();
    const operatorEmail = newOperatorEmail.trim() || PRIMARY_ADMIN_EMAIL;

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
        serviceFeeEtb,
        permitNumber,
        inspectionLocation,
        requireFullSoldBeforeDraw,
        totalTickets,
        ticketsSold: 0,
        drawDateIso,
        drawDateDisplay: displayDate,
        specs,
        terms: DEFAULT_LOTTERY_TERMS,
        location,
        operatorEmail,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      try {
        const idToken = await user.getIdToken();
        await fetch('/api/lotteries', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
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
            serviceFeeEtb,
            permitNumber,
            inspectionLocation,
            requireFullSoldBeforeDraw,
            totalTickets,
            drawDateLocal: newDrawDate,
            drawDateIso,
            drawDateDisplay: displayDate,
            specs,
            location,
            operatorEmail,
            image: DEFAULT_SHOWROOM_IMAGE,
          }),
        });
        await onRefreshBackendState?.();
        await loadOperatorAuditLogs();
      } catch {
        // Firestore record is saved; backend sync failure is non-blocking here
      }

      setShowCreateModal(false);
      resetCreateModalFields();
      setStatusBanner(`Created new vehicle lottery "${name}".`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `lotteries/${slug}`);
    } finally {
      setActionBusy(false);
    }
  };

  const openEditModal = (lottery: CarLottery) => {
    setEditingLottery(lottery);
    setEditName(lottery.name);
    setEditDrawDate(toLocalDateTimeInput(lottery.drawDateIso));
    setEditOperatorEmail(lottery.operatorEmail || PRIMARY_ADMIN_EMAIL);
    setEditTicketPrice(String(lottery.ticketPriceEtb));
    setEditTotalTickets(String(Math.min(lottery.totalTickets, MAX_PARTICIPANTS_PER_LOTTERY)));
    setEditServiceFee(String(getLotteryServiceFee(lottery)));
    setEditPermitNumber(lottery.permitNumber || '');
    setEditInspectionLocation(lottery.inspectionLocation || '');
    setEditRequireFullSold(Boolean(lottery.requireFullSoldBeforeDraw));
    setEditStatus(lottery.status ?? 'active');
    setEditError('');
  };

  const handleSaveEditLottery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLottery) return;

    const cleanName = editName.trim();
    const cleanEmail = editOperatorEmail.trim();
    const parsedPrice = Number(editTicketPrice);
    const parsedTotal = Number(editTotalTickets);
    const parsedFee = Math.max(0, Math.round(Number(editServiceFee || 50)));
    const cleanPermit = editPermitNumber.trim();
    const cleanInspection = editInspectionLocation.trim();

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
      parsedTotal <
        Math.min(Math.max(1, editingLottery.ticketsSold), MAX_PARTICIPANTS_PER_LOTTERY)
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
      try {
        const idToken = await user.getIdToken();
        await fetch(`/api/lotteries/${encodeURIComponent(editingLottery.id)}`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            name: cleanName,
            drawDateIso,
            drawDateDisplay,
            operatorEmail: cleanEmail,
            ticketPriceEtb: Math.round(parsedPrice),
            serviceFeeEtb: parsedFee,
            permitNumber: cleanPermit,
            inspectionLocation: cleanInspection,
            requireFullSoldBeforeDraw: editRequireFullSold,
            totalTickets: Math.round(parsedTotal),
            status: editStatus,
          }),
        });
        await onRefreshBackendState?.();
        await loadOperatorAuditLogs();
      } catch {
        // non-blocking
      }

      if (hasRemoteLotteries) {
        await updateDoc(doc(db, 'lotteries', editingLottery.id), {
          name: cleanName,
          drawDateIso,
          drawDateDisplay,
          operatorEmail: cleanEmail,
          ticketPriceEtb: Math.round(parsedPrice),
          serviceFeeEtb: parsedFee,
          permitNumber: cleanPermit,
          inspectionLocation: cleanInspection,
          requireFullSoldBeforeDraw: editRequireFullSold,
          totalTickets: Math.round(parsedTotal),
          status: editStatus,
          updatedAt: serverTimestamp(),
        });
      }
      setStatusBanner(`Updated "${cleanName}".`);
      setEditingLottery(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `lotteries/${editingLottery.id}`);
    } finally {
      setActionBusy(false);
    }
  };

  const handleToggleRequireFullSold = async (lottery: CarLottery) => {
    const nextVal = !Boolean(lottery.requireFullSoldBeforeDraw);
    setActionBusy(true);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(
        `/api/lotteries/${encodeURIComponent(lottery.id)}/rules`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ requireFullSoldBeforeDraw: nextVal }),
        }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || `HTTP ${res.status}`);
      }
      if (hasRemoteLotteries) {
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

  const handleToggleLotteryStatus = async (lottery: CarLottery) => {
    const nextStatus = lottery.status === 'paused' ? 'active' : 'paused';
    setActionBusy(true);
    try {
      await updateDoc(doc(db, 'lotteries', lottery.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      setStatusBanner(`${lottery.name} status updated to ${nextStatus}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `lotteries/${lottery.id}`);
    } finally {
      setActionBusy(false);
    }
  };

  const handleDeleteLottery = async (lottery: CarLottery) => {
    setActionBusy(true);
    try {
      await deleteDoc(doc(db, 'lotteries', lottery.id));
      setStatusBanner(`Removed ${lottery.name} from active catalog.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `lotteries/${lottery.id}`);
    } finally {
      setActionBusy(false);
    }
  };

  const lockOfficialDrawPool = async (targetLotteryId: string): Promise<LockedDrawPool> => {
    const target = lotteries.find((l) => l.id === targetLotteryId);
    if (!target) throw new Error('No active lottery selected.');
    const idToken = await user.getIdToken();
    const response = await fetch('/api/draws/lock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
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
      lotteries.find((l) => l.id === targetLotteryId) ??
      activeLotteriesList[0];
    if (!target) {
      throw new Error('No active lottery selected.');
    }

    setActionBusy(true);
    try {
      const idToken = await user.getIdToken();
      const apiRes = await fetch('/api/draws', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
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

      if (winnerRecords.length && auditRecords.length) {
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
        `Public draw ${drawId} completed for ${target.name}. ${apiData.lockedParticipantCount} tickets locked; ${apiData.prizeWinners?.length || 0} prize winners; ${(apiData.drawAttempts?.length || 0).toLocaleString()} rolls logged.`
      );

      return apiData as LiveDrawResult;
    } finally {
      setActionBusy(false);
    }
  };

  const drawBackupWinner = async (lockId: string): Promise<LiveDrawResult> => {
    const target = lotteries.find((l) => l.id === drawLotteryId) ?? activeLotteriesList[0];
    if (!target) throw new Error('No active lottery selected.');
    const idToken = await user.getIdToken();
    const response = await fetch('/api/draws/backup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify({ lotteryId: target.id, lockId, winnerCity }),
    });
    const data = (await response.json().catch(() => ({}))) as LiveDrawResult & {
      detail?: string;
      winnerRecord?: RecentWinner;
      auditRecord?: AuditRecord;
    };
    if (!response.ok) throw new Error(data.detail || `Unable to select backup winner (HTTP ${response.status}).`);
    if (data.winnerRecord && data.auditRecord && user.emailVerified) {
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
    const target = lotteries.find((l) => l.id === drawLotteryId) ?? activeLotteriesList[0];
    if (!target) throw new Error('No active lottery selected.');
    const idToken = await user.getIdToken();
    const response = await fetch('/api/draws/winner-sms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify({ lotteryId: target.id, lockId, ticketId }),
    });
    const data = (await response.json().catch(() => ({}))) as { detail?: string };
    if (!response.ok) throw new Error(data.detail || `Unable to send winner SMS (HTTP ${response.status}).`);
    setStatusBanner(`Winner SMS sent for ticket ${ticketId}.`);
  };

  const handleUpdateOrderStatus = async (
    order: PurchasedTicketRecord,
    nextStatus: PurchasedTicketRecord['status']
  ) => {
    setActionBusy(true);
    try {
      await updateDoc(doc(db, 'ticketOrders', order.id), {
        status: nextStatus,
      });
      setStatusBanner(`Order ${order.id} updated to ${nextStatus}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `ticketOrders/${order.id}`);
    } finally {
      setActionBusy(false);
    }
  };

  const syncCancelledOrderBackend = async (orderId: string) => {
    const idToken = await user.getIdToken();
    const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${idToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.detail || 'Unable to release tickets in the backend.');
    }
    await updateDoc(doc(db, 'ticketOrders', orderId), {
      backendCancellationSynced: true,
    });
  };

  const handleCancelOrder = async (order: PurchasedTicketRecord) => {
    if (!window.confirm(t.cancelOrderConfirm.replace('{id}', order.id))) return;
    setOrderActionId(order.id);
    let orderCancelledInFirestore = false;
    try {
      const result = await runTransaction(db, async (transaction) => {
        const orderRef = doc(db, 'ticketOrders', order.id);
        const orderSnapshot = await transaction.get(orderRef);
        if (!orderSnapshot.exists()) {
          throw new Error('Order no longer exists.');
        }

        const current = orderSnapshot.data();
        const currentStatus = String(current.status || '');
        if (currentStatus.toUpperCase() === 'CANCELLED') {
          return {
            needsSync: current.backendCancellationSynced !== true,
          };
        }

        const wasPaid =
          ['PAID', 'CONFIRMED', 'DRAW SCHEDULED', 'WINNER'].includes(
            currentStatus.toUpperCase()
          ) || String(current.paymentStatus || '').toUpperCase() === 'PAID';
        if (!wasPaid && currentStatus.toUpperCase() !== 'PENDING') {
          throw new Error('Only pending or paid orders can be cancelled.');
        }
        if (currentStatus.toUpperCase() === 'WINNER') {
          throw new Error('A winning order cannot be cancelled.');
        }

        const lotteryId = String(current.lotteryId || '');
        const lotteryRef = doc(db, 'lotteries', lotteryId);
        const lotterySnapshot = await transaction.get(lotteryRef);
        if (!lotterySnapshot.exists()) {
          throw new Error('Lottery no longer exists for this order.');
        }
        const lottery = lotterySnapshot.data();
        if (lottery.status === 'drawn') {
          throw new Error('Orders from a completed draw cannot be cancelled.');
        }

        const ticketCount = Array.isArray(current.ticketNumbers)
          ? current.ticketNumbers.length
          : 0;
        if (wasPaid && ticketCount > 0) {
          transaction.update(lotteryRef, {
            ticketsSold: Math.max(0, Number(lottery.ticketsSold || 0) - ticketCount),
            updatedAt: serverTimestamp(),
          });
        }
        transaction.update(orderRef, {
          status: 'CANCELLED',
          paymentStatus: wasPaid ? 'PAID' : 'CANCELLED',
          cancelledFromStatus: currentStatus,
          cancellationReason: 'Cancelled by administrator; no refund was initiated.',
          cancelledAt: serverTimestamp(),
          backendCancellationSynced: false,
        });
        return { needsSync: true };
      });
      orderCancelledInFirestore = true;
      if (result.needsSync) {
        try {
          await syncCancelledOrderBackend(order.id);
          setStatusBanner(t.cancelOrderNotice);
        } catch (err) {
          const detail = err instanceof Error ? ` ${err.message}` : '';
          setStatusBanner(`${t.cancelOrderSyncWarning} (${order.id})${detail}`);
        }
      } else {
        setStatusBanner(t.cancelOrderNotice);
      }
    } catch (err) {
      setStatusBanner(
        orderCancelledInFirestore
          ? `${t.cancelOrderSyncWarning} (${order.id})`
          : err instanceof Error
            ? err.message
            : 'Unable to cancel order.'
      );
    } finally {
      setOrderActionId(null);
    }
  };

  const handleRetryCancellationSync = async (orderId: string) => {
    setOrderActionId(orderId);
    try {
      await syncCancelledOrderBackend(orderId);
      setStatusBanner(t.cancelOrderNotice);
    } catch (err) {
      setStatusBanner(
        err instanceof Error ? err.message : t.cancelOrderSyncWarning
      );
    } finally {
      setOrderActionId(null);
    }
  };

  const handleDeactivateCustomer = async (phoneNumber: string) => {
    const phone = phoneNumber.trim();
    if (!phone || !window.confirm(t.deactivateCustomerConfirm.replace('{phone}', phone))) return;
    setCustomerActionPhone(phone);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch('/api/admin/customer/deactivate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ phoneNumber: phone }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Unable to disable customer account.');
      }
      setDisabledCustomerPhones((current) => new Set(current).add(phone));
      await Promise.all(
        orders
          .filter((order) => order.phoneNumber === phone)
          .map((order) =>
            updateDoc(doc(db, 'ticketOrders', order.id), {
              customerAccountDisabled: true,
            })
          )
      );
      await onRefreshBackendState?.();
      setStatusBanner(`${t.accountDisabled}: ${data.maskedPhone || phone}`);
    } catch (err) {
      setStatusBanner(
        err instanceof Error ? err.message : 'Unable to disable customer account.'
      );
    } finally {
      setCustomerActionPhone(null);
    }
  };

  const handleOrderVerification = async (
    order: PurchasedTicketRecord,
    action: 'approve' | 'reject',
    rejectionReason?: string
  ) => {
    setOrderActionId(order.id);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(`/api/orders/${encodeURIComponent(order.id)}/${action}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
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

  const handleUpdateInquiryStatus = async (
    inquiry: ContactMessageRecord,
    nextStatus: ContactMessageRecord['status']
  ) => {
    setActionBusy(true);
    try {
      await updateDoc(doc(db, 'contactMessages', inquiry.id), {
        status: nextStatus,
      });
      setStatusBanner(`Inquiry from ${inquiry.fullName} marked as ${nextStatus}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `contactMessages/${inquiry.id}`);
    } finally {
      setActionBusy(false);
    }
  };

  const handleAddCompanyOperator = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUid = companyUidInput.trim();
    const cleanEmail = companyEmailInput.trim();
    if (!/^[a-zA-Z0-9_-]{2,128}$/.test(cleanUid) || !cleanEmail.includes('@')) {
      setStatusBanner('Provide a valid Firebase User UID and email address for the operator.');
      return;
    }
    setActionBusy(true);
    try {
      await setDoc(doc(db, 'companies', cleanUid), {
        uid: cleanUid,
        email: cleanEmail,
        name: companyNameInput.trim() || 'Lottery Operator',
        grantedBy: user.email || PRIMARY_ADMIN_EMAIL,
        createdAt: serverTimestamp(),
      });
      setCompanyUidInput('');
      setCompanyEmailInput('');
      setCompanyNameInput('');
      setStatusBanner(`Authorized Company Operator ${cleanEmail}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `companies/${cleanUid}`);
    } finally {
      setActionBusy(false);
    }
  };

  const handleRevokeCompanyOperator = async (uid: string) => {
    setActionBusy(true);
    try {
      await deleteDoc(doc(db, 'companies', uid));
      setStatusBanner(`Revoked Company Operator access for UID ${uid}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `companies/${uid}`);
    } finally {
      setActionBusy(false);
    }
  };

  const handleAddAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUid = adminUidInput.trim();
    const cleanEmail = adminEmailInput.trim();
    if (!/^[a-zA-Z0-9_-]{2,128}$/.test(cleanUid) || !cleanEmail.includes('@')) {
      setStatusBanner('Provide a valid Firebase User UID and email address.');
      return;
    }
    setActionBusy(true);
    try {
      await setDoc(doc(db, 'admins', cleanUid), {
        uid: cleanUid,
        email: cleanEmail,
        label: adminLabelInput.trim() || 'Operations Officer',
        grantedBy: user.email || PRIMARY_ADMIN_EMAIL,
        createdAt: serverTimestamp(),
      });
      setAdminUidInput('');
      setAdminEmailInput('');
      setStatusBanner(`Granted Admin access to ${cleanEmail}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `admins/${cleanUid}`);
    } finally {
      setActionBusy(false);
    }
  };

  const handleRevokeAdmin = async (uid: string) => {
    setActionBusy(true);
    try {
      await deleteDoc(doc(db, 'admins', uid));
      setStatusBanner(`Revoked delegated admin access for UID ${uid}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `admins/${uid}`);
    } finally {
      setActionBusy(false);
    }
  };

  const handleApproveOperator = async (app: OperatorApplicationRecord) => {
    setAppActionId(app.id);
    setCopiedCreds(false);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(`/api/admin/operators/${encodeURIComponent(app.id)}/approve`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ portalBaseUrl: window.location.origin }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || `Failed to approve operator (HTTP ${res.status})`);
      }
      if (data.application) {
        setOperatorApplications((prev) =>
          prev.map((item) => (item.id === app.id ? (data.application as OperatorApplicationRecord) : item))
        );
      } else {
        await loadOperatorApplications();
      }
      if (data.credentials) {
        setLatestCredentials(data.credentials);
      }
      await loadOperatorAuditLogs();
      setStatusBanner(
        data.credentials?.smtpSent
          ? `Approved ${app.companyName} and emailed credentials to ${app.email}.`
          : `Approved ${app.companyName}. Temporary credentials generated below.`
      );
    } catch (err) {
      setStatusBanner(err instanceof Error ? err.message : 'Unable to approve operator.');
    } finally {
      setAppActionId(null);
    }
  };

  const handleRejectOperator = async (app: OperatorApplicationRecord) => {
    setAppActionId(app.id);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(`/api/admin/operators/${encodeURIComponent(app.id)}/reject`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || `Failed to reject application (HTTP ${res.status})`);
      }
      if (data.application) {
        setOperatorApplications((prev) =>
          prev.map((item) => (item.id === app.id ? (data.application as OperatorApplicationRecord) : item))
        );
      } else {
        await loadOperatorApplications();
      }
      await loadOperatorAuditLogs();
      setStatusBanner(`Rejected operator application for ${app.companyName}.`);
    } catch (err) {
      setStatusBanner(err instanceof Error ? err.message : 'Unable to reject application.');
    } finally {
      setAppActionId(null);
    }
  };

  const handleSuspendToggleOperator = async (app: OperatorApplicationRecord) => {
    const nextSuspend = app.status !== 'suspended';
    setAppActionId(app.id);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(`/api/admin/operators/${encodeURIComponent(app.id)}/suspend`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ suspend: nextSuspend }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || `Failed to update status (HTTP ${res.status})`);
      }
      if (data.application) {
        setOperatorApplications((prev) =>
          prev.map((item) => (item.id === app.id ? (data.application as OperatorApplicationRecord) : item))
        );
      } else {
        await loadOperatorApplications();
      }
      await loadOperatorAuditLogs();
      setStatusBanner(
        nextSuspend
          ? `Suspended operator access for ${app.companyName}.`
          : `Reactivated operator access for ${app.companyName}.`
      );
    } catch (err) {
      setStatusBanner(err instanceof Error ? err.message : 'Unable to update operator status.');
    } finally {
      setAppActionId(null);
    }
  };

  const handleResetOperatorPassword = async (app: OperatorApplicationRecord) => {
    setAppActionId(app.id);
    setCopiedCreds(false);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(
        `/api/admin/operators/${encodeURIComponent(app.id)}/reset-password`,
        {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ portalBaseUrl: window.location.origin }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || `Failed to reset password (HTTP ${res.status})`);
      }
      if (data.application) {
        setOperatorApplications((prev) =>
          prev.map((item) => (item.id === app.id ? (data.application as OperatorApplicationRecord) : item))
        );
      }
      if (data.credentials) {
        setLatestCredentials(data.credentials);
      }
      await loadOperatorAuditLogs();
      setStatusBanner(`Temporary password reset for ${app.companyName}.`);
    } catch (err) {
      setStatusBanner(err instanceof Error ? err.message : 'Unable to reset operator password.');
    } finally {
      setAppActionId(null);
    }
  };

  const handleCopyCredentials = async () => {
    if (!latestCredentials) return;
    const text = [
      `Tsegaye Car Lottery — Operator Portal Credentials`,
      `Portal URL: ${window.location.origin}/company?lang=en`,
      `Company: ${latestCredentials.companyName}`,
      `Email / Login ID: ${latestCredentials.email}`,
      `Phone / Login ID: ${latestCredentials.phoneNumber}`,
      `Temporary Password: ${latestCredentials.temporaryPassword}`,
      `(First login requires setting a new private password)`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCreds(true);
      window.setTimeout(() => setCopiedCreds(false), 3000);
    } catch {
      setStatusBanner(`Temp Password: ${latestCredentials.temporaryPassword}`);
    }
  };

  const copyPortalUrl = async (portal: 'company' | 'admin') => {
    const url = portal === 'company'
      ? `${window.location.origin}/company?lang=en`
      : `${window.location.origin}/admin?lang=en`;
    try {
      await navigator.clipboard.writeText(url);
      setStatusBanner(`Copied private ${portal} portal URL: ${url}`);
    } catch {
      setStatusBanner(`Private ${portal} portal URL: ${url}`);
    }
  };

  const operatorApplicationCounts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let suspended = 0;
    let rejected = 0;
    for (const app of operatorApplications) {
      if (app.status === 'pending') pending += 1;
      else if (app.status === 'approved') approved += 1;
      else if (app.status === 'suspended') suspended += 1;
      else if (app.status === 'rejected') rejected += 1;
    }
    return {
      all: operatorApplications.length,
      pending,
      approved,
      suspended,
      rejected,
    };
  }, [operatorApplications]);

  const filteredOperatorApplications = useMemo(() => {
    if (appStatusFilter === 'all') return operatorApplications;
    return operatorApplications.filter((a) => a.status === appStatusFilter);
  }, [operatorApplications, appStatusFilter]);

  const activeLotteriesList = useMemo(
    () => lotteries.filter((l) => (l.status ?? 'active') === 'active'),
    [lotteries]
  );

  const filteredLotteries = useMemo(() => {
    const q = lotterySearch.trim().toLowerCase();
    return lotteries.filter((item) => {
      const status = item.status ?? 'active';
      if (lotteryFilter !== 'all' && status !== lotteryFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.trim.toLowerCase().includes(q) ||
        item.location.toLowerCase().includes(q) ||
        (item.operatorEmail || '').toLowerCase().includes(q)
      );
    });
  }, [lotteries, lotterySearch, lotteryFilter]);

  const orderTabCounts = useMemo(() => {
    let pending = 0;
    let confirmed = 0;
    let declined = 0;
    let cancelled = 0;
    for (const o of orders) {
      if (String(o.status).toUpperCase() === 'CANCELLED') cancelled += 1;
      else if (o.status === 'PENDING') pending += 1;
      else if (o.status === 'FAILED') declined += 1;
      else if (isPaidOrder(o)) confirmed += 1;
    }
    return { all: orders.length, pending, confirmed, declined, cancelled };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return orders.filter((o) => {
      if (orderTab === 'pending' && o.status !== 'PENDING') return false;
      if (orderTab === 'confirmed' && !isPaidOrder(o)) return false;
      if (orderTab === 'declined' && o.status !== 'FAILED') return false;
      if (orderTab === 'cancelled' && String(o.status).toUpperCase() !== 'CANCELLED') return false;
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
  }, [orders, orderTab, orderSearch]);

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
    setOrderSearch(orderId);
    setPendingPreviewOrderId(orderId);
    await onRefreshBackendState?.();
  };

  const totalTicketsSold = useMemo(
    () => lotteries.reduce((sum, l) => sum + l.ticketsSold, 0),
    [lotteries]
  );
  const grossRevenue = useMemo(
    () => lotteries.reduce((sum, l) => sum + l.ticketsSold * l.ticketPriceEtb, 0),
    [lotteries]
  );
  const totalServiceFees = useMemo(
    () => orders.reduce((sum, o) => sum + o.serviceFeeEtb, 0),
    [orders]
  );
  const financialSummaries = useMemo(
    () => computeFinancialSummariesFromState(lotteries, orders),
    [lotteries, orders]
  );
  const selectedDrawLottery = useMemo(
    () =>
      lotteries.find((l) => l.id === (drawLotteryId || activeLotteriesList[0]?.id)) ??
      activeLotteriesList[0] ??
      null,
    [lotteries, drawLotteryId, activeLotteriesList]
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

  const filteredResults = useMemo(() => {
    if (resultsFilter === 'all') return drawResults;
    return drawResults.filter((r) => r.outcomeStatus === resultsFilter);
  }, [drawResults, resultsFilter]);

  const navItems: {
    id: AdminSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'overview', label: t.overview, icon: LayoutDashboard },
    { id: 'lotteries', label: t.lotteries, icon: Car },
    { id: 'draw', label: t.draw, icon: Dices },
    { id: 'orders', label: t.orders, icon: Ticket },
    { id: 'winners', label: t.winners, icon: Award },
    { id: 'prizes', label: t.prizes, icon: Trophy },
    { id: 'results', label: t.results, icon: Clock },
    { id: 'inquiries', label: t.inquiries, icon: Inbox },
    { id: 'operators', label: t.operators, icon: Building2 },
    { id: 'access', label: t.access, icon: Users },
  ];

  const activeLabel = navItems.find((n) => n.id === section)?.label ?? t.overview;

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
            <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
              {t.adminTitle}
            </span>
          </div>

          <nav className="p-3 flex lg:flex-col gap-1 overflow-x-auto">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              const badgeCount =
                item.id === 'operators' ? operatorApplicationCounts.pending : 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`flex items-center justify-between gap-2 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-900 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </span>
                  {badgeCount > 0 && (
                    <span
                      className={`inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-full px-1.5 font-mono-tabular text-[10px] font-bold ${
                        active ? 'bg-white text-emerald-700' : 'bg-amber-500 text-black'
                      }`}
                    >
                      {badgeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="hidden lg:block p-4 border-t border-slate-200 dark:border-zinc-800 space-y-2">
          <p className="text-xs text-slate-500 dark:text-zinc-400 truncate">{user.email}</p>
          <button
            type="button"
            onClick={() => signOut(auth)}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-zinc-700 px-3 py-2 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:text-red-500 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.signOut}</span>
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="min-h-16 border-b border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#0D1015] px-4 sm:px-8 py-2 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-zinc-400 truncate">
            <span>{t.adminTitle}</span>
            <span aria-hidden="true">/</span>
            <span className="font-semibold text-slate-900 dark:text-white">{activeLabel}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div
              className="flex items-center gap-1 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] p-1"
              aria-label={t.roleSwitcher}
            >
              <button
                type="button"
                onClick={() => onSwitchRoleView('admin')}
                className="rounded-md px-2.5 py-1 text-xs font-semibold bg-emerald-600 text-white cursor-pointer"
              >
                {t.roleAdmin}
              </button>
              <button
                type="button"
                onClick={() => onSwitchRoleView('company')}
                className="rounded-md px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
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
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/10 hover:bg-amber-500/20 px-3.5 py-2 text-xs sm:text-sm font-semibold text-amber-700 dark:text-amber-300 cursor-pointer whitespace-nowrap shrink-0"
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
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-xs sm:text-sm font-semibold text-white cursor-pointer whitespace-nowrap shrink-0"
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
                aria-label="Dismiss notification"
                className="cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {!hasRemoteLotteries && (
            <div className="rounded-xl border border-amber-300 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/25 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Initialize Live Firestore Catalog
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-zinc-300 mt-1">
                  Sync the 4 luxury car lotteries, past winners, and audit records into
                  Firestore with one click.
                </p>
              </div>
              <button
                type="button"
                onClick={handleSeedDatabase}
                disabled={actionBusy}
                className="inline-flex items-center gap-2 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-60 px-4 py-2.5 text-sm font-semibold text-white cursor-pointer whitespace-nowrap shrink-0"
              >
                {actionBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Database className="h-4 w-4" aria-hidden="true" />
                )}
                <span>Sync Catalog to Firestore</span>
              </button>
            </div>
          )}

          {section === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] p-5">
                  <p className="text-xs text-slate-500 dark:text-zinc-400">{t.lotteries}</p>
                  <p className="mt-2 font-mono-tabular text-2xl font-bold">
                    {activeLotteriesList.length} / {lotteries.length}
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
                  <p className="text-xs text-slate-500 dark:text-zinc-400">Gross Revenue</p>
                  <p className="mt-2 font-mono-tabular text-2xl font-bold">
                    {formatCurrency(grossRevenue, lang)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] p-5">
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    {tl.dashboard.colServiceFee} (50 / ticket)
                  </p>
                  <p className="mt-2 font-mono-tabular text-2xl font-bold text-amber-600 dark:text-amber-400">
                    {formatCurrency(totalServiceFees, lang)}
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] p-5">
                <div>
                  <h2 className="font-display text-base font-semibold">Top Referrers Leaderboard</h2>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
                    Members and agents ranked by referred ticket count
                  </p>
                </div>
                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  {(() => {
                    const totals = new Map<string, number>();
                    orders.forEach((order) => {
                      const code = String(order.agentCode || '').trim();
                      if (!code) return;
                      const count = Math.max(1, Number(order.ticketNumbers?.length || 1));
                      totals.set(code, (totals.get(code) || 0) + count);
                    });
                    return Array.from(totals.entries())
                      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
                      .slice(0, 10)
                      .map(([code, count], index) => (
                        <div
                          key={code}
                          className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-zinc-800 px-3 py-2.5"
                        >
                          <span className="flex items-center gap-2 text-sm font-semibold">
                            <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-emerald-500/15 text-xs text-emerald-700 dark:text-emerald-300">
                              {index + 1}
                            </span>
                            {code}
                          </span>
                          <span className="font-mono-tabular text-sm font-bold text-emerald-600 dark:text-emerald-400">
                            {count} tickets
                          </span>
                        </div>
                      ));
                  })()}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-base font-semibold">
                    Private Portal URLs (Staff Only)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                    Share these private links only with authorized Company Operators or
                    Administrators. They are hidden from the public Customer navigation bar.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => copyPortalUrl('company')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 px-3 py-2 text-xs font-medium cursor-pointer hover:border-amber-500"
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copy Company Login Link</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => copyPortalUrl('admin')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 px-3 py-2 text-xs font-medium cursor-pointer hover:border-emerald-500"
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copy Admin Link</span>
                  </button>
                </div>
              </div>

              <FinancialSummaryPanel
                lang={lang}
                user={user}
                summaries={financialSummaries}
                onError={(msg) => setStatusBanner(msg)}
              />

              <OperatorAuditLogPanel lang={lang} logs={operatorAuditLogs} />
            </div>
          )}

          {section === 'lotteries' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative flex-1 max-w-sm">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={lotterySearch}
                    onChange={(e) => setLotterySearch(e.target.value)}
                    placeholder="Filter vehicles or operator email..."
                    className="w-full rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] pl-9 pr-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div className="flex items-center gap-1 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] p-1">
                  {(['all', 'active', 'paused', 'drawn'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setLotteryFilter(tab)}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize cursor-pointer ${
                        lotteryFilter === tab
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-600 dark:text-zinc-400'
                      }`}
                    >
                      {tab}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 dark:border-zinc-800 text-xs text-slate-500 dark:text-zinc-400">
                    <tr>
                      <th className="py-3 px-5 font-medium">{tl.rules.colVehicle}</th>
                      <th className="py-3 px-4 font-medium">{t.assignedBadge}</th>
                      <th className="py-3 px-4 font-medium">{tl.lotteries.ticketPrice}</th>
                      <th className="py-3 px-4 font-medium">{tl.lotteries.sold}</th>
                      <th className="py-3 px-4 font-medium">Status</th>
                      <th className="py-3 px-5 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-zinc-800">
                    {filteredLotteries.map((car) => {
                      const status = car.status ?? 'active';
                      return (
                        <tr key={car.id}>
                          <td className="py-3.5 px-5">
                            <p className="font-medium text-slate-900 dark:text-white">
                              {car.name}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-zinc-400">
                              {car.trim}
                            </p>
                          </td>
                          <td className="py-3.5 px-4 font-mono-tabular text-xs text-slate-600 dark:text-zinc-300">
                            {car.operatorEmail}
                          </td>
                          <td className="py-3.5 px-4 font-mono-tabular text-xs font-semibold">
                            {formatCurrency(car.ticketPriceEtb, lang)}
                          </td>
                          <td className="py-3.5 px-4 font-mono-tabular text-xs">
                            {car.ticketsSold.toLocaleString('en-US')} /{' '}
                            {Math.min(car.totalTickets, MAX_PARTICIPANTS_PER_LOTTERY).toLocaleString('en-US')}
                          </td>
                          <td className="py-3.5 px-4 text-xs font-semibold capitalize">
                            <span
                              className={
                                status === 'active'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : status === 'paused'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-slate-500 dark:text-zinc-400'
                              }
                            >
                              {status}
                            </span>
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
                              {hasRemoteLotteries && status !== 'drawn' && (
                                <button
                                  type="button"
                                  onClick={() => handleToggleLotteryStatus(car)}
                                  disabled={actionBusy}
                                  title={status === 'paused' ? 'Resume' : 'Pause'}
                                  aria-label={status === 'paused' ? 'Resume' : 'Pause'}
                                  className="rounded-md border border-slate-200 dark:border-zinc-700 p-1.5 text-slate-600 dark:text-zinc-300 hover:border-amber-500 transition-colors cursor-pointer"
                                >
                                  {status === 'paused' ? (
                                    <PlayCircle className="h-4 w-4 text-emerald-500" />
                                  ) : (
                                    <PauseCircle className="h-4 w-4 text-amber-500" />
                                  )}
                                </button>
                              )}
                              {hasRemoteLotteries && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteLottery(car)}
                                  disabled={actionBusy}
                                  title="Delete"
                                  aria-label="Delete"
                                  className="rounded-md border border-slate-200 dark:border-zinc-700 p-1.5 text-slate-600 dark:text-zinc-300 hover:border-red-500 hover:text-red-500 transition-colors cursor-pointer"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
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
                      value={drawLotteryId || activeLotteriesList[0]?.id || ''}
                      onChange={(e) => setDrawLotteryId(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3.5 py-2.5 text-sm"
                    >
                      {activeLotteriesList.map((car) => (
                        <option key={car.id} value={car.id}>
                          {car.name} ({car.ticketsSold.toLocaleString('en-US')})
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
                lotteryId={drawLotteryId || activeLotteriesList[0]?.id || ''}
                vehicle={selectedDrawLottery?.name || 'Select a vehicle'}
                image={selectedDrawLottery?.image}
                onLock={lockOfficialDrawPool}
                winnerCity={winnerCity.trim() || 'Addis Ababa'}
                observer={observerName.trim() || 'Addis Notary & Audit LLP'}
                onDraw={(lockId) =>
                  executeOfficialDrawForLottery(
                    drawLotteryId || activeLotteriesList[0]?.id || '',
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
                      { id: 'cancelled', label: `${t.ordersTabCancelled} (${orderTabCounts.cancelled})` },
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
                    value={orderSearch}
                    onChange={(e) => setOrderSearch(e.target.value)}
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
                    {filteredOrders.map((ord) => {
                      const isRowBusy = orderActionId === ord.id;
                      const isPending = ord.status === 'PENDING';
                      const isCancelled = String(ord.status).toUpperCase() === 'CANCELLED';
                      const needsCancellationSync =
                        'backendCancellationSynced' in ord &&
                        ord.backendCancellationSynced === false;
                      const customerDisabled =
                        disabledCustomerPhones.has(ord.phoneNumber) ||
                        ('customerAccountDisabled' in ord &&
                          ord.customerAccountDisabled === true);
                      const customerBusy = customerActionPhone === ord.phoneNumber;
                      const hold = isPending
                        ? formatPendingExpiryRemaining(ord.expiresAtIso, ord.purchasedAtMs)
                        : null;
                      const txRefVal = ord.transactionRef || ord.telebirrRef;
                      return (
                        <tr key={ord.id}>
                          <td className="py-3.5 px-5">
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
                          <td className="py-3.5 px-4 text-xs font-medium">{ord.carName}</td>
                          <td className="py-3.5 px-4 font-mono-tabular text-xs">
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
                              data-status={isPending ? 'pending' : isPaidOrder(ord) ? 'sold' : 'available'}
                              className="rounded border px-1.5 py-0.5"
                            >
                              {ord.ticketNumbers.map(formatCombinationBracket).join(', ')}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 font-mono-tabular text-xs text-slate-600 dark:text-zinc-300">
                            {ord.senderAccountNumber || '—'}
                          </td>
                          <td className="py-3.5 px-4 text-xs">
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
                          <td className="py-3.5 px-4 font-mono-tabular text-xs font-semibold">
                            {formatCurrency(ord.totalPaidEtb, lang)}
                          </td>
                          <td className="py-3.5 px-5 text-right">
                            <div className="mb-1.5 flex flex-wrap items-center justify-end gap-1.5">
                              {(isPending || isPaidOrder(ord)) && !isCancelled && (
                                <button
                                  type="button"
                                  disabled={isRowBusy}
                                  onClick={() => handleCancelOrder(ord)}
                                  className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-500/20 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                                >
                                  <Ban className="h-3 w-3" aria-hidden="true" />
                                  <span>{t.cancelOrder}</span>
                                </button>
                              )}
                              {isCancelled && needsCancellationSync && (
                                <button
                                  type="button"
                                  disabled={isRowBusy}
                                  onClick={() => handleRetryCancellationSync(ord.id)}
                                  className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-500/20 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                                >
                                  {isRowBusy ? (
                                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                                  ) : (
                                    <RefreshCw className="h-3 w-3" aria-hidden="true" />
                                  )}
                                  <span>{t.retryCancellationSync}</span>
                                </button>
                              )}
                              {ord.phoneNumber && !customerDisabled && (
                                <button
                                  type="button"
                                  disabled={customerBusy}
                                  onClick={() => handleDeactivateCustomer(ord.phoneNumber)}
                                  className="inline-flex items-center gap-1 rounded-md border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-2.5 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950/60 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                                >
                                  {customerBusy ? (
                                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                                  ) : (
                                    <UserCheck className="h-3 w-3" aria-hidden="true" />
                                  )}
                                  <span>{t.deactivateCustomer}</span>
                                </button>
                              )}
                              {customerDisabled && (
                                <span className="rounded-md bg-slate-100 dark:bg-zinc-800 px-2.5 py-1.5 text-xs font-semibold text-slate-600 dark:text-zinc-300">
                                  {t.accountDisabled}
                                </span>
                              )}
                            </div>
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
                            ) : ord.userId &&
                              ord.status !== 'PAID' &&
                              ord.status !== 'FAILED' &&
                              !isCancelled ? (
                              <select
                                value={ord.status}
                                onChange={(e) =>
                                  handleUpdateOrderStatus(
                                    ord,
                                    e.target.value as PurchasedTicketRecord['status']
                                  )
                                }
                                className="rounded-md border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-2.5 py-1 text-xs cursor-pointer"
                              >
                                <option value="Confirmed">Confirmed</option>
                                <option value="Draw Scheduled">Draw Scheduled</option>
                                <option value="Winner">Winner</option>
                                <option value="Closed">Closed</option>
                              </select>
                            ) : (
                              <div className="inline-flex flex-col items-end gap-1">
                                <span
                                  className={`inline-flex items-center rounded px-2 py-0.5 text-xs font-semibold ${
                                    isCancelled
                                      ? 'bg-slate-500/10 text-slate-600 dark:text-zinc-300'
                                      : ord.status === 'FAILED'
                                      ? 'bg-red-500/10 text-red-600 dark:text-red-400'
                                      : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                                  }`}
                                >
                                  {isCancelled
                                    ? t.ordersTabCancelled
                                    : ord.status === 'FAILED'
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

          {section === 'winners' && (
            <div className="space-y-6">
              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] overflow-x-auto">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-zinc-800">
                  <h2 className="font-display text-base font-semibold">
                    {tl.winners.title} ({winners.length})
                  </h2>
                </div>
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 dark:border-zinc-800 text-xs text-slate-500 dark:text-zinc-400">
                    <tr>
                      <th className="py-3 px-6 font-medium">Winner</th>
                      <th className="py-3 px-4 font-medium">City</th>
                      <th className="py-3 px-4 font-medium">{tl.rules.colVehicle}</th>
                      <th className="py-3 px-4 font-medium">{tl.rules.colWinning}</th>
                      <th className="py-3 px-6 font-medium">{tl.rules.colDrawId}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-zinc-800">
                    {winners.map((w) => (
                      <tr key={w.id}>
                        <td className="py-3 px-6 font-medium">{w.maskedName}</td>
                        <td className="py-3 px-4 text-xs">{w.city}</td>
                        <td className="py-3 px-4 text-xs">{w.carWon}</td>
                        <td className="py-3 px-4 font-mono-tabular text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                          {formatCombinationBracket(w.ticketNumber)}
                        </td>
                        <td className="py-3 px-6 font-mono-tabular text-xs">{w.auditRef}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] overflow-x-auto">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-zinc-800">
                  <h2 className="font-display text-base font-semibold">
                    {tl.rules.auditTitle} ({auditLogs.length})
                  </h2>
                </div>
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 dark:border-zinc-800 text-xs text-slate-500 dark:text-zinc-400">
                    <tr>
                      <th className="py-3 px-6 font-medium">{tl.rules.colDrawId}</th>
                      <th className="py-3 px-4 font-medium">{tl.rules.colVehicle}</th>
                      <th className="py-3 px-4 font-medium">{tl.rules.colWinning}</th>
                      <th className="py-3 px-4 font-medium">{tl.rules.colHash}</th>
                      <th className="py-3 px-6 font-medium">{tl.rules.colObserver}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-zinc-800">
                    {auditLogs.map((log) => (
                      <tr key={log.drawId}>
                        <td className="py-3 px-6 font-mono-tabular text-xs font-semibold">
                          {log.drawId}
                        </td>
                        <td className="py-3 px-4 text-xs">{log.vehicle}</td>
                        <td className="py-3 px-4 font-mono-tabular text-xs text-emerald-600 dark:text-emerald-400 font-semibold">
                          {formatCombinationBracket(log.winningTicket)}
                        </td>
                        <td className="py-3 px-4 font-mono-tabular text-xs text-slate-500">
                          {log.verificationHash}
                        </td>
                        <td className="py-3 px-6 text-xs">{log.observer}</td>
                      </tr>
                    ))}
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
                <div className="px-6 py-4 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-2">
                  <h2 className="font-display text-base font-semibold">
                    {t.prizes} ({prizes.length})
                  </h2>
                </div>
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 dark:border-zinc-800 text-xs text-slate-500 dark:text-zinc-400">
                    <tr>
                      <th className="py-3 px-5 font-medium">{t.prizeId}</th>
                      <th className="py-3 px-4 font-medium">{tl.winners.colDrawId}</th>
                      <th className="py-3 px-4 font-medium">{tl.rules.colVehicle}</th>
                      <th className="py-3 px-4 font-medium">{t.prizeValue}</th>
                      <th className="py-3 px-4 font-medium">{tl.winners.colTicketId}</th>
                      <th className="py-3 px-4 font-medium">{tl.rules.colWinning}</th>
                      <th className="py-3 px-4 font-medium">{tl.liveDraw.winnerFullNameLabel}</th>
                      <th className="py-3 px-4 font-medium">{tl.liveDraw.maskedPhoneLabel}</th>
                      <th className="py-3 px-4 font-medium">{t.awardedAt}</th>
                      <th className="py-3 px-5 font-medium text-right">{t.claimStatus}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-zinc-800">
                    {prizes.map((pr) => (
                      <tr key={pr.prizeId}>
                        <td className="py-3.5 px-5 font-mono-tabular text-xs font-semibold text-amber-600 dark:text-amber-300">
                          {pr.prizeId}
                        </td>
                        <td className="py-3.5 px-4 font-mono-tabular text-xs">{pr.drawId}</td>
                        <td className="py-3.5 px-4 text-xs font-medium">{pr.vehicle}</td>
                        <td className="py-3.5 px-4 font-mono-tabular text-xs">
                          {formatCurrency(pr.prizeValueEtb, lang)}
                        </td>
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
                        <td className="py-3.5 px-4 text-xs text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                          {pr.awardedAt}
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
                  {tl.winners.resultsTitle} ({filteredResults.length})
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
                    {filteredResults.map((row) => {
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

          {section === 'inquiries' && (
            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 dark:border-zinc-800">
                <h2 className="font-display text-base font-semibold">
                  {t.inquiries} ({inquiries.length})
                </h2>
              </div>
              {inquiries.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500 dark:text-zinc-400">
                  No contact messages submitted yet.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-zinc-800">
                  {inquiries.map((inq) => (
                    <div
                      key={inq.id}
                      className="p-6 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
                    >
                      <div className="space-y-1">
                        <p className="font-semibold text-slate-900 dark:text-white">
                          {inq.fullName}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-zinc-400 font-mono-tabular">
                          {inq.email} · {inq.phone}
                        </p>
                        <p className="text-sm text-slate-700 dark:text-zinc-300 pt-1">
                          {inq.message}
                        </p>
                      </div>
                      <select
                        value={inq.status}
                        onChange={(e) =>
                          handleUpdateInquiryStatus(
                            inq,
                            e.target.value as ContactMessageRecord['status']
                          )
                        }
                        className="rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-1.5 text-xs font-medium cursor-pointer self-start"
                      >
                        <option value="new">New</option>
                        <option value="reviewed">Reviewed</option>
                        <option value="resolved">Resolved</option>
                      </select>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {section === 'operators' && (
            <div className="space-y-6">
              {/* Backup Generated Credentials Card */}
              {latestCredentials && (
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/20 dark:bg-[#0D1A14] p-5 space-y-3 shadow-lg">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-500 shrink-0">
                        <KeyRound className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <div>
                        <h3 className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                          {t.opBackupCredsTitle} · {latestCredentials.companyName}
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-zinc-300 mt-0.5">
                          {latestCredentials.fullName}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {latestCredentials.smtpSent ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                          <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{t.opSmtpSentBadge}</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{t.opSmtpFailedBadge}</span>
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => setLatestCredentials(null)}
                        aria-label="Close"
                        className="rounded-md p-1 text-slate-500 hover:bg-slate-200 dark:hover:bg-zinc-800 cursor-pointer"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#090B0E] p-3">
                      <span className="block text-[11px] text-slate-500 dark:text-zinc-400">
                        {t.opEmailLabel}
                      </span>
                      <span className="font-mono-tabular font-semibold text-slate-900 dark:text-white break-all">
                        {latestCredentials.email}
                      </span>
                    </div>
                    <div className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#090B0E] p-3">
                      <span className="block text-[11px] text-slate-500 dark:text-zinc-400">
                        {t.opPhoneLabel}
                      </span>
                      <span className="font-mono-tabular font-semibold text-slate-900 dark:text-white">
                        {latestCredentials.phoneNumber}
                      </span>
                    </div>
                    <div className="rounded-lg border border-amber-500/40 bg-white dark:bg-[#090B0E] p-3">
                      <span className="block text-[11px] text-amber-600 dark:text-amber-400">
                        {t.opTempPwdLabelShort}
                      </span>
                      <span className="font-mono-tabular text-sm font-bold tracking-wider text-emerald-700 dark:text-emerald-300 select-all">
                        {latestCredentials.temporaryPassword}
                      </span>
                    </div>
                  </div>

                  {!latestCredentials.smtpSent && latestCredentials.smtpError && (
                    <p className="text-xs text-amber-700 dark:text-amber-300 font-mono-tabular">
                      {latestCredentials.smtpError}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                      {t.opForcePwdDesc}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyCredentials}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
                    >
                      {copiedCreds ? (
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>{copiedCreds ? t.opCredsCopied : t.opCopyCredsBtn}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Operator / Company Applications Queue */}
              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      {t.opQueueTitle} ({operatorApplications.length})
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                      {t.opBackupCredsDesc}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-[#090B0E] p-1 text-xs">
                      {(
                        [
                          { id: 'all', label: `All (${operatorApplicationCounts.all})` },
                          { id: 'pending', label: `${t.opQueuePending} (${operatorApplicationCounts.pending})` },
                          { id: 'approved', label: `${t.opQueueApproved} (${operatorApplicationCounts.approved})` },
                          { id: 'suspended', label: `${t.opQueueSuspended} (${operatorApplicationCounts.suspended})` },
                          { id: 'rejected', label: `${t.opQueueRejected} (${operatorApplicationCounts.rejected})` },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setAppStatusFilter(tab.id)}
                          className={`rounded-md px-2.5 py-1 font-semibold transition-colors cursor-pointer ${
                            appStatusFilter === tab.id
                              ? 'bg-emerald-600 text-white'
                              : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => loadOperatorApplications()}
                      disabled={appsLoading}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:border-emerald-500 cursor-pointer"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${appsLoading ? 'animate-spin' : ''}`} />
                    </button>
                  </div>
                </div>

                {filteredOperatorApplications.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500 dark:text-zinc-400">
                    {t.opEmptyQueue}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-zinc-800">
                    {filteredOperatorApplications.map((app) => {
                      const busyThis = appActionId === app.id;
                      const badgeCls =
                        app.status === 'approved'
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35'
                          : app.status === 'pending'
                            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35'
                            : app.status === 'suspended'
                              ? 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/35'
                              : 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/35';
                      return (
                        <div
                          key={app.id}
                          className="px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="font-display font-bold text-slate-900 dark:text-white">
                                {app.companyName}
                              </p>
                              <span
                                className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${badgeCls}`}
                              >
                                {app.status}
                              </span>
                              {app.mustChangePassword && app.status === 'approved' && (
                                <span className="inline-flex items-center rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                                  Temp Password Active
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-700 dark:text-zinc-300">
                              {app.fullName} · <span className="font-mono-tabular">{app.email}</span> ·{' '}
                              <span className="font-mono-tabular">{app.phoneNumber}</span>
                            </p>
                            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-zinc-400 font-mono-tabular">
                              {app.permitNumber && <span>Permit: {app.permitNumber}</span>}
                              <span>Applied: {app.createdAt}</span>
                              {app.lastEmailStatus && <span>Email: {app.lastEmailStatus}</span>}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {(app.status === 'pending' || app.status === 'rejected') && (
                              <button
                                type="button"
                                disabled={busyThis}
                                onClick={() => handleApproveOperator(app)}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                              >
                                {busyThis ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                                <span>{t.opApproveEmailBtn}</span>
                              </button>
                            )}

                            {app.status === 'pending' && (
                              <button
                                type="button"
                                disabled={busyThis}
                                onClick={() => handleRejectOperator(app)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 dark:border-red-900/60 px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-50 cursor-pointer"
                              >
                                <X className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>{t.opRejectAppBtn}</span>
                              </button>
                            )}

                            {app.status === 'approved' && (
                              <button
                                type="button"
                                disabled={busyThis}
                                onClick={() => handleResetOperatorPassword(app)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 cursor-pointer"
                              >
                                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>{t.opResetEmailPwdBtn}</span>
                              </button>
                            )}

                            {(app.status === 'approved' || app.status === 'suspended') && (
                              <button
                                type="button"
                                disabled={busyThis}
                                onClick={() => handleSuspendToggleOperator(app)}
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold disabled:opacity-50 cursor-pointer ${
                                  app.status === 'suspended'
                                    ? 'border-emerald-500/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10'
                                    : 'border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10'
                                }`}
                              >
                                <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>
                                  {app.status === 'suspended' ? t.opReactivateBtn : t.opSuspendBtn}
                                </span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Legacy Firebase UID Operators */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] overflow-hidden">
                  <div className="px-6 py-4 border-b border-slate-200 dark:border-zinc-800">
                    <h2 className="font-display text-base font-semibold">
                      Authorized Company Operators ({companies.length})
                    </h2>
                  </div>
                  {companies.length === 0 ? (
                    <div className="p-8 text-sm text-slate-500 dark:text-zinc-400">
                      No Google/Firebase Company Operators added yet.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-zinc-800">
                      {companies.map((comp) => (
                        <div
                          key={comp.uid}
                          className="px-6 py-4 flex items-center justify-between gap-4"
                        >
                          <div>
                            <p className="font-medium text-slate-900 dark:text-white">
                              {comp.name} ({comp.email})
                            </p>
                            <p className="text-xs text-slate-500 dark:text-zinc-400 font-mono-tabular">
                              UID: {comp.uid}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRevokeCompanyOperator(comp.uid)}
                            className="rounded-md border border-slate-200 dark:border-zinc-700 px-3 py-1.5 text-xs text-red-600 dark:text-red-400 cursor-pointer"
                          >
                            Revoke
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] p-6">
                  <div className="flex items-center gap-2 mb-4">
                    <Building2 className="h-5 w-5 text-amber-500" aria-hidden="true" />
                    <h2 className="font-display text-base font-semibold">
                      Authorize Company Operator (Firebase UID)
                    </h2>
                  </div>
                  <form onSubmit={handleAddCompanyOperator} className="space-y-3">
                    <input
                      type="text"
                      value={companyUidInput}
                      onChange={(e) => setCompanyUidInput(e.target.value)}
                      placeholder="Firebase User UID"
                      className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2 font-mono-tabular text-xs"
                    />
                    <input
                      type="email"
                      value={companyEmailInput}
                      onChange={(e) => setCompanyEmailInput(e.target.value)}
                      placeholder="operator@company.com"
                      className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2 text-xs"
                    />
                    <input
                      type="text"
                      value={companyNameInput}
                      onChange={(e) => setCompanyNameInput(e.target.value)}
                      placeholder="Operator / Branch Name"
                      className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2 text-xs"
                    />
                    <button
                      type="submit"
                      disabled={actionBusy}
                      className="w-full rounded-lg bg-amber-600 hover:bg-amber-500 px-4 py-2.5 text-sm font-semibold text-white cursor-pointer"
                    >
                      Authorize Company Access
                    </button>
                  </form>
                </div>
              </div>
            </div>
          )}

          {section === 'access' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-zinc-800">
                  <h2 className="font-display text-base font-semibold">
                    Authorized Superuser Admins
                  </h2>
                </div>
                <div className="divide-y divide-slate-200 dark:divide-zinc-800">
                  <div className="px-6 py-4 flex items-center justify-between gap-4">
                    <div>
                      <p className="font-medium text-slate-900 dark:text-white">
                        {PRIMARY_ADMIN_EMAIL}
                      </p>
                      <p className="text-xs text-emerald-600 dark:text-emerald-400">
                        Primary Root Administrator
                      </p>
                    </div>
                    <span className="font-mono-tabular text-xs text-slate-500">Protected</span>
                  </div>

                  {admins.map((adm) => (
                    <div
                      key={adm.uid}
                      className="px-6 py-4 flex items-center justify-between gap-4"
                    >
                      <div>
                        <p className="font-medium text-slate-900 dark:text-white">
                          {adm.email}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-zinc-400">
                          {adm.label} · UID: <span className="font-mono-tabular">{adm.uid}</span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRevokeAdmin(adm.uid)}
                        className="rounded-md border border-slate-200 dark:border-zinc-700 px-3 py-1.5 text-xs text-red-600 dark:text-red-400 cursor-pointer"
                      >
                        Revoke
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] p-6">
                <div className="flex items-center gap-2 mb-4">
                  <UserPlus className="h-5 w-5 text-emerald-500" aria-hidden="true" />
                  <h2 className="font-display text-base font-semibold">
                    Grant Delegated Admin
                  </h2>
                </div>
                <form onSubmit={handleAddAdmin} className="space-y-3">
                  <input
                    type="text"
                    value={adminUidInput}
                    onChange={(e) => setAdminUidInput(e.target.value)}
                    placeholder="Firebase User UID"
                    className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2 font-mono-tabular text-xs"
                  />
                  <input
                    type="email"
                    value={adminEmailInput}
                    onChange={(e) => setAdminEmailInput(e.target.value)}
                    placeholder="admin@tsegayecarlottery.com"
                    className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2 text-xs"
                  />
                  <input
                    type="text"
                    value={adminLabelInput}
                    onChange={(e) => setAdminLabelInput(e.target.value)}
                    placeholder="Role Label"
                    className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={actionBusy}
                    className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-white cursor-pointer"
                  >
                    Grant Admin Access
                  </button>
                </form>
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
          aria-labelledby="admin-create-lottery-title"
        >
          <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] p-6 space-y-4 my-auto shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-zinc-800 pb-3">
              <h3
                id="admin-create-lottery-title"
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

            <form onSubmit={handleCreateLottery} className="space-y-4">
              {createError && (
                <div className="rounded-lg border border-red-500/50 bg-red-500/10 px-3.5 py-2.5 text-xs font-semibold text-red-600 dark:text-red-300">
                  {createError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label
                    htmlFor="admin-new-name"
                    className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5"
                  >
                    {t.vehicleMakeLabel}
                  </label>
                  <input
                    id="admin-new-name"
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
                    htmlFor="admin-new-trim"
                    className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5"
                  >
                    {t.trimEditionLabel}
                  </label>
                  <input
                    id="admin-new-trim"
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
                    htmlFor="admin-new-category"
                    className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5"
                  >
                    {t.vehicleCategoryLabel}
                  </label>
                  <select
                    id="admin-new-category"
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
                    htmlFor="admin-new-model-year"
                    className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5"
                  >
                    {t.carModelYearLabel}
                  </label>
                  <input
                    id="admin-new-model-year"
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
                    htmlFor="admin-new-starting-ticket"
                    className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5"
                  >
                    {t.startingTicketLabel}
                  </label>
                  <input
                    id="admin-new-starting-ticket"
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
                    htmlFor="admin-new-ticket-price"
                    className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5"
                  >
                    {t.ticketPriceEtbLabel}
                  </label>
                  <input
                    id="admin-new-ticket-price"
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
                    htmlFor="admin-new-total-tickets"
                    className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5"
                  >
                    {t.totalTicketsLabel}
                  </label>
                  <input
                    id="admin-new-total-tickets"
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
                    htmlFor="admin-new-draw-date"
                    className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5"
                  >
                    {t.scheduledDrawLabel}
                  </label>
                  <input
                    id="admin-new-draw-date"
                    type="datetime-local"
                    required
                    value={newDrawDate}
                    onChange={(e) => setNewDrawDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2.5 text-sm text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="admin-new-market-value"
                    className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5"
                  >
                    {t.marketValuePlateLabel}
                  </label>
                  <input
                    id="admin-new-market-value"
                    type="text"
                    required
                    value={newMarketValue}
                    onChange={(e) => setNewMarketValue(e.target.value)}
                    placeholder={t.marketValuePlatePlaceholder}
                    className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2.5 font-mono-tabular text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label
                    htmlFor="admin-new-location"
                    className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5"
                  >
                    {t.showroomLocationLabel}
                  </label>
                  <input
                    id="admin-new-location"
                    type="text"
                    value={newLocation}
                    onChange={(e) => setNewLocation(e.target.value)}
                    placeholder={t.showroomLocationPlaceholder}
                    className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="admin-new-operator-email"
                    className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5"
                  >
                    {t.operatorEmailLabel}
                  </label>
                  <input
                    id="admin-new-operator-email"
                    type="email"
                    value={newOperatorEmail}
                    onChange={(e) => setNewOperatorEmail(e.target.value)}
                    placeholder={t.operatorEmailPlaceholder}
                    className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label
                    htmlFor="admin-new-service-fee"
                    className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5"
                  >
                    {t.serviceFeeEtbLabel}
                  </label>
                  <input
                    id="admin-new-service-fee"
                    type="number"
                    min={0}
                    value={newServiceFee}
                    onChange={(e) => setNewServiceFee(e.target.value)}
                    placeholder={t.serviceFeeEtbPlaceholder}
                    className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2.5 font-mono-tabular text-sm text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="admin-new-permit-number"
                    className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5"
                  >
                    {t.permitNumberLabel}
                  </label>
                  <input
                    id="admin-new-permit-number"
                    type="text"
                    value={newPermitNumber}
                    onChange={(e) => setNewPermitNumber(e.target.value)}
                    placeholder={t.permitNumberPlaceholder}
                    className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2.5 font-mono-tabular text-sm text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="admin-new-inspection-location"
                    className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5"
                  >
                    {t.inspectionLocationLabel}
                  </label>
                  <input
                    id="admin-new-inspection-location"
                    type="text"
                    value={newInspectionLocation}
                    onChange={(e) => setNewInspectionLocation(e.target.value)}
                    placeholder={t.inspectionLocationPlaceholder}
                    className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2.5 text-sm text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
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
          aria-labelledby="edit-lottery-modal-title"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] p-6 space-y-4 my-auto shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-zinc-800 pb-3">
              <div>
                <h3
                  id="edit-lottery-modal-title"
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
                  value={editOperatorEmail}
                  onChange={(e) => setEditOperatorEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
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

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-300 mb-1">
                    {t.serviceFeeEtbLabel}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={editServiceFee}
                    onChange={(e) => setEditServiceFee(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2 font-mono-tabular text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-300 mb-1">
                    {t.permitNumberLabel}
                  </label>
                  <input
                    type="text"
                    value={editPermitNumber}
                    onChange={(e) => setEditPermitNumber(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2 font-mono-tabular text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-300 mb-1">
                    {t.inspectionLocationLabel}
                  </label>
                  <input
                    type="text"
                    value={editInspectionLocation}
                    onChange={(e) => setEditInspectionLocation(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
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
          lotteries={lotteries}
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
