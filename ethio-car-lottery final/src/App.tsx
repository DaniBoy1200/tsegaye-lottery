import { useEffect, useMemo, useState } from 'react';
import { User, onAuthStateChanged, signInWithPopup } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowLeft,
  Globe,
  Loader2,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  ACTIVE_LOTTERIES,
  AdminUserRecord,
  AuditRecord,
  CarLottery,
  CompanyOperatorRecord,
  ContactMessageRecord,
  CustomerSessionState,
  DrawRoundResultRecord,
  INITIAL_USER_TICKETS,
  MAX_PARTICIPANTS_PER_LOTTERY,
  OfficialLiveDrawState,
  OperatorSessionProfile,
  PUBLIC_AUDIT_LOG,
  PrizeClaimStatus,
  PrizeRecord,
  PurchasedTicketRecord,
  RECENT_WINNERS,
  RecentWinner,
  SEEDED_DRAW_RESULTS,
  SEEDED_PRIZES,
  SEEDED_TAKEN_COMBINATIONS,
  SmsReceiptRecord,
  VerifiedParticipantEntry,
  collectPendingTicketNumberSet,
  collectTakenTicketNumberSet,
  isPaidOrder,
  isPendingOrder,
} from './data/lotteries';
import {
  LANG_OPTIONS,
  LANG_STORAGE_KEY,
  Language,
  TRANSLATIONS,
} from './i18n/translations';
import {
  OperationType,
  PRIMARY_ADMIN_EMAIL,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
} from './lib/firebase';
import { Navbar } from './components/Navbar';
import { HeroSection } from './components/HeroSection';
import { StatsStrip } from './components/StatsStrip';
import {
  ActiveLotteries,
  isCustomerVisibleLottery,
} from './components/ActiveLotteries';
import { HowItWorks } from './components/HowItWorks';
import { TransparentRules } from './components/TransparentRules';
import { RecentWinners } from './components/RecentWinners';
import { UserDashboard } from './components/UserDashboard';
import { FaqSection } from './components/FaqSection';
import { ContactSection } from './components/ContactSection';
import { Footer } from './components/Footer';
import { TicketPurchaseModal } from './components/TicketPurchaseModal';
import { AuthModalTab, CustomerAuthModal } from './components/CustomerAuthModal';
import { TelebirrCheckoutView } from './components/TelebirrCheckoutView';
import { AdminConsole } from './components/AdminConsole';
import { CompanyConsole } from './components/CompanyConsole';
import { OperatorAuthPortal } from './components/OperatorAuthPortal';

type PortalRoute = 'admin' | 'company' | null;
type RoleView = 'admin' | 'company' | 'customer';

const SECTION_ALIASES: Record<string, string> = {
  'draw-rules': 'rules',
};

const VALID_SECTIONS = new Set([
  'lotteries',
  'how-it-works',
  'rules',
  'winners',
  'live-draw',
  'dashboard',
  'faq',
  'contact',
]);

function getInitialLanguage(): Language {
  if (typeof window === 'undefined') return 'en';
  const params = new URLSearchParams(window.location.search);
  const urlLang = params.get('lang');
  if (urlLang === 'en' || urlLang === 'am' || urlLang === 'om') {
    window.localStorage.setItem(LANG_STORAGE_KEY, urlLang);
    return urlLang;
  }
  const stored = window.localStorage.getItem(LANG_STORAGE_KEY);
  if (stored === 'am' || stored === 'om') return stored;
  return 'en';
}

function getInitialPortalRoute(): PortalRoute {
  if (typeof window === 'undefined') return null;
  const path = window.location.pathname.replace(/\/+$/, '').toLowerCase();
  const params = new URLSearchParams(window.location.search);
  const portalParam = (params.get('portal') || params.get('role') || '').toLowerCase();
  if (path === '/admin' || portalParam === 'admin') return 'admin';
  if (path === '/company' || portalParam === 'company') return 'company';
  return null;
}

function getInitialSection(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const rawSec = (params.get('section') || '').trim().toLowerCase();
  const sec = SECTION_ALIASES[rawSec] || rawSec;
  return sec && VALID_SECTIONS.has(sec) ? sec : null;
}

function getInitialTelebirrOrderId(): string | null {
  if (typeof window === 'undefined') return null;
  const match = window.location.pathname
    .replace(/\/+$/, '')
    .match(/^\/telebirr\/checkout\/([^/]+)$/i);
  return match ? decodeURIComponent(match[1]) : null;
}

function getInitialReferralCode(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  const fromUrl = (params.get('ref') || params.get('agent') || '').trim();
  if (fromUrl) {
    window.sessionStorage.setItem('yoni_ref_code', fromUrl);
    return fromUrl;
  }
  return window.sessionStorage.getItem('yoni_ref_code') || '';
}

export default function App() {
  const [isDark, setIsDark] = useState(true);
  const [lang, setLang] = useState<Language>(getInitialLanguage);
  const [portalRoute, setPortalRoute] = useState<PortalRoute>(getInitialPortalRoute);
  const [roleView, setRoleView] = useState<RoleView>(() => {
    const initial = getInitialPortalRoute();
    return initial ?? 'customer';
  });
  const [activeSection, setActiveSection] = useState<string | null>(getInitialSection);
  const [telebirrOrderId, setTelebirrOrderId] = useState<string | null>(
    getInitialTelebirrOrderId
  );
  const [unauthorizedNotice, setUnauthorizedNotice] = useState(false);

  // Firebase Auth & Role Verification state
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isDelegatedAdmin, setIsDelegatedAdmin] = useState(false);
  const [isCompanyOperator, setIsCompanyOperator] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [signInError, setSignInError] = useState('');

  // Operator Email/Phone + Password Session State
  const [operatorSession, setOperatorSession] = useState<OperatorSessionProfile | null>(null);
  const [operatorMustChangePwd, setOperatorMustChangePwd] = useState(false);
  const [operatorAuthReady, setOperatorAuthReady] = useState(false);

  // Firestore synced collections + local fallback until seeded
  const [remoteLotteries, setRemoteLotteries] = useState<CarLottery[] | null>(null);
  const [remoteWinners, setRemoteWinners] = useState<RecentWinner[] | null>(null);
  const [remoteAuditLogs, setRemoteAuditLogs] = useState<AuditRecord[] | null>(null);
  const [remoteOrders, setRemoteOrders] = useState<PurchasedTicketRecord[]>([]);
  const [inquiries, setInquiries] = useState<ContactMessageRecord[]>([]);
  const [admins, setAdmins] = useState<AdminUserRecord[]>([]);
  const [companies, setCompanies] = useState<CompanyOperatorRecord[]>([]);

  // Backend / local state for orders, lotteries, winners, audit logs, and +251 SMS receipts
  const [localLotteries, setLocalLotteries] = useState<CarLottery[]>(ACTIVE_LOTTERIES);
  const [registeredMembersCount, setRegisteredMembersCount] = useState(0);
  const [localTickets, setLocalTickets] =
    useState<PurchasedTicketRecord[]>(INITIAL_USER_TICKETS);
  const [localWinners, setLocalWinners] = useState<RecentWinner[]>(RECENT_WINNERS);
  const [localAuditLogs, setLocalAuditLogs] = useState<AuditRecord[]>(PUBLIC_AUDIT_LOG);
  const [prizes, setPrizes] = useState<PrizeRecord[]>(SEEDED_PRIZES);
  const [drawResults, setDrawResults] =
    useState<DrawRoundResultRecord[]>(SEEDED_DRAW_RESULTS);
  const [latestDraw, setLatestDraw] = useState<OfficialLiveDrawState | null>(null);
  const [verifiedParticipants, setVerifiedParticipants] = useState<VerifiedParticipantEntry[]>([]);
  const [smsReceipts, setSmsReceipts] = useState<SmsReceiptRecord[]>([]);
  const [savedIds, setSavedIds] = useState<string[]>(['land-cruiser-2024']);
  const [checkoutLottery, setCheckoutLottery] = useState<CarLottery | null>(null);
  const [pendingCheckoutLottery, setPendingCheckoutLottery] =
    useState<CarLottery | null>(null);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [referralCode] = useState<string>(getInitialReferralCode);
  const [customerSessionState, setCustomerSessionState] = useState<CustomerSessionState>({
    authenticated: false,
    customer: null,
    orders: [],
    pendingTickets: [],
    soldTickets: [],
    rejectedOrders: [],
    messages: [],
    unreadMessageCount: 0,
  });
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalTab, setAuthModalTab] = useState<AuthModalTab>('login');
  const [authPromptNotice, setAuthPromptNotice] = useState('');

  const isPrimaryAdmin =
    Boolean(user?.emailVerified) && user?.email === PRIMARY_ADMIN_EMAIL;
  const isAdmin = isPrimaryAdmin || isDelegatedAdmin;
  const isCompany = isCompanyOperator;

  const t = TRANSLATIONS[lang];

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [isDark]);

  // Persist language across tabs and update html lang attribute
  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(LANG_STORAGE_KEY, lang);
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (
        e.key === LANG_STORAGE_KEY &&
        (e.newValue === 'en' || e.newValue === 'am' || e.newValue === 'om')
      ) {
        setLang(e.newValue);
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const handleSelectLang = (next: Language) => {
    setLang(next);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('lang', next);
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    }
  };

  // Hydrate server-side Telebirr orders, 2,000-cap progress, winners, audit logs, prizes, draw results, and +251 SMS receipts
  const refreshBackendState = async () => {
    try {
      const res = await fetch('/api/state');
      if (!res.ok) return;
      const data = (await res.json()) as {
        lotteries?: CarLottery[];
        orders?: PurchasedTicketRecord[];
        smsReceipts?: SmsReceiptRecord[];
        winners?: RecentWinner[];
        auditLogs?: AuditRecord[];
        prizes?: PrizeRecord[];
        drawResults?: DrawRoundResultRecord[];
        latestDraw?: OfficialLiveDrawState | null;
        verifiedParticipants?: VerifiedParticipantEntry[];
        registeredMembersCount?: number;
      };
      if (Array.isArray(data.lotteries)) {
        setLocalLotteries(data.lotteries);
      }
      if (Array.isArray(data.orders)) {
        setLocalTickets(data.orders);
      }
      if (Array.isArray(data.smsReceipts)) {
        setSmsReceipts(data.smsReceipts);
      }
      if (Array.isArray(data.winners) && data.winners.length > 0) {
        setLocalWinners(data.winners);
      }
      if (Array.isArray(data.auditLogs) && data.auditLogs.length > 0) {
        setLocalAuditLogs(data.auditLogs);
      }
      if (Array.isArray(data.prizes)) {
        setPrizes(data.prizes);
      }
      if (Array.isArray(data.drawResults)) {
        setDrawResults(data.drawResults);
      }
      if (Array.isArray(data.verifiedParticipants)) {
        setVerifiedParticipants(data.verifiedParticipants);
      }
      if (
        typeof data.registeredMembersCount === 'number' &&
        Number.isFinite(data.registeredMembersCount)
      ) {
        setRegisteredMembersCount(data.registeredMembersCount);
      }
      if ('latestDraw' in data) {
        setLatestDraw(data.latestDraw ?? null);
      }
    } catch {
      // Fallback to local seed state if backend is unreachable
    }
  };

  const handleUpdatePrizeStatus = async (
    prizeId: string,
    claimStatus: PrizeClaimStatus
  ) => {
    setPrizes((prev) =>
      prev.map((item) =>
        item.prizeId === prizeId ? { ...item, claimStatus } : item
      )
    );
    try {
      const idToken = auth.currentUser ? await auth.currentUser.getIdToken() : '';
      const res = await fetch(`/api/prizes/${encodeURIComponent(prizeId)}`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({ claimStatus }),
      });
      if (res.ok) {
        const data = (await res.json()) as { prize?: PrizeRecord };
        if (data.prize) {
          setPrizes((prev) =>
            prev.map((item) =>
              item.prizeId === prizeId ? data.prize! : item
            )
          );
        }
      }
    } catch {
      // Optimistic state kept locally if offline
    }
  };

  const refreshCustomerSession = async () => {
    try {
      const res = await fetch('/api/customer/me', {
        credentials: 'same-origin',
      });
      if (!res.ok) return;
      const data = (await res.json()) as Partial<CustomerSessionState>;
      setCustomerSessionState({
        authenticated: Boolean(data.authenticated && data.customer),
        customer: data.customer ?? null,
        orders: Array.isArray(data.orders) ? data.orders : [],
        pendingTickets: Array.isArray(data.pendingTickets) ? data.pendingTickets : [],
        soldTickets: Array.isArray(data.soldTickets) ? data.soldTickets : [],
        rejectedOrders: Array.isArray(data.rejectedOrders) ? data.rejectedOrders : [],
        messages: Array.isArray(data.messages) ? data.messages : [],
        unreadMessageCount: Number(data.unreadMessageCount ?? 0),
      });
    } catch {
      // Keep current session state on network hiccup
    }
  };

  const refreshOperatorSession = async () => {
    try {
      const res = await fetch('/api/operator/me', {
        credentials: 'same-origin',
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        authenticated?: boolean;
        mustChangePassword?: boolean;
        operator?: OperatorSessionProfile | null;
      };
      if (data.authenticated && data.operator) {
        setOperatorSession(data.operator);
        setOperatorMustChangePwd(Boolean(data.mustChangePassword ?? data.operator.mustChangePassword));
      } else {
        setOperatorSession(null);
        setOperatorMustChangePwd(false);
      }
    } catch {
      // ignore offline
    } finally {
      setOperatorAuthReady(true);
    }
  };

  useEffect(() => {
    refreshBackendState();
    refreshCustomerSession();
    refreshOperatorSession();
  }, []);

  useEffect(() => {
    if (!customerSessionState.authenticated) return;
    const timer = window.setInterval(() => {
      refreshCustomerSession();
    }, 25000);
    return () => window.clearInterval(timer);
  }, [customerSessionState.authenticated]);

  // Listen to Firebase Auth state and verify Admin / Company role docs
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (currentUser) => {
      setAuthReady(false);
      setUser(currentUser);

      if (currentUser && currentUser.emailVerified) {
        let adminFound = currentUser.email === PRIMARY_ADMIN_EMAIL;
        let companyFound = false;

        if (!adminFound) {
          try {
            const adminSnap = await getDoc(doc(db, 'admins', currentUser.uid));
            adminFound = adminSnap.exists();
          } catch {
            adminFound = false;
          }
        }

        try {
          const companySnap = await getDoc(doc(db, 'companies', currentUser.uid));
          companyFound = companySnap.exists();
        } catch {
          companyFound = false;
        }

        setIsDelegatedAdmin(adminFound && currentUser.email !== PRIMARY_ADMIN_EMAIL);
        setIsCompanyOperator(companyFound);
      } else {
        setIsDelegatedAdmin(false);
        setIsCompanyOperator(false);
      }

      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  // Protect Admin and Company routes: redirect unauthorized signed-in Firebase users back to Customer page
  useEffect(() => {
    if (!authReady || !portalRoute || !user) return;
    if (portalRoute === 'company' && operatorSession) return;

    const authorizedForAdmin = portalRoute === 'admin' && isAdmin;
    const authorizedForCompany = portalRoute === 'company' && (isCompany || isAdmin);

    if (!authorizedForAdmin && !authorizedForCompany) {
      window.history.replaceState({}, '', `/?lang=${lang}`);
      setPortalRoute(null);
      setRoleView('customer');
      setUnauthorizedNotice(true);
    }
  }, [authReady, portalRoute, user, isAdmin, isCompany, operatorSession, lang]);

  // Public Firestore Listeners: lotteries, winners, auditLogs
  useEffect(() => {
    const unsubLotteries = onSnapshot(
      collection(db, 'lotteries'),
      (snap) => {
        if (snap.empty) {
          setRemoteLotteries([]);
        } else {
          setRemoteLotteries(snap.docs.map((d) => d.data() as CarLottery));
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'lotteries')
    );

    const unsubWinners = onSnapshot(
      collection(db, 'winners'),
      (snap) => {
        if (snap.empty) {
          setRemoteWinners([]);
        } else {
          setRemoteWinners(snap.docs.map((d) => d.data() as RecentWinner));
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'winners')
    );

    const unsubAudit = onSnapshot(
      collection(db, 'auditLogs'),
      (snap) => {
        if (snap.empty) {
          setRemoteAuditLogs([]);
        } else {
          setRemoteAuditLogs(snap.docs.map((d) => d.data() as AuditRecord));
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'auditLogs')
    );

    return () => {
      unsubLotteries();
      unsubWinners();
      unsubAudit();
    };
  }, []);

  // Authenticated & Role-Scoped Firestore Listeners
  useEffect(() => {
    if (!authReady || !user) {
      setRemoteOrders([]);
      setInquiries([]);
      setAdmins([]);
      setCompanies([]);
      return;
    }

    const ordersQuery = isPrimaryAdmin
      ? collection(db, 'ticketOrders')
      : isCompany
        ? query(
            collection(db, 'ticketOrders'),
            where('operatorEmail', '==', user.email || '')
          )
        : query(collection(db, 'ticketOrders'), where('userId', '==', user.uid));

    const unsubOrders = onSnapshot(
      ordersQuery,
      (snap) => {
        setRemoteOrders(snap.docs.map((d) => d.data() as PurchasedTicketRecord));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'ticketOrders')
    );

    let unsubInquiries = () => {};
    let unsubAdmins = () => {};
    let unsubCompanies = () => {};

    if (isPrimaryAdmin) {
      unsubInquiries = onSnapshot(
        collection(db, 'contactMessages'),
        (snap) => {
          setInquiries(snap.docs.map((d) => d.data() as ContactMessageRecord));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'contactMessages')
      );

      unsubAdmins = onSnapshot(
        collection(db, 'admins'),
        (snap) => {
          setAdmins(snap.docs.map((d) => d.data() as AdminUserRecord));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'admins')
      );

      unsubCompanies = onSnapshot(
        collection(db, 'companies'),
        (snap) => {
          setCompanies(snap.docs.map((d) => d.data() as CompanyOperatorRecord));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'companies')
      );
    }

    return () => {
      unsubOrders();
      unsubInquiries();
      unsubAdmins();
      unsubCompanies();
    };
  }, [authReady, user, isPrimaryAdmin, isCompany]);

  const hasRemoteLotteries = Boolean(remoteLotteries && remoteLotteries.length > 0);
  const effectiveLotteries = useMemo(() => {
    if (hasRemoteLotteries && remoteLotteries) {
      return remoteLotteries;
    }
    return localLotteries;
  }, [hasRemoteLotteries, remoteLotteries, localLotteries]);

  const publicVisibleLotteries = useMemo(
    () => effectiveLotteries.filter(isCustomerVisibleLottery),
    [effectiveLotteries]
  );
  const startingTicketPriceEtb =
    publicVisibleLotteries.length > 0
      ? Math.min(...publicVisibleLotteries.map((lottery) => lottery.ticketPriceEtb))
      : 2100;

  const effectiveWinners = useMemo(() => {
    if (remoteWinners && remoteWinners.length > 0) return remoteWinners;
    return localWinners;
  }, [remoteWinners, localWinners]);

  const effectiveAuditLogs = useMemo(() => {
    if (remoteAuditLogs && remoteAuditLogs.length > 0) return remoteAuditLogs;
    return localAuditLogs;
  }, [remoteAuditLogs, localAuditLogs]);

  const effectiveUserTickets = useMemo(() => {
    if (remoteOrders.length === 0) return localTickets;
    const remoteById = new Map(remoteOrders.map((order) => [order.id, order]));
    const seen = new Set(localTickets.map((order) => order.id));
    const merged = localTickets.map((order) => {
      const remote = remoteById.get(order.id);
      return remote ? { ...order, ...remote } : order;
    });
    for (const ro of remoteOrders) {
      if (!seen.has(ro.id)) merged.push(ro);
    }
    return merged;
  }, [remoteOrders, localTickets]);

  const takenCombinationsByLottery = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const [lotId, combos] of Object.entries(SEEDED_TAKEN_COMBINATIONS)) {
      map[lotId] = [...combos];
    }
    for (const order of effectiveUserTickets) {
      if (!isPaidOrder(order)) continue;
      if (!map[order.lotteryId]) map[order.lotteryId] = [];
      for (const combo of order.ticketNumbers) {
        if (!map[order.lotteryId].includes(combo)) {
          map[order.lotteryId].push(combo);
        }
      }
    }
    return map;
  }, [effectiveUserTickets]);

  const pendingCombinationsByLottery = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const order of effectiveUserTickets) {
      if (!isPendingOrder(order)) continue;
      if (!map[order.lotteryId]) map[order.lotteryId] = [];
      for (const combo of order.ticketNumbers) {
        if (!map[order.lotteryId].includes(combo)) {
          map[order.lotteryId].push(combo);
        }
      }
    }
    return map;
  }, [effectiveUserTickets]);

  const takenTicketNumbersByLottery = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const lot of effectiveLotteries) {
      map[lot.id] = Array.from(
        collectTakenTicketNumberSet(effectiveUserTickets, lot.id)
      ).sort();
    }
    return map;
  }, [effectiveLotteries, effectiveUserTickets]);

  const pendingTicketNumbersByLottery = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const lot of effectiveLotteries) {
      map[lot.id] = Array.from(
        collectPendingTicketNumberSet(effectiveUserTickets, lot.id)
      ).sort();
    }
    return map;
  }, [effectiveLotteries, effectiveUserTickets]);

  const handleOpenCheckout = (lottery?: CarLottery) => {
    const targetLottery =
      lottery ?? publicVisibleLotteries[0] ?? effectiveLotteries[0] ?? null;
    if (!customerSessionState.authenticated || !customerSessionState.customer) {
      setPendingCheckoutLottery(targetLottery);
      setAuthPromptNotice(t.customerAuth.authRequiredNotice);
      setAuthModalTab('login');
      setIsCheckoutOpen(false);
      setIsAuthModalOpen(true);
      return;
    }
    setCheckoutLottery(targetLottery);
    setIsCheckoutOpen(true);
  };

  const handleOpenTelebirrCheckout = (orderId: string) => {
    setTelebirrOrderId(orderId);
    window.history.pushState(
      {},
      '',
      `/telebirr/checkout/${encodeURIComponent(orderId)}?lang=${lang}`
    );
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOrderSubmitted = (pendingOrder: PurchasedTicketRecord) => {
    setLocalTickets((prev) => [
      pendingOrder,
      ...prev.filter((item) => item.id !== pendingOrder.id),
    ]);
    refreshBackendState();
    refreshCustomerSession();
  };

  const handleRouteToTelebirr = (pendingOrder: PurchasedTicketRecord) => {
    setLocalTickets((prev) => [
      pendingOrder,
      ...prev.filter((item) => item.id !== pendingOrder.id),
    ]);
    if (pendingOrder.checkoutUrl && /^https?:\/\//i.test(pendingOrder.checkoutUrl)) {
      window.location.href = pendingOrder.checkoutUrl;
      return;
    }
    handleOpenTelebirrCheckout(pendingOrder.id);
  };

  const handleTelebirrPaymentConfirmed = (
    paidOrder: PurchasedTicketRecord,
    smsReceipt: SmsReceiptRecord | null
  ) => {
    setLocalTickets((prev) => {
      const exists = prev.some((item) => item.id === paidOrder.id);
      if (!exists) return [paidOrder, ...prev];
      return prev.map((item) => (item.id === paidOrder.id ? paidOrder : item));
    });
    if (smsReceipt) {
      setSmsReceipts((prev) => [
        smsReceipt,
        ...prev.filter((item) => item.id !== smsReceipt.id),
      ]);
    }
    refreshBackendState();
    refreshCustomerSession();

    if (auth.currentUser && auth.currentUser.emailVerified && hasRemoteLotteries) {
      setDoc(doc(db, 'ticketOrders', paidOrder.id), {
        id: paidOrder.id,
        userId: auth.currentUser.uid,
        lotteryId: paidOrder.lotteryId,
        operatorEmail: paidOrder.operatorEmail || PRIMARY_ADMIN_EMAIL,
        participantName: paidOrder.participantName || '',
        carName: paidOrder.carName,
        drawDateDisplay: paidOrder.drawDateDisplay,
        ticketNumbers: paidOrder.ticketNumbers,
        ticketPriceEtb: paidOrder.ticketPriceEtb,
        serviceFeeEtb: paidOrder.serviceFeeEtb,
        totalPaidEtb: paidOrder.totalPaidEtb,
        phoneNumber: paidOrder.phoneNumber,
        telebirrRef: paidOrder.telebirrRef,
        purchasedAt: paidOrder.purchasedAt,
        status: 'Confirmed',
        createdAt: serverTimestamp(),
      }).catch((err) =>
        handleFirestoreError(err, OperationType.CREATE, `ticketOrders/${paidOrder.id}`)
      );
    }
  };

  const handleToggleSave = (id: string) => {
    setSavedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const handleOpenCustomerAuth = (tab: AuthModalTab = 'login') => {
    setAuthPromptNotice('');
    setPendingCheckoutLottery(null);
    setAuthModalTab(tab);
    setIsAuthModalOpen(true);
  };

  const handleCustomerAuthenticated = (session: CustomerSessionState) => {
    setCustomerSessionState(session);
    refreshBackendState();
    setAuthPromptNotice('');
    if (pendingCheckoutLottery) {
      const target = pendingCheckoutLottery;
      setPendingCheckoutLottery(null);
      setCheckoutLottery(target);
      setIsCheckoutOpen(true);
    }
  };

  const handleMarkCustomerMessageRead = async (
    messageId?: string,
    markAll = false
  ) => {
    try {
      const res = await fetch('/api/customer/messages/read', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify(markAll ? { all: true } : { messageId }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        messages?: CustomerSessionState['messages'];
        unreadMessageCount?: number;
      };
      setCustomerSessionState((prev) => ({
        ...prev,
        messages: Array.isArray(data.messages) ? data.messages : prev.messages,
        unreadMessageCount:
          typeof data.unreadMessageCount === 'number'
            ? data.unreadMessageCount
            : prev.unreadMessageCount,
      }));
    } catch {
      // ignore offline
    }
  };

  const handleCustomerLogout = async () => {
    try {
      await fetch('/api/customer/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
    } catch {
      // Clear client session regardless
    }
    setIsCheckoutOpen(false);
    setPendingCheckoutLottery(null);
    setCustomerSessionState({
      authenticated: false,
      customer: null,
      orders: [],
      pendingTickets: [],
      soldTickets: [],
      rejectedOrders: [],
      messages: [],
      unreadMessageCount: 0,
    });
    refreshBackendState();
  };

  const handleOpenMyTickets = () => {
    if (activeSection && activeSection !== 'dashboard') {
      handleSelectSection('dashboard');
      return;
    }
    const myTicketsEl = document.getElementById('my-tickets') || document.getElementById('dashboard');
    if (myTicketsEl) {
      myTicketsEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleOpenMessages = () => {
    if (activeSection && activeSection !== 'dashboard') {
      handleSelectSection('dashboard');
      window.setTimeout(() => {
        const msgEl = document.getElementById('customer-messages');
        if (msgEl) msgEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 150);
      return;
    }
    const msgEl =
      document.getElementById('customer-messages') || document.getElementById('dashboard');
    if (msgEl) {
      msgEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  useEffect(() => {
    const handlePopState = () => {
      setActiveSection(getInitialSection());
      setTelebirrOrderId(getInitialTelebirrOrderId());
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const handleSelectSection = (sectionId: string | null) => {
    const normalized = sectionId
      ? SECTION_ALIASES[sectionId.toLowerCase()] || sectionId.toLowerCase()
      : null;
    const validTarget = normalized && VALID_SECTIONS.has(normalized) ? normalized : null;

    setActiveSection(validTarget);
    const nextUrl = validTarget ? `/?section=${validTarget}&lang=${lang}` : `/?lang=${lang}`;
    window.history.pushState({}, '', nextUrl);

    window.requestAnimationFrame(() => {
      if (validTarget === 'live-draw') {
        const stage = document.getElementById('live-draw-stage');
        if (stage) {
          stage.scrollIntoView({ behavior: 'smooth', block: 'start' });
          return;
        }
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  };

  const returnToCustomerPage = () => {
    window.history.replaceState({}, '', `/?lang=${lang}`);
    setPortalRoute(null);
    setRoleView('customer');
    setActiveSection(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePortalSignIn = async () => {
    setSigningIn(true);
    setSignInError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed.';
      setSignInError(msg);
    } finally {
      setSigningIn(false);
    }
  };

  const handleSwitchRoleView = (target: RoleView) => {
    if (!isAdmin) return;
    setRoleView(target);
    setPortalRoute('admin');
    window.history.replaceState({}, '', `/?portal=admin&lang=${lang}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOperatorAuthenticated = (
    operator: OperatorSessionProfile,
    mustChange: boolean
  ) => {
    setOperatorSession(operator);
    setOperatorMustChangePwd(mustChange);
    setOperatorAuthReady(true);
    if (!mustChange) {
      refreshBackendState();
    }
  };

  const handleOperatorLogout = async () => {
    try {
      await fetch('/api/operator/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
    } catch {
      // Clear client session regardless
    }
    setOperatorSession(null);
    setOperatorMustChangePwd(false);
  };

  // Private Portal Routes: /admin (?portal=admin) or /company (?portal=company)
  if (portalRoute !== null) {
    // Company Operator Portal: Email/Phone + Password auth gated by Super Admin approval
    if (portalRoute === 'company') {
      if (!operatorAuthReady) {
        return (
          <div className="min-h-screen bg-[#090B0E] text-white flex items-center justify-center p-6">
            <div className="flex items-center gap-3 text-sm text-zinc-300">
              <Loader2 className="h-5 w-5 animate-spin text-emerald-500" />
              <span>{t.portal.signingIn}</span>
            </div>
          </div>
        );
      }

      if (user && (isCompany || isAdmin)) {
        return (
          <CompanyConsole
            lang={lang}
            onSelectLang={handleSelectLang}
            user={user}
            isAdminPreview={false}
            lotteries={effectiveLotteries}
            hasRemoteLotteries={hasRemoteLotteries}
            orders={effectiveUserTickets}
            winners={effectiveWinners}
            prizes={prizes}
            drawResults={drawResults}
            onUpdatePrizeStatus={handleUpdatePrizeStatus}
            onRefreshBackendState={refreshBackendState}
          />
        );
      }

      if (operatorSession && !operatorMustChangePwd) {
        return (
          <CompanyConsole
            lang={lang}
            onSelectLang={handleSelectLang}
            user={null}
            operatorSession={operatorSession}
            onOperatorLogout={handleOperatorLogout}
            isAdminPreview={false}
            lotteries={effectiveLotteries}
            hasRemoteLotteries={hasRemoteLotteries}
            orders={effectiveUserTickets}
            winners={effectiveWinners}
            prizes={prizes}
            drawResults={drawResults}
            onUpdatePrizeStatus={handleUpdatePrizeStatus}
            onRefreshBackendState={refreshBackendState}
          />
        );
      }

      return (
        <OperatorAuthPortal
          lang={lang}
          onSelectLang={handleSelectLang}
          onReturnCustomer={returnToCustomerPage}
          sessionOperator={operatorSession}
          mustChangePassword={operatorMustChangePwd}
          onAuthenticated={handleOperatorAuthenticated}
          onLogout={handleOperatorLogout}
        />
      );
    }

    if (!authReady) {
      return (
        <div className="min-h-screen bg-[#090B0E] text-white flex items-center justify-center p-6">
          <div className="flex items-center gap-3 text-sm text-zinc-300">
            <Loader2 className="h-5 w-5 animate-spin text-emerald-500" />
            <span>{t.portal.signingIn}</span>
          </div>
        </div>
      );
    }

    if (!user) {
      return (
        <div className="min-h-screen bg-[#090B0E] text-zinc-100 flex flex-col justify-center items-center px-4 py-12">
          <div className="absolute top-4 right-4">
            <div
              role="group"
              aria-label="Language"
              className="inline-flex items-center gap-0.5 rounded-lg border border-zinc-800 bg-[#12161E] p-0.5"
            >
              <Globe className="h-3.5 w-3.5 text-emerald-400 ml-1.5 mr-0.5" aria-hidden="true" />
              {LANG_OPTIONS.map((opt) => {
                const active = opt.code === lang;
                return (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={() => handleSelectLang(opt.code)}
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

          <div className="w-full max-w-md rounded-xl border border-zinc-800 bg-[#12161E] p-8 shadow-2xl">
            <div className="flex items-center gap-3 mb-5">
              <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs font-medium text-emerald-400">
                  {t.brand}
                </p>
                <h1 className="font-display text-xl font-bold text-white">
                  {t.portal.adminTitle}
                </h1>
              </div>
            </div>

            <h2 className="text-base font-semibold text-white mb-2">
              {t.portal.signInHeading}
            </h2>
            <p className="text-sm text-zinc-400 leading-relaxed mb-6">
              {t.portal.adminSignInDesc}
            </p>

            {signInError && (
              <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
                {signInError}
              </div>
            )}

            <button
              type="button"
              disabled={signingIn}
              onClick={handlePortalSignIn}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 px-4 py-3 text-sm font-semibold text-white transition-colors cursor-pointer mb-3"
            >
              {signingIn ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>{t.portal.signingIn}</span>
                </>
              ) : (
                <span>{t.portal.signInGoogle}</span>
              )}
            </button>

            <button
              type="button"
              onClick={returnToCustomerPage}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-zinc-800 hover:border-zinc-600 px-4 py-2.5 text-xs font-medium text-zinc-300 transition-colors cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>{t.portal.returnCustomer}</span>
            </button>
          </div>
        </div>
      );
    }

    // Admin Portal (/admin or ?portal=admin) — Admin View
    if (portalRoute === 'admin' && isAdmin && roleView === 'admin') {
      return (
        <AdminConsole
          lang={lang}
          onSelectLang={handleSelectLang}
          user={user}
          lotteries={effectiveLotteries}
          hasRemoteLotteries={hasRemoteLotteries}
          orders={effectiveUserTickets}
          winners={effectiveWinners}
          auditLogs={effectiveAuditLogs}
          prizes={prizes}
          drawResults={drawResults}
          inquiries={inquiries}
          admins={admins}
          companies={companies}
          onSwitchRoleView={handleSwitchRoleView}
          onUpdatePrizeStatus={handleUpdatePrizeStatus}
          onRefreshBackendState={refreshBackendState}
        />
      );
    }

    // Admin Portal (/admin or ?portal=admin) — Lottery Operator View
    if (portalRoute === 'admin' && isAdmin && roleView === 'company') {
      return (
        <CompanyConsole
          lang={lang}
          onSelectLang={handleSelectLang}
          user={user}
          isAdminPreview={true}
          onSwitchRoleView={handleSwitchRoleView}
          lotteries={effectiveLotteries}
          hasRemoteLotteries={hasRemoteLotteries}
          orders={effectiveUserTickets}
          winners={effectiveWinners}
          prizes={prizes}
          drawResults={drawResults}
          onUpdatePrizeStatus={handleUpdatePrizeStatus}
          onRefreshBackendState={refreshBackendState}
        />
      );
    }
  }

  // Telebirr H5 Web Checkout Route (/telebirr/checkout/:orderId)
  if (telebirrOrderId) {
    const initialOrder =
      effectiveUserTickets.find((o) => o.id === telebirrOrderId) || null;
    return (
      <TelebirrCheckoutView
        orderId={telebirrOrderId}
        lang={lang}
        initialOrder={initialOrder}
        onSelectLang={handleSelectLang}
        onPaymentConfirmed={handleTelebirrPaymentConfirmed}
        onReturnDashboard={() => {
          setTelebirrOrderId(null);
          setActiveSection('dashboard');
          window.history.pushState({}, '', `/?section=dashboard&lang=${lang}`);
          refreshBackendState();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
      />
    );
  }

  // Isolated Single Section Rendering when ?section=<id> is provided
  const renderFocusedSection = () => {
    switch (activeSection) {
      case 'lotteries':
        return (
          <ActiveLotteries
            lang={lang}
            lotteries={publicVisibleLotteries}
            savedIds={savedIds}
            onToggleSave={handleToggleSave}
            onJoinRaffle={(lottery) => handleOpenCheckout(lottery)}
            isDark={isDark}
            onToggleTheme={() => setIsDark((prev) => !prev)}
          />
        );
      case 'how-it-works':
        return <HowItWorks lang={lang} />;
      case 'rules':
        return <TransparentRules lang={lang} auditLogs={effectiveAuditLogs} />;
      case 'winners':
      case 'live-draw':
        return (
          <RecentWinners
            lang={lang}
            winners={effectiveWinners}
            orders={effectiveUserTickets}
            prizes={prizes}
            drawResults={drawResults}
            officialDraw={latestDraw}
            verifiedParticipants={verifiedParticipants}
          />
        );
      case 'dashboard':
        return customerSessionState.authenticated && customerSessionState.customer ? (
          <UserDashboard
            lang={lang}
            smsReceipts={smsReceipts}
            lotteries={publicVisibleLotteries}
            savedIds={savedIds}
            customerSession={customerSessionState.customer}
            customerTickets={customerSessionState}
            onOpenAuth={handleOpenCustomerAuth}
            onLogout={handleCustomerLogout}
            onJoinRaffle={(lottery) => handleOpenCheckout(lottery)}
            onToggleSave={handleToggleSave}
            onOpenTelebirrCheckout={handleOpenTelebirrCheckout}
            onMarkMessageRead={handleMarkCustomerMessageRead}
          />
        ) : (
          <UserDashboard
            lang={lang}
            smsReceipts={[]}
            lotteries={publicVisibleLotteries}
            savedIds={savedIds}
            customerSession={null}
            customerTickets={customerSessionState}
            onOpenAuth={handleOpenCustomerAuth}
            onJoinRaffle={(lottery) => handleOpenCheckout(lottery)}
            onToggleSave={handleToggleSave}
          />
        );
      case 'faq':
        return <FaqSection lang={lang} />;
      case 'contact':
        return <ContactSection lang={lang} />;
      default:
        return null;
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-[#090B0E] dark:text-zinc-100">
      {/* Role-switching controls strictly inside /admin (?portal=admin) when previewing Customer View — never rendered on / */}
      {portalRoute === 'admin' && isAdmin && roleView === 'customer' && (
        <div className="bg-[#0B0E14] border-b border-emerald-500/30 text-zinc-200">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-2 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="font-medium text-emerald-400">
              {t.portal.adminTitle}
            </span>
            <div className="flex items-center gap-1 rounded-lg border border-zinc-700 bg-[#090B0E] p-1">
              <button
                type="button"
                onClick={() => handleSwitchRoleView('admin')}
                className="rounded-md px-2.5 py-1 font-medium text-zinc-300 hover:text-white transition-colors cursor-pointer"
              >
                {t.portal.roleAdmin}
              </button>
              <button
                type="button"
                onClick={() => handleSwitchRoleView('company')}
                className="rounded-md px-2.5 py-1 font-medium text-zinc-300 hover:text-white transition-colors cursor-pointer"
              >
                {t.portal.roleCompany}
              </button>
              <button
                type="button"
                onClick={() => handleSwitchRoleView('customer')}
                className="rounded-md px-2.5 py-1 font-semibold bg-emerald-600 text-white transition-colors cursor-pointer"
              >
                {t.portal.roleCustomer}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unauthorized Portal Redirect Notice */}
      {unauthorizedNotice && (
        <div className="bg-red-950/90 border-b border-red-500/40 text-red-100">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-2.5 flex items-center justify-between gap-3 text-xs sm:text-sm">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-red-400 shrink-0" />
              <span>{t.portal.unauthorizedRedirect}</span>
            </div>
            <button
              type="button"
              onClick={() => setUnauthorizedNotice(false)}
              aria-label="Dismiss notice"
              className="rounded p-1 hover:bg-red-900/60 transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <Navbar
        lang={lang}
        onSelectLang={handleSelectLang}
        onJoinClick={() => handleOpenCheckout(publicVisibleLotteries[0])}
        activeSection={activeSection}
        onSelectSection={handleSelectSection}
        customerSession={customerSessionState.customer}
        unreadMessages={customerSessionState.unreadMessageCount ?? 0}
        onOpenAuth={handleOpenCustomerAuth}
        onLogout={handleCustomerLogout}
        onOpenMyTickets={handleOpenMyTickets}
        onOpenMessages={handleOpenMessages}
      />

      {activeSection ? (
        <main className="flex-1 flex flex-col">
          <div className="border-b border-slate-200 dark:border-zinc-800/80 bg-white dark:bg-[#0D1015]">
            <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-3 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                {t.nav.sectionOnlyNotice}
              </span>
              <a
                href={`/?lang=${lang}`}
                onClick={(e) => {
                  e.preventDefault();
                  returnToCustomerPage();
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>{t.nav.viewAllSections}</span>
              </a>
            </div>
          </div>
          <div className="flex-1">{renderFocusedSection()}</div>
        </main>
      ) : (
        <main className="flex-1">
          <HeroSection
            lang={lang}
            startingTicketPriceEtb={startingTicketPriceEtb}
            onJoinNow={() => handleOpenCheckout(publicVisibleLotteries[0])}
            onViewLotteries={() => scrollToSection('lotteries')}
          />

          <StatsStrip
            lang={lang}
            activeCount={publicVisibleLotteries.length}
            registeredMembersCount={registeredMembersCount}
          />

          <ActiveLotteries
            lang={lang}
            lotteries={publicVisibleLotteries}
            savedIds={savedIds}
            onToggleSave={handleToggleSave}
            onJoinRaffle={(lottery) => handleOpenCheckout(lottery)}
            isDark={isDark}
            onToggleTheme={() => setIsDark((prev) => !prev)}
          />

          <HowItWorks lang={lang} />

          <TransparentRules lang={lang} auditLogs={effectiveAuditLogs} />

          <RecentWinners
            lang={lang}
            winners={effectiveWinners}
            orders={effectiveUserTickets}
            prizes={prizes}
            drawResults={drawResults}
            officialDraw={latestDraw}
            verifiedParticipants={verifiedParticipants}
          />

          {customerSessionState.authenticated && customerSessionState.customer && (
            <UserDashboard
              lang={lang}
              smsReceipts={smsReceipts}
              lotteries={publicVisibleLotteries}
              savedIds={savedIds}
              customerSession={customerSessionState.customer}
              customerTickets={customerSessionState}
              onOpenAuth={handleOpenCustomerAuth}
              onLogout={handleCustomerLogout}
              onJoinRaffle={(lottery) => handleOpenCheckout(lottery)}
              onToggleSave={handleToggleSave}
              onOpenTelebirrCheckout={handleOpenTelebirrCheckout}
              onMarkMessageRead={handleMarkCustomerMessageRead}
            />
          )}

          <FaqSection lang={lang} />

          <ContactSection lang={lang} />
        </main>
      )}

      <Footer lang={lang} onSelectSection={handleSelectSection} />

      <CustomerAuthModal
        lang={lang}
        isOpen={isAuthModalOpen}
        initialTab={authModalTab}
        promptNotice={authPromptNotice}
        onClose={() => {
          setIsAuthModalOpen(false);
          setAuthPromptNotice('');
          setPendingCheckoutLottery(null);
        }}
        onAuthenticated={handleCustomerAuthenticated}
      />

      <TicketPurchaseModal
        lang={lang}
        isOpen={isCheckoutOpen}
        lottery={checkoutLottery}
        allLotteries={publicVisibleLotteries}
        takenCombinations={
          checkoutLottery ? takenCombinationsByLottery[checkoutLottery.id] ?? [] : []
        }
        pendingCombinations={
          checkoutLottery ? pendingCombinationsByLottery[checkoutLottery.id] ?? [] : []
        }
        takenTicketNumbers={
          checkoutLottery ? takenTicketNumbersByLottery[checkoutLottery.id] ?? [] : []
        }
        pendingTicketNumbers={
          checkoutLottery ? pendingTicketNumbersByLottery[checkoutLottery.id] ?? [] : []
        }
        customerSession={customerSessionState.customer}
        defaultAgentCode={referralCode}
        onSelectLottery={(lottery) => setCheckoutLottery(lottery)}
        onClose={() => setIsCheckoutOpen(false)}
        onRequireAuth={(lottery) => {
          setIsCheckoutOpen(false);
          setPendingCheckoutLottery(lottery ?? checkoutLottery ?? publicVisibleLotteries[0] ?? null);
          setAuthPromptNotice(t.customerAuth.authRequiredNotice);
          setAuthModalTab('login');
          setIsAuthModalOpen(true);
        }}
        onOrderSubmitted={handleOrderSubmitted}
        onRouteToTelebirr={handleRouteToTelebirr}
        onOpenDashboard={() => {
          if (activeSection && activeSection !== 'dashboard') {
            handleSelectSection('dashboard');
          } else {
            scrollToSection('dashboard');
          }
        }}
      />
    </div>
  );
}
