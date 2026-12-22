import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Ban,
  Building2,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Dices,
  Image as ImageIcon,
  Loader2,
  Lock,
  Minus,
  Plus,
  Search,
  ShieldCheck,
  Smartphone,
  Ticket,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  CarLottery,
  CustomerProfile,
  MAX_PARTICIPANTS_PER_LOTTERY,
  PaymentChannel,
  PurchasedTicketRecord,
  TICKET_GRID_MAX,
  buildLotteryTicketGrid,
  formatCombinationBracket,
  formatTicketNumber3,
  getLotteryServiceFee,
  parseTicketNumber001To2000,
} from '../data/lotteries';
import { Language, TRANSLATIONS, formatCurrency } from '../i18n/translations';
import { auth } from '../lib/firebase';

interface TicketPurchaseModalProps {
  lang: Language;
  isOpen: boolean;
  lottery: CarLottery | null;
  allLotteries: CarLottery[];
  takenCombinations: string[];
  pendingCombinations: string[];
  takenTicketNumbers?: string[];
  pendingTicketNumbers?: string[];
  customerSession?: CustomerProfile | null;
  defaultAgentCode?: string;
  onSelectLottery: (lottery: CarLottery) => void;
  onClose: () => void;
  onRequireAuth?: (lottery?: CarLottery) => void;
  onOrderSubmitted?: (pendingOrder: PurchasedTicketRecord) => void;
  onRouteToTelebirr: (pendingOrder: PurchasedTicketRecord) => void;
  onOpenDashboard: () => void;
}

interface ReceivingAccounts {
  telebirr: {
    phone: string;
    recipientName: string;
  };
  cbe: {
    accountNumber: string;
    recipientName: string;
  };
}

const DEFAULT_RECEIVING_ACCOUNTS: ReceivingAccounts = {
  telebirr: {
    phone: '+251 911 204 800',
    recipientName: 'Tsegaye Car Lottery',
  },
  cbe: {
    accountNumber: '1000482910457',
    recipientName: 'Tsegaye Car Lottery',
  },
};

type FlowStep = 'details' | 'payment' | 'confirmed';
type GridFilter = 'all' | 'available';
const GRID_PAGE_SIZE = 40;
const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;
const ALLOWED_RECEIPT_TYPES = new Set(['image/png', 'image/jpeg']);
const COMMON_COUNTRIES = [
  'Ethiopia',
  'UAE',
  'Saudi Arabia',
  'USA',
  'UK',
  'Canada',
  'Kenya',
  'Germany',
  'Qatar',
  'South Africa',
];

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getTelegramWebApp(): {
  requestContact?: (callback?: (ok: boolean, eventData?: unknown) => void) => void;
  onEvent?: (eventName: string, handler: (eventData: unknown) => void) => void;
  offEvent?: (eventName: string, handler: (eventData: unknown) => void) => void;
} | null {
  if (typeof window === 'undefined') return null;
  const tg = (window as unknown as { Telegram?: { WebApp?: unknown } }).Telegram?.WebApp;
  if (!tg || typeof tg !== 'object') return null;
  return tg as {
    requestContact?: (callback?: (ok: boolean, eventData?: unknown) => void) => void;
    onEvent?: (eventName: string, handler: (eventData: unknown) => void) => void;
    offEvent?: (eventName: string, handler: (eventData: unknown) => void) => void;
  };
}

export const TicketPurchaseModal: React.FC<TicketPurchaseModalProps> = ({
  lang,
  isOpen,
  lottery,
  allLotteries,
  takenCombinations,
  pendingCombinations,
  takenTicketNumbers = [],
  pendingTicketNumbers = [],
  customerSession = null,
  defaultAgentCode = '',
  onSelectLottery,
  onClose,
  onRequireAuth,
  onOrderSubmitted,
  onRouteToTelebirr,
  onOpenDashboard,
}) => {
  const [step, setStep] = useState<FlowStep>('details');
  const [participantName, setParticipantName] = useState('');
  const [country, setCountry] = useState('Ethiopia');
  const [phoneInput, setPhoneInput] = useState('+251 911 482 910');
  const [registrationToken, setRegistrationToken] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [telegramNotice, setTelegramNotice] = useState('');

  const [selectedTickets, setSelectedTickets] = useState<string[]>([]);
  const [targetQty, setTargetQty] = useState<number>(0);
  const [gridFilter, setGridFilter] = useState<GridFilter>('all');
  const [ticketSearchInput, setTicketSearchInput] = useState<string>('');
  const [endingDigitFilter, setEndingDigitFilter] = useState<string>('');
  const [gridPage, setGridPage] = useState<number>(1);
  const [showTicketPicker, setShowTicketPicker] = useState<boolean>(true);
  const [remoteAvailability, setRemoteAvailability] = useState<{
    lotteryId: string;
    ticketsSold: number;
    takenCombinations: string[];
    pendingCombinations: string[];
    takenTicketNumbers: string[];
    pendingTicketNumbers: string[];
  } | null>(null);
  const [reservationSeconds, setReservationSeconds] = useState(600);

  const [receivingAccounts, setReceivingAccounts] = useState<ReceivingAccounts>(
    DEFAULT_RECEIVING_ACCOUNTS
  );
  const [copiedField, setCopiedField] = useState<'telebirr' | 'cbe' | null>(null);
  const [paymentChannel, setPaymentChannel] = useState<PaymentChannel>('Telebirr');
  const [transactionRef, setTransactionRef] = useState('');
  const [agentCode, setAgentCode] = useState(defaultAgentCode);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptPreviewUrl, setReceiptPreviewUrl] = useState<string>('');
  const [isDragOver, setIsDragOver] = useState(false);
  const [senderAccountNumber, setSenderAccountNumber] = useState('');
  const [confirmedRecord, setConfirmedRecord] = useState<PurchasedTicketRecord | null>(
    null
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const t = TRANSLATIONS[lang].checkout;
  const speakGuide = (step: 'choose' | 'pay' | 'member') => {
    if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') return;
    const locale = lang === 'am' ? 'am-ET' : lang === 'om' ? 'om-ET' : 'en-US';
    const guides = {
      en: {
        choose: 'Choose Number: select an available ticket, or use Pick a Lucky Number for Me.',
        pay: 'Pay and Upload Receipt: enter buyer details, pay the exact ticket total, then upload a clear receipt.',
        member: 'Member List: open Members and Ticket History to find confirmed ticket holders.',
      },
      am: {
        choose: 'ቁጥር ይምረጡ፦ ነጻ የሆነ ትኬት ይምረጡ ወይም የዕድል ቁጥር ለእኔ ይምረጡ።',
        pay: 'ይክፈሉ እና ደረሰኝ ያስገቡ።',
        member: 'የአባላት ዝርዝር፦ የተረጋገጡ ተከፋዮችን ለማግኘት አባላት እና የትኬት ታሪክን ይክፈቱ።',
      },
      om: {
        choose: 'Lakkoofsa Filadhu: tikeetii qophaahee filadhu yookaan Lakkoofsa Eebbafamaa Naaf Filadhu.',
        pay: 'Kaffaliitii fi Ragaa Olkaaʻi: odeeffannoo bitataa guuti, kaffaltii sirrii kaffali, ragaa kaffaltii ifaa olkaaʻi.',
        member: 'Tarreeffama Miseensotaa: miseensa fi seenaa tikeetii banuudhaan tikeetii mirkanaaʼe argadhu.',
      },
    };
    const languageGroup = lang === 'am' ? 'am' : lang === 'om' ? 'om' : 'en';
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(guides[languageGroup][step]);
    utterance.lang = locale;
    utterance.rate = 0.92;
    window.speechSynthesis.speak(utterance);
  };

  const canUseTelegramContact = useMemo(() => {
    const tg = getTelegramWebApp();
    return Boolean(tg && typeof tg.requestContact === 'function');
  }, [isOpen]);

  const mergedTakenTicketNumbers = useMemo(() => {
    const set = new Set<string>();
    for (const raw of takenTicketNumbers) {
      const parsed = parseTicketNumber001To2000(raw);
      if (parsed) set.add(parsed);
    }
    if (remoteAvailability && remoteAvailability.lotteryId === lottery?.id) {
      for (const raw of remoteAvailability.takenTicketNumbers) {
        const parsed = parseTicketNumber001To2000(raw);
        if (parsed) set.add(parsed);
      }
    }
    return Array.from(set);
  }, [takenTicketNumbers, remoteAvailability, lottery?.id]);

  const mergedPendingTicketNumbers = useMemo(() => {
    const set = new Set<string>();
    for (const raw of pendingTicketNumbers) {
      const parsed = parseTicketNumber001To2000(raw);
      if (parsed) set.add(parsed);
    }
    if (remoteAvailability && remoteAvailability.lotteryId === lottery?.id) {
      for (const raw of remoteAvailability.pendingTicketNumbers) {
        const parsed = parseTicketNumber001To2000(raw);
        if (parsed) set.add(parsed);
      }
    }
    return Array.from(set);
  }, [pendingTicketNumbers, remoteAvailability, lottery?.id]);

  const prevIsOpenRef = useRef(false);
  useEffect(() => {
    if (isOpen && !prevIsOpenRef.current) {
      setStep('details');
      setParticipantName(customerSession?.participantName || customerSession?.fullName || '');
      setCountry(customerSession?.country || 'Ethiopia');
      setPhoneInput(customerSession?.phoneNumber || customerSession?.phone || '+251 911 482 910');
      setRegistrationToken('');
      setErrorMsg('');
      setTelegramNotice('');
      setIsLoading(false);
      setReservationSeconds(600);
      setConfirmedRecord(null);
      let restored: string[] = [];
      try {
        const raw = window.sessionStorage.getItem('tsegaye_pending_tickets');
        restored = raw ? JSON.parse(raw) : [];
      } catch {
        restored = [];
      }
      setSelectedTickets(Array.isArray(restored) ? restored : []);
      setTargetQty(Array.isArray(restored) ? restored.length : 0);
      setGridFilter('all');
      setTicketSearchInput('');
      setEndingDigitFilter('');
      setGridPage(1);
      setShowTicketPicker(true);
      setPaymentChannel('Telebirr');
      setTransactionRef('');
      setAgentCode(defaultAgentCode || '');
      setReceiptFile(null);
      setSenderAccountNumber('');
      setCopiedField(null);
      setIsDragOver(false);
    }
    if (!isOpen) {
      setSelectedTickets([]);
      setStep('details');
    }
    prevIsOpenRef.current = isOpen;
  }, [isOpen, customerSession?.id, defaultAgentCode, lottery, onRequireAuth]);

  useEffect(() => {
    if (!receiptFile) {
      setReceiptPreviewUrl('');
      return;
    }
    const objectUrl = URL.createObjectURL(receiptFile);
    setReceiptPreviewUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [receiptFile]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    fetch('/api/telebirr/config')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data || !data.receivingAccounts) return;
        const tb = data.receivingAccounts.telebirr;
        const cbe = data.receivingAccounts.cbe;
        setReceivingAccounts({
          telebirr: {
            phone: String(tb?.phone || DEFAULT_RECEIVING_ACCOUNTS.telebirr.phone),
            recipientName: String(
              tb?.recipientName || DEFAULT_RECEIVING_ACCOUNTS.telebirr.recipientName
            ),
          },
          cbe: {
            accountNumber: String(
              cbe?.accountNumber || DEFAULT_RECEIVING_ACCOUNTS.cbe.accountNumber
            ),
            recipientName: String(
              cbe?.recipientName || DEFAULT_RECEIVING_ACCOUNTS.cbe.recipientName
            ),
          },
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !lottery?.id) return;
    let cancelled = false;
    fetch(`/api/lotteries/${encodeURIComponent(lottery.id)}/availability`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data && data.lotteryId === lottery.id) {
          setRemoteAvailability({
            lotteryId: String(data.lotteryId),
            ticketsSold: Number(data.ticketsSold ?? lottery.ticketsSold),
            takenCombinations: Array.isArray(data.takenCombinations)
              ? data.takenCombinations
              : [],
            pendingCombinations: Array.isArray(data.pendingCombinations)
              ? data.pendingCombinations
              : [],
            takenTicketNumbers: Array.isArray(data.takenTicketNumbers)
              ? data.takenTicketNumbers
              : [],
            pendingTicketNumbers: Array.isArray(data.pendingTicketNumbers)
              ? data.pendingTicketNumbers
              : [],
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isOpen, lottery?.id, lottery?.ticketsSold]);

  useEffect(() => {
    if (!isOpen || step === 'confirmed') return;
    const timer = window.setInterval(() => {
      setReservationSeconds((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isOpen, step]);

  const effectiveLottery = useMemo(() => {
    if (!lottery) return null;
    if (remoteAvailability && remoteAvailability.lotteryId === lottery.id) {
      return {
        ...lottery,
        ticketsSold: Math.max(lottery.ticketsSold, remoteAvailability.ticketsSold),
      };
    }
    return lottery;
  }, [lottery, remoteAvailability]);

  const ticketCatalog = useMemo(() => {
    if (!effectiveLottery) return [];
    return buildLotteryTicketGrid({
      lottery: effectiveLottery,
      takenTicketNumbers: mergedTakenTicketNumbers,
      pendingTicketNumbers: mergedPendingTicketNumbers,
      selectedTickets,
    });
  }, [
    effectiveLottery,
    mergedTakenTicketNumbers,
    mergedPendingTicketNumbers,
    selectedTickets,
  ]);

  const ticketNumberByCombo = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of ticketCatalog) {
      map.set(item.combination, item.ticketNumber);
    }
    return map;
  }, [ticketCatalog]);

  const filteredGridItems = useMemo(() => {
    const searchClean = ticketSearchInput.trim();
    const suffixClean = endingDigitFilter.trim();
    return ticketCatalog.filter((item) => {
      if (
        gridFilter === 'available' &&
        item.status !== 'available' &&
        item.status !== 'selected'
      ) {
        return false;
      }
      if (searchClean && !item.ticketNumber.includes(searchClean)) {
        return false;
      }
      if (suffixClean && !item.ticketNumber.endsWith(suffixClean)) {
        return false;
      }
      return true;
    });
  }, [ticketCatalog, gridFilter, ticketSearchInput, endingDigitFilter]);

  const totalGridPages = Math.max(1, Math.ceil(filteredGridItems.length / GRID_PAGE_SIZE));
  const safeGridPage = Math.min(gridPage, totalGridPages);
  const pagedGridItems = useMemo(() => {
    const start = (safeGridPage - 1) * GRID_PAGE_SIZE;
    return filteredGridItems.slice(start, start + GRID_PAGE_SIZE);
  }, [filteredGridItems, safeGridPage]);

  if (!isOpen || !effectiveLottery) return null;

  const effectiveParticipantCap = Math.min(
    effectiveLottery.totalTickets,
    MAX_PARTICIPANTS_PER_LOTTERY
  );
  const remainingParticipantSlots = Math.max(
    0,
    effectiveParticipantCap - effectiveLottery.ticketsSold
  );
  const maxAllowedQty = Math.max(1, remainingParticipantSlots);
  const qty = selectedTickets.length;
  const subtotal = qty * effectiveLottery.ticketPriceEtb;
  const perTicketFee = getLotteryServiceFee(effectiveLottery);
  const serviceFee = qty * perTicketFee;
  const totalPayable = subtotal + serviceFee;

  const chosenNumberIndices = selectedTickets.map(
    (combo) => ticketNumberByCombo.get(combo) || formatCombinationBracket(combo)
  );

  const formatReservation = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleShareTelegramPhone = () => {
    const tg = getTelegramWebApp();
    if (!tg || typeof tg.requestContact !== 'function') return;
    setErrorMsg('');
    setTelegramNotice('');

    const extractPhone = (payload: unknown): string => {
      if (!payload || typeof payload !== 'object') return '';
      const obj = payload as Record<string, unknown>;
      const directContact = obj.contact as Record<string, unknown> | undefined;
      const respUnsafe = obj.responseUnsafe as Record<string, unknown> | undefined;
      const nestedContact = respUnsafe?.contact as Record<string, unknown> | undefined;
      const rawPhone =
        directContact?.phone_number ||
        nestedContact?.phone_number ||
        obj.phone_number ||
        '';
      return typeof rawPhone === 'string' ? rawPhone.trim() : '';
    };

    const onContactEvent = (ev: unknown) => {
      const phone = extractPhone(ev);
      if (phone) {
        const normalized = phone.startsWith('+') ? phone : `+${phone}`;
        setPhoneInput(normalized);
        setTelegramNotice(t.telegramSharedOk);
      }
      if (typeof tg.offEvent === 'function') {
        tg.offEvent('contactRequested', onContactEvent);
      }
    };

    if (typeof tg.onEvent === 'function') {
      tg.onEvent('contactRequested', onContactEvent);
    }

    try {
      tg.requestContact((ok, ev) => {
        if (!ok) return;
        const phone = extractPhone(ev);
        if (phone) {
          const normalized = phone.startsWith('+') ? phone : `+${phone}`;
          setPhoneInput(normalized);
          setTelegramNotice(t.telegramSharedOk);
        }
      });
    } catch {
      if (typeof tg.offEvent === 'function') {
        tg.offEvent('contactRequested', onContactEvent);
      }
    }
  };

  const handleAdjustQty = (delta: number) => {
    setErrorMsg('');
    if (remainingParticipantSlots <= 0) {
      setErrorMsg(t.capReachedErr);
      return;
    }
    if (delta < 0) {
      setSelectedTickets((prev) => {
        const next = prev.slice(0, -1);
        setTargetQty(Math.max(0, next.length));
        return next;
      });
      return;
    }

    const availableItems = ticketCatalog.filter((item) => item.status === 'available');
    if (availableItems.length === 0) {
      setErrorMsg(t.notEnoughAvailableErr);
      return;
    }
    const pool = [...availableItems];
    const randomItem = pool[Math.floor(Math.random() * pool.length)];
    if (!randomItem) return;
    setSelectedTickets((prev) => {
      if (prev.includes(randomItem.combination)) return prev;
      const next = [...prev, randomItem.combination];
      setTargetQty(next.length);
      return next;
    });
  };

  const handleToggleGridTicket = (item: {
    combination: string;
    status: 'available' | 'selected' | 'pending' | 'sold';
  }) => {
    if (item.status === 'pending') {
      setErrorMsg(t.pendingTicketErr);
      return;
    }
    if (item.status === 'sold') {
      setErrorMsg(t.soldTicketErr);
      return;
    }
    setErrorMsg('');
    if (selectedTickets.includes(item.combination)) {
      setSelectedTickets((prev) => {
        const next = prev.filter((c) => c !== item.combination);
        setTargetQty(next.length);
        return next;
      });
      return;
    }
    if (selectedTickets.length + 1 > remainingParticipantSlots) {
      setErrorMsg(t.capReachedErr);
      return;
    }
    const nextLen = selectedTickets.length + 1;
    setSelectedTickets((prev) => {
      const next = [...prev, item.combination];
      setTargetQty(next.length);
      return next;
    });
  };

  const handleQuickPick = (overrideCount?: number) => {
    setErrorMsg('');
    if (remainingParticipantSlots <= 0) {
      setErrorMsg(t.capReachedErr);
      return;
    }
    const desiredQty = overrideCount !== undefined
      ? Math.max(1, Math.min(overrideCount, maxAllowedQty))
      : 1;
    if (overrideCount !== undefined) {
      setTargetQty(desiredQty);
    }
    const availableItems = ticketCatalog.filter((item) => item.status === 'available');
    const needFullRefresh =
      overrideCount !== undefined || selectedTickets.length >= desiredQty;
    const baseSelection = needFullRefresh ? [] : [...selectedTickets];
    const needed = desiredQty - baseSelection.length;

    const candidatePool = needFullRefresh
      ? ticketCatalog.filter(
          (item) => item.status === 'available' || item.status === 'selected'
        )
      : availableItems;

    if (candidatePool.length < needed) {
      setErrorMsg(t.notEnoughAvailableErr);
      return;
    }

    const poolCopy = [...candidatePool];
    for (let i = poolCopy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = poolCopy[i];
      poolCopy[i] = poolCopy[j];
      poolCopy[j] = tmp;
    }

    const chosen = poolCopy.slice(0, needed).map((item) => item.combination);
    const nextSelected = [...baseSelection, ...chosen];
    setSelectedTickets(nextSelected);

    const firstChosenCombo = chosen[0] || nextSelected[0];
    if (firstChosenCombo) {
      const idxInFiltered = filteredGridItems.findIndex(
        (item) => item.combination === firstChosenCombo
      );
      if (idxInFiltered >= 0) {
        setGridPage(Math.floor(idxInFiltered / GRID_PAGE_SIZE) + 1);
      }
      window.setTimeout(() => {
        const luckyButton = document.querySelector(
          `[data-ticket-number="${firstChosenCombo.replace(/^#/, '')}"]`
        ) as HTMLElement | null;
        if (luckyButton) {
          luckyButton.classList.add('ring-4', 'ring-amber-400', 'ring-offset-2');
          luckyButton.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 80);
    }
  };

  const handleRemoveTicket = (combo: string) => {
    setErrorMsg('');
    setSelectedTickets((prev) => {
      const next = prev.filter((item) => item !== combo);
      setTargetQty(next.length);
      return next;
    });
  };

  const handleContinueFromStep1 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (qty === 0) {
      setErrorMsg(t.selectTicketFirstErr);
      setShowTicketPicker(true);
      return;
    }
    if (!customerSession) {
      try {
        window.sessionStorage.setItem('tsegaye_pending_tickets', JSON.stringify(selectedTickets));
        window.sessionStorage.setItem(
          'tsegaye_pending_lottery',
          effectiveLottery.id
        );
      } catch {
        // Continue to login even if storage is unavailable.
      }
      onRequireAuth?.(effectiveLottery);
      return;
    }
    const cleanName = participantName.trim();
    const cleanCountry = country.trim();
    if (cleanName.length < 2) {
      setErrorMsg(t.nameErr);
      return;
    }
    if (cleanCountry.length < 2) {
      setErrorMsg(TRANSLATIONS[lang].customerAuth.invalidCountryErr);
      return;
    }
    const cleanedPhone = phoneInput.replace(/\s+/g, '');
    if (!/^(\+251|0)[79]\d{8}$/.test(cleanedPhone)) {
      setErrorMsg(t.invalidPhoneErr);
      return;
    }

    setErrorMsg('');
    setIsLoading(true);
    try {
      const res = await fetch('/api/register-phone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phoneNumber: phoneInput,
          participantName: cleanName,
          country: cleanCountry,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Unable to register Ethiopian mobile number.');
      }
      setRegistrationToken(String(data.registrationToken || ''));
      if (data.phoneNumber) {
        setPhoneInput(String(data.phoneNumber));
      }
      if (data.participantName) {
        setParticipantName(String(data.participantName));
      }
      setStep('payment');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to register Ethiopian mobile number.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopyAccount = async (field: 'telebirr' | 'cbe', value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => {
        setCopiedField((cur) => (cur === field ? null : cur));
      }, 1800);
    } catch {
      setCopiedField(null);
    }
  };

  const validateAndAttachReceipt = (file: File | null | undefined) => {
    if (!file) return;
    const lowerName = file.name.toLowerCase();
    const mimeOk =
      ALLOWED_RECEIPT_TYPES.has(file.type) ||
      lowerName.endsWith('.png') ||
      lowerName.endsWith('.jpg') ||
      lowerName.endsWith('.jpeg');
    if (!mimeOk) {
      setErrorMsg(t.receiptInvalidTypeErr);
      return;
    }
    if (file.size <= 0 || file.size > MAX_RECEIPT_BYTES) {
      setErrorMsg(t.receiptTooLargeErr);
      return;
    }
    setErrorMsg('');
    setReceiptFile(file);
  };

  const handleSubmitPaymentProof = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanRef = transactionRef.trim();
    if (cleanRef.length < 3) {
      setErrorMsg(t.transactionRefRequiredErr);
      return;
    }
    if (!receiptFile) {
      setErrorMsg(t.receiptRequiredErr);
      return;
    }
    const cleanName = participantName.trim();
    if (cleanName.length < 2) {
      setErrorMsg(t.nameErr);
      return;
    }
    if (qty === 0) {
      setErrorMsg(t.selectTicketFirstErr);
      return;
    }

    setErrorMsg('');
    setIsLoading(true);
    try {
      const formData = new FormData();
      formData.append('lotteryId', effectiveLottery.id);
      formData.append('participantName', cleanName);
      formData.append('phoneNumber', phoneInput);
      formData.append('ticketNumbers', JSON.stringify(selectedTickets));
      formData.append('ticketIndexNumbers', JSON.stringify(chosenNumberIndices));
      formData.append('paymentChannel', paymentChannel);
      formData.append('transactionRef', cleanRef);
      formData.append('senderAccountNumber', senderAccountNumber.trim());
      formData.append('agentCode', agentCode.trim());
      formData.append('registrationToken', registrationToken);
      if (auth.currentUser?.uid) {
        formData.append('userId', auth.currentUser.uid);
      }
      formData.append('lang', lang);
      formData.append('paymentReceipt', receiptFile, receiptFile.name);

      const res = await fetch('/api/orders', {
        method: 'POST',
        credentials: 'same-origin',
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        onRequireAuth?.(effectiveLottery);
        return;
      }
      if (!res.ok) {
        throw new Error(data.detail || 'Order submission failed.');
      }
      const createdOrder = data as PurchasedTicketRecord;
      setConfirmedRecord(createdOrder);
      onOrderSubmitted?.(createdOrder);
      setStep('confirmed');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to submit payment proof.');
    } finally {
      setIsLoading(false);
    }
  };

  const stepOrder: { id: FlowStep; label: string; num: number }[] = [
    { id: 'details', label: t.step1Label, num: 1 },
    { id: 'payment', label: t.step2Label, num: 2 },
    { id: 'confirmed', label: t.step3Label, num: 3 },
  ];
  const currentStepNumber =
    step === 'details' ? 1 : step === 'payment' ? 2 : 3;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-2 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="purchase-modal-title"
    >
      <div className="relative w-full max-w-2xl max-h-[96vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] shadow-2xl my-auto">
        <div className="h-[3px] w-full bg-gradient-to-r from-emerald-600 via-amber-500 to-red-600" />

        <div className="flex items-center justify-between border-b border-slate-200 dark:border-zinc-800 px-3 sm:px-6 py-3 sm:py-4">
          <div>
            <button
              type="button"
              onClick={onClose}
              className="mb-2 inline-flex items-center justify-center rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:border-emerald-400 hover:bg-emerald-500/20 transition-colors cursor-pointer"
            >
              {t.backBtn}
            </button>
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="purchase-modal-title"
                className="font-display text-lg sm:text-xl font-bold text-slate-900 dark:text-white"
              >
                {t.completeTitle}
              </h2>
              <span className="rounded-md bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 font-mono-tabular text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                {t.stepOfLabel.replace('{step}', String(currentStepNumber))}
              </span>
              <button
                type="button"
                onClick={() => speakGuide(step === 'details' ? 'choose' : step === 'payment' ? 'pay' : 'member')}
                className="rounded-full border border-emerald-500/40 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"
                aria-label="Listen to step guidance"
              >
                🔊 Listen
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              {effectiveLottery.name} · {formatCurrency(effectiveLottery.ticketPriceEtb, lang)}{' '}
              {t.perTicket}
            </p>
          </div>

          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-slate-900 dark:text-white">
            {qty} Tickets • {formatCurrency(subtotal, lang)}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close purchase checkout"
            className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="border-b border-slate-100 dark:border-zinc-800/80 bg-slate-50 dark:bg-[#0D1015] px-6 py-3">
          <div className="grid grid-cols-3 gap-2 text-xs">
            {stepOrder.map((s) => {
              const isCurrent = s.id === step;
              const isDone = s.num < currentStepNumber || step === 'confirmed';

              return (
                <div
                  key={s.id}
                  className={`py-2 px-2 rounded-md text-center font-medium whitespace-nowrap truncate ${
                    isCurrent
                      ? 'bg-emerald-600 text-white'
                      : isDone
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-zinc-500'
                  }`}
                >
                  {s.label}
                </div>
              );
            })}
          </div>
        </div>

        <div className="p-6 max-h-[76vh] overflow-y-auto space-y-5">
          {step === 'details' && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-[#090B0E] p-3.5">
              <div className="text-xs text-slate-600 dark:text-zinc-400">
                {t.selectedVehicle}
              </div>
              <select
                value={effectiveLottery.id}
                onChange={(e) => {
                  const found = allLotteries.find((l) => l.id === e.target.value);
                  if (found) onSelectLottery(found);
                }}
                aria-label={t.selectedVehicle}
                className="rounded-md border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#11151B] px-3 py-1.5 text-sm font-medium text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none cursor-pointer"
              >
                {allLotteries.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} ({formatCurrency(item.ticketPriceEtb, lang)})
                  </option>
                ))}
              </select>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-300"
            >
              {errorMsg}
            </div>
          )}

          {step === 'details' && (
            <form onSubmit={handleContinueFromStep1} className="space-y-5">
              {/* Step 1 Summary Card */}
              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-[#090B0E] p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                      {effectiveLottery.name}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-zinc-300">
                      <span>
                        {t.summaryTicketsCount}:{' '}
                        <strong className="font-mono-tabular text-slate-900 dark:text-white">
                          {qty}
                        </strong>
                      </span>
                      <span>
                        {t.capHint}:{' '}
                        <strong className="font-mono-tabular text-slate-900 dark:text-white">
                          {effectiveLottery.ticketsSold.toLocaleString('en-US')} /{' '}
                          {effectiveParticipantCap.toLocaleString('en-US')}
                        </strong>
                      </span>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <span className="block text-[11px] text-slate-500 dark:text-zinc-400">
                      {t.exactTotalDueLabel}
                    </span>
                    <span className="font-mono-tabular text-lg font-bold text-emerald-600 dark:text-emerald-400">
                      {formatCurrency(totalPayable, lang)}
                    </span>
                    {qty > 0 && (
                      <div className="mt-0.5 space-y-0.5 font-mono-tabular text-[11px] text-slate-600 dark:text-zinc-400">
                        <div>
                          {t.baseSubtotalLabel}: {formatCurrency(subtotal, lang)}
                        </div>
                        <div className="text-amber-600 dark:text-amber-400">
                          {t.fixedServiceFeeLabel} ({perTicketFee} {t.serviceFeeRateNote}): +
                          {formatCurrency(serviceFee, lang)}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {qty > 0 && (
                  <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2">
                    <span className="font-semibold">{t.fullPaymentWarningTitle}</span>
                    <span className="text-amber-700/90 dark:text-amber-200/80 hidden sm:inline">
                      {t.pendingHoldExpiryNote}
                    </span>
                  </div>
                )}

                <div className="border-t border-slate-200 dark:border-zinc-800 pt-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex-1 min-w-[200px]">
                    <span className="block text-[11px] text-slate-500 dark:text-zinc-400 mb-1.5">
                      {t.summaryChosenNumbers}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5 font-mono-tabular text-xs">
                      {qty === 0 ? (
                        <span className="text-slate-500 dark:text-zinc-400">
                          {t.noneSelected}
                        </span>
                      ) : (
                        selectedTickets.map((ticketNum) => {
                          return (
                            <span
                              key={ticketNum}
                              className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 font-semibold text-emerald-700 dark:text-emerald-300"
                            >
                              <span>#{ticketNum}</span>
                              <button
                                type="button"
                                onClick={() => handleRemoveTicket(ticketNum)}
                                aria-label={`Remove ${ticketNum}`}
                                className="hover:text-red-500 cursor-pointer leading-none ml-0.5"
                              >
                                ×
                              </button>
                            </span>
                          );
                        })
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right mr-1">
                      <span className="block text-[10px] text-slate-500 dark:text-zinc-400">
                        {t.holdLabel}
                      </span>
                      <span className="font-mono-tabular text-xs font-semibold text-amber-600 dark:text-amber-400">
                        {formatReservation(reservationSeconds)}
                      </span>
                    </div>
                    {qty > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowTicketPicker((v) => !v)}
                        className="rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-[#11151B] px-3 py-2 text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:border-emerald-500 cursor-pointer"
                      >
                        {showTicketPicker ? t.hideTicketGrid : t.pickOrEditTickets}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Inline Ticket Number Picker (0001–2000) */}
              {(showTicketPicker || qty === 0) && (
                <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-[#090B0E] p-4 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center justify-between sm:justify-start gap-2.5">
                      <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                        {t.quantityLabel}
                      </span>
                      <div className="inline-flex items-center rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-[#11151B] overflow-hidden">
                        <button
                          type="button"
                          onClick={() => handleAdjustQty(-1)}
                          disabled={targetQty <= 0}
                          aria-label={t.decreaseQty}
                          className="flex h-11 w-11 items-center justify-center text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-40 transition-colors cursor-pointer"
                        >
                          <Minus className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <span
                          data-testid="ticket-qty-value"
                          className="min-w-[2.5rem] text-center font-mono-tabular text-sm font-bold text-slate-900 dark:text-white"
                        >
                          {targetQty}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleAdjustQty(1)}
                          disabled={targetQty >= maxAllowedQty}
                          aria-label={t.increaseQty}
                          className="flex h-11 w-11 items-center justify-center text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-40 transition-colors cursor-pointer"
                        >
                          <Plus className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleQuickPick()}
                        className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 min-h-[44px] px-4 py-2 text-xs sm:text-sm font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Dices className="h-4 w-4" aria-hidden="true" />
                        <span>{lang === 'am' ? 'ዘፈቀደ አንድ ትኬት ምረጥ' : lang === 'om' ? 'Tikeetii Saffisaa/Shuffle' : 'Shuffle / Quick Pick'}</span>
                      </button>

                      <div className="inline-flex rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#11151B] p-0.5 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setGridFilter('all');
                            setGridPage(1);
                          }}
                          className={`rounded-md px-2.5 py-2 font-medium transition-colors cursor-pointer ${
                            gridFilter === 'all'
                              ? 'bg-slate-900 text-white dark:bg-zinc-800 dark:text-white'
                              : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {t.filterAllTickets}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setGridFilter('available');
                            setGridPage(1);
                          }}
                          className={`rounded-md px-2.5 py-2 font-medium transition-colors cursor-pointer ${
                            gridFilter === 'available'
                              ? 'bg-emerald-600 text-white'
                              : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {t.filterAvailableOnly}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Quick-Pick Bundle Buttons + Exact Number / Ending-Digit Filter */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-medium text-slate-500 dark:text-zinc-400 mr-1">
                        {t.quickBundleLabel}:
                      </span>
                      {[
                        { count: 1, label: t.bundle1 },
                        { count: 3, label: t.bundle3 },
                        { count: 5, label: t.bundle5 },
                        { count: 10, label: t.bundle10 },
                      ].map((b) => (
                        <button
                          key={b.count}
                          type="button"
                          disabled={remainingParticipantSlots < b.count}
                          onClick={() => handleQuickPick(b.count)}
                          className="rounded-md border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-600 hover:text-white disabled:opacity-40 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 transition-colors cursor-pointer"
                        >
                          {b.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative">
                        <Search
                          className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400 dark:text-zinc-500"
                          aria-hidden="true"
                        />
                        <input
                          type="text"
                          value={ticketSearchInput}
                          onChange={(e) => {
                            setTicketSearchInput(e.target.value.replace(/[^0-9]/g, '').slice(0, 4));
                            setGridPage(1);
                          }}
                          placeholder={t.digitFilterPlaceholder}
                          aria-label={t.digitFilterLabel}
                          className="w-36 rounded-md border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#11151B] pl-8 pr-2 py-1.5 font-mono-tabular text-xs text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                        />
                      </div>
                      <select
                        value={endingDigitFilter}
                        onChange={(e) => {
                          setEndingDigitFilter(e.target.value);
                          setGridPage(1);
                        }}
                        aria-label={t.digitFilterLabel}
                        className="rounded-md border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#11151B] px-2.5 py-1.5 text-xs text-slate-800 dark:text-zinc-200 focus:border-emerald-500 focus:outline-none cursor-pointer"
                      >
                        <option value="">{t.suffixFilterAll}</option>
                        {['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                          <option key={d} value={d}>
                            {t.suffixEndingIn} {d}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* 4-State Ticket Status Legend */}
                  <div
                    className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] p-2.5 text-xs"
                    aria-label="Ticket grid legend"
                  >
                    <div className="flex items-center gap-2 font-medium text-slate-700 dark:text-zinc-300">
                      <span className="inline-flex h-5 w-5 items-center justify-center rounded border border-zinc-500 bg-transparent">
                        <Ticket className="h-3 w-3" aria-hidden="true" />
                      </span>
                      <span>{t.legendAvailable}</span>
                    </div>
                    <div className="flex items-center gap-2 font-medium text-amber-700 dark:text-amber-300">
                      <span className="inline-flex h-5 w-5 items-center justify-center rounded border border-emerald-500 bg-emerald-600 text-white">
                        <Check className="h-3 w-3" aria-hidden="true" />
                      </span>
                      <span>{t.legendSelected}</span>
                    </div>
                    <div className="flex items-center gap-2 font-medium text-amber-700 dark:text-amber-300">
                      <span className="inline-flex h-5 w-5 items-center justify-center rounded border border-amber-500/60 bg-amber-500/15 text-amber-600 dark:text-amber-400">
                        <Clock className="h-3 w-3" aria-hidden="true" />
                      </span>
                      <span>{t.legendPending}</span>
                    </div>
                    <div className="flex items-center gap-2 font-medium text-red-700 dark:text-red-300">
                      <span className="inline-flex h-5 w-5 items-center justify-center rounded border border-red-600/70 bg-red-600/15 text-red-700 dark:text-red-300">
                        <Ban className="h-3 w-3" aria-hidden="true" />
                      </span>
                      <span>{t.legendSold}</span>
                    </div>
                  </div>

                  {/* 400-Ticket Range Quick Navigation (0001–2000) */}
                  {ticketCatalog.length > GRID_PAGE_SIZE && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-medium text-slate-500 dark:text-zinc-400 mr-1">
                        {t.ticketRangeLabel}:
                      </span>
                      {Array.from(
                        { length: Math.ceil(Math.min(ticketCatalog.length, TICKET_GRID_MAX) / 400) },
                        (_, idx) => {
                          const rStart = idx * 400 + 1;
                          const rEnd = Math.min(ticketCatalog.length, (idx + 1) * 400);
                          const firstShown = pagedGridItems[0]?.index ?? 1;
                          const isActive = firstShown >= rStart && firstShown <= rEnd;
                          return (
                            <button
                              key={rStart}
                              type="button"
                              onClick={() => {
                                const targetIdx = filteredGridItems.findIndex(
                                  (it) => it.index >= rStart
                                );
                                if (targetIdx >= 0) {
                                  setGridPage(Math.floor(targetIdx / GRID_PAGE_SIZE) + 1);
                                } else {
                                  setGridFilter('all');
                                  setGridPage(Math.floor((rStart - 1) / GRID_PAGE_SIZE) + 1);
                                }
                              }}
                              className={`rounded-md border px-2 py-1 font-mono-tabular text-[11px] font-semibold transition-colors cursor-pointer ${
                                isActive
                                  ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : 'border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#11151B] text-slate-600 dark:text-zinc-400 hover:border-emerald-500 hover:text-slate-900 dark:hover:text-white'
                              }`}
                            >
                              {formatTicketNumber3(rStart)}–{formatTicketNumber3(rEnd)}
                            </button>
                          );
                        }
                      )}
                    </div>
                  )}

                  {/* Interactive Numbered Ticket Grid (0001–2000) */}
                  {pagedGridItems.length === 0 ? (
                    <div className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#11151B] p-6 text-center text-xs text-slate-500 dark:text-zinc-400">
                      {t.noTicketsMatchFilter}
                    </div>
                  ) : (
                  <div className="grid grid-cols-4 sm:grid-cols-5 md:grid-cols-8 xl:grid-cols-12 gap-2 sm:gap-2.5 max-h-56 overflow-y-auto pr-1">
                    {pagedGridItems.map((item) => {
                      const isSelected = item.status === 'selected';
                      const isPending = item.status === 'pending';
                      const isSold = item.status === 'sold';
                      const isBlocked = isPending || isSold;

                      const tileClasses = isSelected
                        ? 'border-emerald-500 bg-emerald-600 text-white shadow-sm cursor-pointer'
                        : isPending
                        ? 'border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300 opacity-85 cursor-not-allowed'
                        : isSold
                        ? 'border-red-600/60 bg-red-600/10 text-red-700 dark:text-red-300 opacity-75 cursor-not-allowed'
                        : 'border-zinc-600 bg-zinc-800/80 text-zinc-200 hover:border-zinc-500 hover:bg-zinc-800 cursor-pointer';

                      const statusTag = isSelected
                        ? t.statusSelectedTag
                        : isPending
                        ? t.statusPendingTag
                        : isSold
                        ? t.statusSoldTag
                        : t.statusAvailableTag;

                      return (
                        <button
                          key={item.ticketNumber}
                          type="button"
                          data-ticket-number={item.ticketNumber}
                          data-status={item.status}
                          disabled={isBlocked}
                          aria-disabled={isBlocked}
                          aria-pressed={isSelected}
                          onClick={() => handleToggleGridTicket(item)}
                          title={
                            isPending
                              ? t.pendingTicketErr
                              : isSold
                              ? t.soldTicketErr
                              : `#${item.ticketNumber}`
                          }
                          className={`min-h-[42px] sm:min-h-[52px] rounded-lg border px-1.5 sm:px-2.5 py-2 text-left transition-colors flex items-center justify-between gap-1.5 ${tileClasses}`}
                        >
                          <span
                            className={`font-mono-tabular text-sm font-bold ${
                              isSold ? 'line-through' : ''
                            }`}
                          >
                            {item.ticketNumber}
                          </span>
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide shrink-0">
                            {isSelected ? (
                              <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
                            ) : isPending ? (
                              <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                            ) : isSold ? (
                              <Ban className="h-3 w-3 shrink-0" aria-hidden="true" />
                            ) : null}
                            <span>{statusTag}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  )}

                  {/* Pagination Bar */}
                  <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                    <button
                      type="button"
                      disabled={safeGridPage <= 1}
                      onClick={() => setGridPage((p) => Math.max(1, p - 1))}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#11151B] px-3 py-1.5 font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t.prevPage}</span>
                    </button>
                    <span className="font-mono-tabular text-slate-600 dark:text-zinc-400">
                      {t.pageLabel} {safeGridPage} {t.ofLabel} {totalGridPages}
                      {pagedGridItems.length > 0
                        ? ` · ${pagedGridItems[0].ticketNumber}–${pagedGridItems[pagedGridItems.length - 1].ticketNumber}`
                        : ''}
                    </span>
                    <button
                      type="button"
                      disabled={safeGridPage >= totalGridPages}
                      onClick={() => setGridPage((p) => Math.min(totalGridPages, p + 1))}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-zinc-700 bg-white dark:bg-[#11151B] px-3 py-1.5 font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                    >
                      <span>{t.nextPage}</span>
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}

              {/* Buyer Details Fields */}
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 shrink-0">
                      <Smartphone className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      {t.buyerDetailsTitle}
                    </h3>
                  </div>
                  {customerSession && (
                    <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{TRANSLATIONS[lang].customerAuth.autoFilledHint}</span>
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="checkout-participant-name"
                      className="block text-sm font-medium text-slate-700 dark:text-zinc-300 mb-1.5"
                    >
                      {t.fullNameLabel}
                    </label>
                    <input
                      id="checkout-participant-name"
                      type="text"
                      required
                      minLength={2}
                      maxLength={120}
                      value={participantName}
                      onChange={(e) => {
                        setParticipantName(e.target.value);
                        setErrorMsg('');
                      }}
                      placeholder={t.fullNameInputPlaceholder}
                      className="w-full rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-[#090B0E] px-4 py-3 text-sm text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label
                        htmlFor="ethio-phone"
                        className="block text-sm font-medium text-slate-700 dark:text-zinc-300"
                      >
                        {t.mobileLabel}
                      </label>
                      {canUseTelegramContact && (
                        <button
                          type="button"
                          onClick={handleShareTelegramPhone}
                          className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          {t.sharePhoneBtn}
                        </button>
                      )}
                    </div>
                    <input
                      id="ethio-phone"
                      type="tel"
                      required
                      readOnly={Boolean(customerSession)}
                      value={phoneInput}
                      onChange={(e) => {
                        if (customerSession) return;
                        setPhoneInput(e.target.value);
                        setErrorMsg('');
                      }}
                      placeholder={t.phoneInputPlaceholder}
                      className={`w-full rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-[#090B0E] px-4 py-3 font-mono-tabular text-sm text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none ${
                        customerSession ? 'opacity-80 cursor-not-allowed' : ''
                      }`}
                    />
                    {customerSession && (
                      <p className="mt-1 text-[11px] text-slate-500 dark:text-zinc-400">
                        {TRANSLATIONS[lang].customerAuth.accountPhoneLockedHint}
                      </p>
                    )}
                    {telegramNotice && (
                      <p className="mt-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                        {telegramNotice}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="checkout-country"
                      className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-zinc-300"
                    >
                      {TRANSLATIONS[lang].customerAuth.countryLabel}
                    </label>
                    <input
                      id="checkout-country"
                      type="text"
                      required
                      maxLength={80}
                      autoComplete="country-name"
                      list="checkout-country-options"
                      value={country}
                      onChange={(e) => {
                        setCountry(e.target.value);
                        setErrorMsg('');
                      }}
                      placeholder={TRANSLATIONS[lang].customerAuth.countryPlaceholder}
                      className="w-full rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-zinc-700 dark:bg-[#090B0E] dark:text-white"
                    />
                    <datalist id="checkout-country-options">
                      {COMMON_COUNTRIES.map((countryOption) => (
                        <option key={countryOption} value={countryOption} />
                      ))}
                    </datalist>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading || qty === 0}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 min-h-[48px] px-5 py-3 text-sm font-semibold text-white transition-colors cursor-pointer"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>{t.registering}</span>
                  </>
                ) : (
                  <>
                    <span>{TRANSLATIONS[lang].lotteryPage.proceedToPayment}</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </>
                )}
              </button>
            </form>
          )}

          {step === 'payment' && (
            <form onSubmit={handleSubmitPaymentProof} className="space-y-5">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 shrink-0">
                  <Building2 className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                    {t.paymentProofTitle}
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-zinc-400">
                    {t.paymentProofDesc}
                  </p>
                </div>
              </div>

              {/* Order Payable Breakdown Banner */}
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-50 dark:bg-emerald-950/25 px-4 py-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-slate-700 dark:text-zinc-300">
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {effectiveLottery.name}
                    </span>{' '}
                    · {qty} {t.summaryTicketsCount.toLowerCase()} (
                    <span className="font-mono-tabular">
                      {chosenNumberIndices.join(', ')}
                    </span>
                    )
                  </div>
                  <div className="text-right">
                    <span className="block text-[10px] uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                      {t.exactTotalDueLabel}
                    </span>
                    <span className="font-mono-tabular text-base font-bold text-emerald-700 dark:text-emerald-300">
                      {formatCurrency(totalPayable, lang)}
                    </span>
                  </div>
                </div>
                <div className="border-t border-emerald-500/20 pt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-tabular text-slate-600 dark:text-zinc-300">
                  <span>
                    {t.baseSubtotalLabel}: <strong>{formatCurrency(subtotal, lang)}</strong>
                  </span>
                  <span>
                    {t.fixedServiceFeeLabel} ({perTicketFee} {t.serviceFeeRateNote}):{' '}
                    <strong className="text-amber-700 dark:text-amber-300">
                      +{formatCurrency(serviceFee, lang)}
                    </strong>
                  </span>
                </div>
              </div>

              {/* Receiving Payment Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-[#090B0E] p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                      {t.telebirrReceiveTitle}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyAccount('telebirr', receivingAccounts.telebirr.phone)
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-[#11151B] px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:border-emerald-500 cursor-pointer"
                    >
                      {copiedField === 'telebirr' ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
                          <span>{t.copiedBtn}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{t.copyBtn}</span>
                        </>
                      )}
                    </button>
                  </div>
                  <div>
                    <span className="block text-[11px] text-slate-500 dark:text-zinc-400">
                      {t.mobileLabel}
                    </span>
                    <span className="font-mono-tabular text-base font-bold text-slate-900 dark:text-white">
                      {receivingAccounts.telebirr.phone}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] text-slate-500 dark:text-zinc-400">
                      {t.recipientNameLabel}
                    </span>
                    <span className="text-xs font-semibold text-slate-800 dark:text-zinc-200">
                      {receivingAccounts.telebirr.recipientName}
                    </span>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-[#090B0E] p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-400">
                      {t.cbeReceiveTitle}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyAccount('cbe', receivingAccounts.cbe.accountNumber)
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-[#11151B] px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:border-emerald-500 cursor-pointer"
                    >
                      {copiedField === 'cbe' ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
                          <span>{t.copiedBtn}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{t.copyBtn}</span>
                        </>
                      )}
                    </button>
                  </div>
                  <div>
                    <span className="block text-[11px] text-slate-500 dark:text-zinc-400">
                      {t.accountNumberLabel}
                    </span>
                    <span className="font-mono-tabular text-base font-bold text-slate-900 dark:text-white">
                      {receivingAccounts.cbe.accountNumber}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[11px] text-slate-500 dark:text-zinc-400">
                      {t.recipientNameLabel}
                    </span>
                    <span className="text-xs font-semibold text-slate-800 dark:text-zinc-200">
                      {receivingAccounts.cbe.recipientName}
                    </span>
                  </div>
                </div>
              </div>

              {/* Proof of Payment Drag & Drop / File Upload */}
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-zinc-300 mb-1.5">
                  {t.proofOfPaymentLabel}
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    validateAndAttachReceipt(file);
                    e.target.value = '';
                  }}
                />

                {!receiptFile ? (
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => fileInputRef.current?.click()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        fileInputRef.current?.click();
                      }
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragOver(true);
                    }}
                    onDragLeave={() => setIsDragOver(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDragOver(false);
                      const dropped = e.dataTransfer.files?.[0];
                      validateAndAttachReceipt(dropped);
                    }}
                    className={`rounded-xl border-2 border-dashed p-6 text-center transition-colors cursor-pointer ${
                      isDragOver
                        ? 'border-emerald-500 bg-emerald-500/10'
                        : 'border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-[#090B0E] hover:border-emerald-500'
                    }`}
                  >
                    <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 mb-3">
                      <Upload className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                      {t.uploadReceiptCta}
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
                      {t.uploadReceiptHint}
                    </p>
                  </div>
                ) : (
                  <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-3.5 flex items-center gap-3.5">
                    {receiptPreviewUrl ? (
                      <img
                        src={receiptPreviewUrl}
                        alt={receiptFile.name}
                        className="h-16 w-16 rounded-lg object-cover border border-slate-200 dark:border-zinc-700 shrink-0"
                      />
                    ) : (
                      <div className="flex h-16 w-16 items-center justify-center rounded-lg bg-slate-200 dark:bg-zinc-800 shrink-0">
                        <ImageIcon className="h-6 w-6 text-slate-500" aria-hidden="true" />
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {receiptFile.name}
                      </p>
                      <p className="font-mono-tabular text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                        {formatFileSize(receiptFile.size)}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-[#11151B] px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:border-emerald-500 cursor-pointer"
                        >
                          {t.changeReceiptBtn}
                        </button>
                        <button
                          type="button"
                          onClick={() => setReceiptFile(null)}
                          className="inline-flex items-center gap-1 rounded-md border border-red-300 dark:border-red-900/60 px-2.5 py-1 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                          <span>{t.clearReceiptBtn}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Full Payment + Service Fee Approval Warning */}
              <div
                role="note"
                className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-300"
              >
                <AlertTriangle
                  className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-semibold">{t.fullPaymentWarningTitle}</p>
                  <p className="mt-0.5 text-amber-700/90 dark:text-amber-200/80">
                    {t.fullPaymentWarningDesc}
                  </p>
                </div>
              </div>

              {/* Payment Channel & Required Transaction Reference */}
              <div className="space-y-4">
                <div>
                  <span className="block text-sm font-medium text-slate-700 dark:text-zinc-300 mb-1.5">
                    {t.paymentChannelLabel}
                  </span>
                  <div className="grid grid-cols-2 gap-2.5">
                    {(['Telebirr', 'CBE'] as const).map((channel) => {
                      const active = paymentChannel === channel;
                      return (
                        <button
                          key={channel}
                          type="button"
                          onClick={() => setPaymentChannel(channel)}
                          className={`rounded-lg border px-3.5 py-2.5 text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                            active
                              ? 'border-emerald-500 bg-emerald-600 text-white'
                              : 'border-slate-300 dark:border-zinc-700 bg-white dark:bg-[#090B0E] text-slate-700 dark:text-zinc-200 hover:border-emerald-500'
                          }`}
                        >
                          {channel === 'Telebirr' ? t.channelTelebirr : t.channelCbe}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="transaction-ref-input"
                      className="block text-sm font-medium text-slate-700 dark:text-zinc-300 mb-1.5"
                    >
                      {t.transactionRefLabel}
                    </label>
                    <input
                      id="transaction-ref-input"
                      type="text"
                      required
                      minLength={3}
                      maxLength={64}
                      value={transactionRef}
                      onChange={(e) => {
                        setTransactionRef(e.target.value);
                        setErrorMsg('');
                      }}
                      placeholder={t.transactionRefPlaceholder}
                      className="w-full rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-[#090B0E] px-4 py-3 font-mono-tabular text-sm text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                    />
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-zinc-400">
                      {t.transactionRefHint}
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="sender-account-input"
                      className="block text-sm font-medium text-slate-700 dark:text-zinc-300 mb-1.5"
                    >
                      {t.senderAccountLabel}
                    </label>
                    <input
                      id="sender-account-input"
                      type="text"
                      maxLength={64}
                      value={senderAccountNumber}
                      onChange={(e) => setSenderAccountNumber(e.target.value)}
                      placeholder={t.senderAccountPlaceholder}
                      className="w-full rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-[#090B0E] px-4 py-3 font-mono-tabular text-sm text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                    />
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-zinc-400">
                      {t.senderAccountReminder}
                    </p>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="agent-code-input"
                    className="block text-sm font-medium text-slate-700 dark:text-zinc-300 mb-1.5"
                  >
                    {t.agentCodeLabel}
                  </label>
                  <input
                    id="agent-code-input"
                    type="text"
                    maxLength={40}
                    value={agentCode}
                    onChange={(e) => setAgentCode(e.target.value)}
                    placeholder={t.agentCodePlaceholder}
                    className="w-full rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-[#090B0E] px-4 py-2.5 font-mono-tabular text-sm text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
                <Lock className="h-3.5 w-3.5 text-emerald-500 shrink-0" aria-hidden="true" />
                <span>{t.securedNote}</span>
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setStep('details');
                  }}
                  disabled={isLoading}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 min-h-[48px] px-4 py-3 text-sm font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  <span>{t.backBtn}</span>
                </button>
                <button
                  type="submit"
                  disabled={isLoading}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-70 min-h-[48px] px-5 py-3 text-sm font-semibold text-white transition-colors cursor-pointer"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>{t.submittingOrderReceipt}</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                      <span>{t.continueNextBtn}</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

          {step === 'confirmed' && confirmedRecord && (
            <div className="space-y-5 text-center py-2">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400">
                <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
              </div>

              <div>
                <div className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs font-semibold text-amber-700 dark:text-amber-300 mb-2">
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.pendingApprovalBadge}</span>
                </div>
                <h3 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                  {t.pendingApprovalTitle}
                </h3>
                <p className="mt-1.5 text-sm text-slate-600 dark:text-zinc-400 max-w-md mx-auto">
                  {t.pendingApprovalDesc}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-[#090B0E] p-5 text-left space-y-2.5 text-sm">
                <div className="flex justify-between gap-4">
                  <span className="text-slate-500 dark:text-zinc-400">{t.participantLabel}</span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {confirmedRecord.participantName}
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-slate-500 dark:text-zinc-400">{t.orderRef}</span>
                  <span className="font-mono-tabular font-semibold text-slate-900 dark:text-white">
                    {confirmedRecord.id}
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-slate-500 dark:text-zinc-400">{t.vehicleRaffle}</span>
                  <span className="font-medium text-slate-900 dark:text-white">
                    {confirmedRecord.carName}
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-slate-500 dark:text-zinc-400">
                    {t.confirmedTickets}
                  </span>
                  <span className="font-mono-tabular font-semibold text-right text-amber-600 dark:text-amber-400">
                    {confirmedRecord.ticketNumbers.map(formatCombinationBracket).join(', ')}
                  </span>
                </div>
                {confirmedRecord.senderAccountNumber && (
                  <div className="flex justify-between gap-4">
                    <span className="text-slate-500 dark:text-zinc-400">
                      {t.senderAccountSummaryLabel}
                    </span>
                    <span className="font-mono-tabular text-slate-900 dark:text-white">
                      {confirmedRecord.senderAccountNumber}
                    </span>
                  </div>
                )}
                {confirmedRecord.receiptUrl && (
                  <div className="flex items-center justify-between gap-4 pt-1">
                    <span className="text-slate-500 dark:text-zinc-400">
                      {t.uploadedReceiptLabel}
                    </span>
                    <a
                      href={confirmedRecord.receiptUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 font-mono-tabular text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                    >
                      <img
                        src={confirmedRecord.receiptUrl}
                        alt={confirmedRecord.receiptFilename || 'Payment receipt'}
                        className="h-9 w-9 rounded object-cover border border-slate-300 dark:border-zinc-700"
                      />
                      <span className="truncate max-w-[160px]">
                        {confirmedRecord.receiptFilename || t.uploadedReceiptLabel}
                      </span>
                    </a>
                  </div>
                )}
                <div className="flex justify-between pt-2 border-t border-slate-200 dark:border-zinc-800">
                  <span className="font-medium text-slate-700 dark:text-zinc-300">
                    {t.totalPayable}
                  </span>
                  <span className="font-mono-tabular font-bold text-slate-900 dark:text-white">
                    {formatCurrency(confirmedRecord.totalPaidEtb, lang)}
                  </span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenDashboard();
                  }}
                  className="flex-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 min-h-[48px] px-5 py-3 text-sm font-semibold text-white transition-colors cursor-pointer"
                >
                  {t.viewDashboard}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-slate-300 dark:border-zinc-700 min-h-[48px] px-5 py-3 text-sm font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                >
                  {t.backLotteries}
                </button>
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onRouteToTelebirr(confirmedRecord);
                  }}
                  className="text-xs font-medium text-slate-500 dark:text-zinc-400 hover:text-emerald-600 dark:hover:text-emerald-400 hover:underline cursor-pointer"
                >
                  {t.openTelebirrCheckoutBtn} →
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
