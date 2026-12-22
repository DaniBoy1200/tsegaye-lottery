import heroBannerImage from '../assets/images/hero_luxury_land_cruiser_1795673878564.jpg';

export const MAX_PARTICIPANTS_PER_LOTTERY = 2000;
export const TICKET_GRID_MAX = 2000;
export const MIN_PICK_DIGIT = 0;
export const MAX_PICK_DIGIT = 9;
const SERVICE_FEE_PER_TICKET_ETB = 0;
const PENDING_ORDER_TTL_MS = 15 * 60 * 1000;
export const DEFAULT_LOTTERY_TERMS =
  'Participation is limited to eligible members, and only tickets with payments confirmed by the operator are included in the draw. Telebirr and bank transfer payments remain pending until the receipt or reference is verified; unconfirmed, duplicate, or rejected payments are not eligible. Each ticket has a number from 0001 to 2000, and winners are selected through the published transparent random draw from confirmed tickets. Draw records are retained for audit. Winners are contacted using their registered details and must complete identity and eligibility verification before handover. Vehicle or prize handover and ownership transfer are arranged with the winner after verification.';

export const HERO_BANNER_IMAGE = heroBannerImage;

export type PaymentChannel = 'Telebirr' | 'CBE' | 'Cash / In-Person';
export type PrizeClaimStatus = 'Assigned' | 'Verification Pending' | 'Handed Over';
export type OperatorApplicationStatus = 'pending' | 'approved' | 'rejected' | 'suspended';

export interface CarLottery {
  id: string;
  name: string;
  trim: string;
  category: string;
  carModelYear?: string;
  startingTicketNumber?: string;
  marketValueDisplay?: string;
  image: string;
  marketValueEtb: number;
  ticketPriceEtb: number;
  serviceFeeEtb?: number;
  permitNumber?: string;
  inspectionLocation?: string;
  requireFullSoldBeforeDraw?: boolean;
  totalTickets: number;
  ticketsSold: number;
  drawDateIso: string;
  drawDateDisplay: string;
  specs: string;
  terms?: string;
  location: string;
  operatorEmail: string;
  status: 'active' | 'paused' | 'drawn';
}

export interface PurchasedTicketRecord {
  id: string;
  userId?: string;
  lotteryId: string;
  operatorEmail: string;
  participantName: string;
  carName: string;
  drawDateDisplay: string;
  ticketNumbers: string[];
  ticketIds: string[];
  ticketPriceEtb: number;
  serviceFeeEtb: number;
  totalPaidEtb: number;
  phoneNumber: string;
  maskedPhone: string;
  prepayId: string;
  telebirrRef: string;
  transactionRef?: string;
  paymentChannel?: PaymentChannel;
  agentCode?: string;
  rejectionReason?: string;
  receiptSha256?: string;
  duplicateReceiptImage?: boolean;
  duplicateReceiptOrderIds?: string[];
  purchasedAtMs?: number;
  expiresAtIso?: string;
  approvedAt?: string;
  cancelledAt?: string;
  cancelledFromStatus?: string;
  cancellationReason?: string;
  backendCancellationSynced?: boolean;
  checkoutUrl: string;
  sandboxMode: boolean;
  senderAccountNumber?: string;
  receiptUrl?: string;
  receiptFilename?: string;
  receiptMimeType?: string;
  receiptSizeBytes?: number;
  ticketIndexNumbers?: string[];
  purchasedAt: string;
  paidAt?: string;
  paymentStatus: 'PENDING' | 'PAID' | 'FAILED' | 'CANCELLED';
  status:
    | 'PENDING'
    | 'PAID'
    | 'FAILED'
    | 'Confirmed'
    | 'Draw Scheduled'
    | 'Winner'
    | 'Closed'
    | 'CANCELLED';
  country?: string;
}

export interface SmsReceiptRecord {
  id: string;
  orderId: string;
  lotteryId: string;
  carName: string;
  participantName: string;
  phoneNumber: string;
  maskedPhone: string;
  ticketIds: string[];
  combinations: string[];
  telebirrRef: string;
  amountPaidEtb: number;
  message: string;
  provider: string;
  status: string;
  sentAt: string;
}

export interface RecentWinner {
  id: string;
  maskedName: string;
  participantName?: string;
  initials: string;
  city: string;
  country?: string;
  carWon: string;
  location?: string;
  prizeTier?: string;
  prizeTierAm?: string;
  prizeTitle?: string;
  prizeTitleAm?: string;
  ticketNumber: string;
  winningTicketId?: string;
  maskedPhone?: string;
  drawDate: string;
  prizeValueEtb: number;
  auditRef: string;
}

export interface AuditRecord {
  drawId: string;
  vehicle: string;
  drawDate: string;
  totalPool: number;
  winningTicket: string;
  winningTicketId?: string;
  maskedPhone?: string;
  verificationHash: string;
  prizeTier?: string;
  observer: string;
  drawTimestamp?: string;
  actorEmail?: string;
  lockedParticipantCount?: number;
}

export interface OfficialLiveDrawState {
  drawId: string;
  lotteryId: string;
  vehicle: string;
  drawDate: string;
  round1Sequence: [number, number, number, number];
  round2Sequence: [number, number, number, number];
  round3Sequence: [number, number, number, number];
  winningCombination: string;
  winningTicketId: string;
  participantName: string;
  maskedPhone: string;
  verificationHash?: string;
  drawTimestamp?: string;
  lockedParticipantCount?: number;
  actorEmail?: string;
  observer?: string;
  winnerCity?: string;
  winnerImage?: string;
  country?: string;
  location?: string;
  prizeWinners?: OfficialPrizeWinner[];
  drawAttempts?: OfficialDrawAttempt[];
  drawType?: 'ONE_SPIN' | 'DIGIT_BY_DIGIT';
  officialDrawAvailable?: boolean;
}

export interface OfficialPrizeWinner {
  place: number;
  prizeTier: string;
  prizeTierAm: string;
  prizeTitle: string;
  prizeTitleAm: string;
  prizeValueEtb: number;
  ticketNumber: string;
  winningTicketId: string;
  participantName: string;
  maskedPhone: string;
  country: string;
  location?: string;
  sequence: [number, number, number, number];
}

export interface OfficialDrawAttempt {
  attemptNumber: number;
  place: number;
  prizeTier: string;
  prizeTierAm: string;
  sequence: [number, number, number, number];
  ticketNumber: string;
  outcomeStatus: 'UNREGISTERED_REDRAW' | 'REGISTERED_MATCH';
  redrawReason?: string;
  winningTicketId?: string;
  participantName?: string;
  maskedPhone?: string;
  country?: string;
  location?: string;
  timestampIso: string;
}

export interface PrizeRecord {
  prizeId: string;
  drawId: string;
  lotteryId: string;
  vehicle: string;
  prizeTier?: string;
  prizeTierAm?: string;
  prizeTitle?: string;
  prizeTitleAm?: string;
  prizeValueEtb: number;
  winningTicketId: string;
  winningCombination: string;
  ticketNumber?: string;
  participantName: string;
  country?: string;
  phoneNumber?: string;
  maskedPhone: string;
  awardedAt: string;
  claimStatus: PrizeClaimStatus;
}

export interface DrawRoundResultRecord {
  id: string;
  drawId: string;
  lotteryId: string;
  vehicle: string;
  roundNumber: number;
  attemptNumber?: number;
  prizeTier?: string;
  prizeTierAm?: string;
  sequence: [number, number, number, number];
  combination: string;
  displayCombination: string;
  outcomeStatus: 'UNREGISTERED_REDRAW' | 'REGISTERED_MATCH';
  winningTicketId?: string;
  participantName?: string;
  maskedPhone?: string;
  country?: string;
  redrawReason?: string;
  timestampIso: string;
  timestampDisplay: string;
  lockedParticipantCount?: number;
  actorEmail?: string;
  backupWinner?: boolean;
}

export interface VerifiedParticipantEntry {
  orderId: string;
  lotteryId: string;
  vehicle?: string;
  drawDateDisplay?: string;
  ticketId: string;
  combination: string;
  digits: [number, number, number, number];
  participantName: string;
  phoneNumber: string;
  maskedPhone: string;
  ticketNumber: string;
  maskedName: string;
  carName: string;
  country?: string;
  location?: string;
}

export interface CustomerProfile {
  id: string;
  phoneNumber: string;
  email?: string;
  compactPhone?: string;
  maskedPhone: string;
  participantName: string;
  name?: string;
  fullName?: string;
  phone?: string;
  location?: string;
  country?: string;
  verified?: boolean;
  registeredAt?: string;
  updatedAt?: string;
}

export interface CustomerPendingTicket {
  orderId: string;
  lotteryId: string;
  ticketNumber: string;
  displayTicket: string;
  ticketId?: string;
  carName: string;
  drawDateDisplay: string;
  paymentChannel?: PaymentChannel;
  telebirrRef: string;
  totalPaidEtb: number;
  participantName: string;
  maskedPhone: string;
  approvedAt?: string;
  paidAt?: string;
  purchasedAt?: string;
  expiresAtIso?: string;
  purchasedAtMs?: number;
}

export interface CustomerMessageRecord {
  id: string;
  type: 'ORDER_APPROVED' | 'ORDER_DECLINED';
  recipientPhone: string;
  participantName: string;
  lotteryId: string;
  carName: string;
  orderId: string;
  ticketNumbers: string[];
  totalPaidEtb?: number;
  title: string;
  body: string;
  reason?: string;
  createdAt: string;
  read: boolean;
}

export interface CustomerSessionState {
  authenticated: boolean;
  customer: CustomerProfile | null;
  orders: PurchasedTicketRecord[];
  pendingTickets: CustomerPendingTicket[];
  soldTickets: CustomerPendingTicket[];
  rejectedOrders: PurchasedTicketRecord[];
  messages: CustomerMessageRecord[];
  unreadMessageCount: number;
}

export interface OperatorSessionProfile {
  id: string;
  email: string;
  name?: string;
  companyName?: string;
  role?: 'admin' | 'operator';
  mustChangePassword?: boolean;
  status?: OperatorApplicationStatus;
}

export interface AdminUserRecord {
  uid: string;
  email: string;
  displayName?: string;
  label?: string;
  role?: string;
  createdAt?: string;
  disabled?: boolean;
}

export interface CompanyOperatorRecord {
  id?: string;
  uid: string;
  email: string;
  companyName?: string;
  displayName?: string;
  name: string;
  status?: string;
  operatorEmail?: string;
}

export interface ContactMessageRecord {
  id: string;
  name: string;
  fullName?: string;
  email?: string;
  phoneNumber?: string;
  phone?: string;
  subject?: string;
  message: string;
  status: 'new' | 'read' | 'resolved' | 'pending' | 'closed';
  createdAt: string;
}

export interface OperatorApplicationRecord {
  id: string;
  email: string;
  companyName?: string;
  contactName?: string;
  fullName?: string;
  phoneNumber?: string;
  permitNumber?: string;
  lastEmailStatus?: string;
  status: OperatorApplicationStatus;
  createdAt?: string;
  updatedAt?: string;
  mustChangePassword?: boolean;
}

export interface OperatorAuditLogEntry {
  id: string;
  action: string;
  actorEmail: string;
  actorRole: 'admin' | 'operator' | 'system';
  lotteryId?: string;
  orderId?: string;
  drawId?: string;
  summary: string;
  details?: string;
  createdAt: string;
}

export interface OperatorNotificationRecord {
  id: string;
  type: 'CUSTOMER_REGISTERED' | 'RECEIPT_SUBMITTED';
  title: string;
  message: string;
  participantName: string;
  phoneNumber: string;
  maskedPhone: string;
  lotteryId?: string;
  carName?: string;
  orderId?: string;
  ticketNumbers?: string[];
  totalPaidEtb?: number;
  transactionRef?: string;
  paymentChannel?: PaymentChannel;
  operatorEmail?: string;
  createdAt: string;
  read: boolean;
  resolved?: boolean;
}

export interface LotteryFinancialSummary {
  lotteryId: string;
  vehicleName: string;
  soldTickets: number;
  pendingTickets: number;
  availableTickets: number;
  totalTickets: number;
  telebirrApprovedEtb: number;
  cbeApprovedEtb: number;
  cashApprovedEtb: number;
  totalServiceFeesEtb: number;
  grandTotalRevenueEtb: number;
}

export interface LotteryTicketGridItem {
  index: number;
  ticketNumber: string;
  ticketId: string;
  combination: string;
  status: 'available' | 'selected' | 'pending' | 'sold';
}

export const ACTIVE_LOTTERIES: CarLottery[] = [
  {
    id: 'land-cruiser-2024',
    name: 'Toyota Land Cruiser 2024',
    trim: 'VXR 300 Series Twin-Turbo',
    category: 'Flagship SUV',
    image: '/src/assets/images/car_land_cruiser_2024_1795673879265.jpg',
    marketValueEtb: 28500000,
    ticketPriceEtb: 2000,
    serviceFeeEtb: 0,
    permitNumber: 'NLB-ET-2026-0104',
    inspectionLocation: 'Bole Showroom, Addis Ababa',
    requireFullSoldBeforeDraw: false,
    totalTickets: MAX_PARTICIPANTS_PER_LOTTERY,
    ticketsSold: 1842,
    drawDateIso: '2026-12-15T18:00:00+03:00',
    drawDateDisplay: 'Dec 15, 2026 · 6:00 PM EAT',
    specs: '3.5L V6 Twin-Turbo · Full-Time 4WD · Pearl Leather Interior',
    location: 'Bole Showroom, Addis Ababa',
    operatorEmail: 'danielaklilu35@gmail.com',
    status: 'active',
  },
  {
    id: 'hyundai-tucson-2024',
    name: 'Hyundai Tucson 2024',
    trim: 'Limited Hybrid AWD',
    category: 'Compact Hybrid',
    image: '/src/assets/images/car_hyundai_tucson_2024_1795673880237.jpg',
    marketValueEtb: 9600000,
    ticketPriceEtb: 2000,
    serviceFeeEtb: 0,
    permitNumber: 'NLB-ET-2026-0105',
    inspectionLocation: 'Kazanchis Hub, Addis Ababa',
    requireFullSoldBeforeDraw: false,
    totalTickets: MAX_PARTICIPANTS_PER_LOTTERY,
    ticketsSold: 2110,
    drawDateIso: '2026-12-08T18:00:00+03:00',
    drawDateDisplay: 'Dec 08, 2026 · 6:00 PM EAT',
    specs: '1.6L Turbo Hybrid · Panoramic Sunroof · SmartSense Safety',
    location: 'Kazanchis Hub, Addis Ababa',
    operatorEmail: 'danielaklilu35@gmail.com',
    status: 'active',
  },
  {
    id: 'mercedes-gle-2024',
    name: 'Mercedes-Benz GLE 2024',
    trim: 'GLE 450 4MATIC AMG Line',
    category: 'Executive SUV',
    image: '/src/assets/images/car_mercedes_gle_2024_1795673880580.jpg',
    marketValueEtb: 24000000,
    ticketPriceEtb: 2000,
    serviceFeeEtb: 0,
    permitNumber: 'NLB-ET-2026-0106',
    inspectionLocation: 'Bole Showroom, Addis Ababa',
    requireFullSoldBeforeDraw: false,
    totalTickets: MAX_PARTICIPANTS_PER_LOTTERY,
    ticketsSold: 1620,
    drawDateIso: '2026-12-22T18:00:00+03:00',
    drawDateDisplay: 'Dec 22, 2026 · 6:00 PM EAT',
    specs: '3.0L Inline-6 Mild Hybrid · MBUX Dual Display · Air Suspension',
    location: 'Bole Showroom, Addis Ababa',
    operatorEmail: 'danielaklilu35@gmail.com',
    status: 'active',
  },
  {
    id: 'bmw-x5-2024',
    name: 'BMW X5 2024',
    trim: 'xDrive40i M-Sport Package',
    category: 'Executive SUV',
    image: '/src/assets/images/car_bmw_x5_2024_1795673880526.jpg',
    marketValueEtb: 22800000,
    ticketPriceEtb: 2000,
    serviceFeeEtb: 0,
    permitNumber: 'NLB-ET-2026-0107',
    inspectionLocation: 'Old Airport Gallery, Addis Ababa',
    requireFullSoldBeforeDraw: false,
    totalTickets: MAX_PARTICIPANTS_PER_LOTTERY,
    ticketsSold: 1490,
    drawDateIso: '2026-12-29T18:00:00+03:00',
    drawDateDisplay: 'Dec 29, 2026 · 6:00 PM EAT',
    specs: '3.0L TwinPower Turbo · Live Cockpit Pro · Adaptive M Chassis',
    location: 'Old Airport Gallery, Addis Ababa',
    operatorEmail: 'danielaklilu35@gmail.com',
    status: 'active',
  },
];

export const INITIAL_USER_TICKETS: PurchasedTicketRecord[] = [];
export const RECENT_WINNERS: RecentWinner[] = [];
export const PUBLIC_AUDIT_LOG: AuditRecord[] = [];
export const SEEDED_PRIZES: PrizeRecord[] = [];
export const SEEDED_DRAW_RESULTS: DrawRoundResultRecord[] = [];
export const SEEDED_PARTICIPANT_ORDERS: PurchasedTicketRecord[] = [];
export const SEEDED_TAKEN_COMBINATIONS: Record<string, string[]> = {};

const ALL_DISTINCT_COMBINATIONS: Array<[number, number, number, number]> = [];
for (let a = MIN_PICK_DIGIT; a <= MAX_PICK_DIGIT; a++) {
  for (let b = MIN_PICK_DIGIT; b <= MAX_PICK_DIGIT; b++) {
    if (b === a) continue;
    for (let c = MIN_PICK_DIGIT; c <= MAX_PICK_DIGIT; c++) {
      if (c === a || c === b) continue;
      for (let d = MIN_PICK_DIGIT; d <= MAX_PICK_DIGIT; d++) {
        if (d !== a && d !== b && d !== c) {
          ALL_DISTINCT_COMBINATIONS.push([a, b, c, d]);
        }
      }
    }
  }
}

export function formatCombinationCanonical(
  digits: ReadonlyArray<number | string> | string
): string {
  const parsed = parseCombination(digits);
  return parsed ? parsed.join('-') : '';
}

export function formatCombinationBracket(raw: string): string {
  const ticketNumber = parseTicketNumber001To2000(raw);
  if (ticketNumber) return `#${ticketNumber}`;
  const parsed = parseCombination(raw);
  return parsed ? `[${parsed.join(' - ')}]` : raw;
}

export function parseCombination(
  raw: string | ReadonlyArray<number | string>
): [number, number, number, number] | null {
  const parts =
    typeof raw === 'string'
      ? raw
          .trim()
          .replace(/^\[|\]$/g, '')
          .split(/[\s,\-·•/]+/)
          .filter(Boolean)
      : Array.from(raw, String);
  if (parts.length !== 4) return null;
  const digits: number[] = [];
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const digit = Number(part);
    if (!Number.isInteger(digit) || digit < MIN_PICK_DIGIT || digit > MAX_PICK_DIGIT) {
      return null;
    }
    digits.push(digit);
  }
  if (new Set(digits).size !== 4) return null;
  return [digits[0], digits[1], digits[2], digits[3]];
}

export function formatTicketNumber3(index: number): string {
  const number = Math.max(1, Math.floor(Number(index) || 1));
  return String(number).padStart(4, '0');
}

export function parseTicketNumber001To2000(raw: unknown): string | null {
  const value = String(raw ?? '').trim().replace(/^#/, '');
  if (!/^\d{1,4}$/.test(value)) return null;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1 || number > TICKET_GRID_MAX) return null;
  return formatTicketNumber3(number);
}

export function ticketNumberToDistinctDigits(
  ticketNumber: string
): [number, number, number, number] {
  const parsedNumber = Number(String(ticketNumber).replace(/^#/, '')) || 1;
  const index = ((Math.max(1, parsedNumber) - 1) * 7 + 13) % ALL_DISTINCT_COMBINATIONS.length;
  return ALL_DISTINCT_COMBINATIONS[index];
}

export function sampleDistinctFourDigits(): [number, number, number, number] {
  const digits: number[] = [];
  while (digits.length < 4) {
    const digit = Math.floor(Math.random() * (MAX_PICK_DIGIT - MIN_PICK_DIGIT + 1));
    if (!digits.includes(digit)) digits.push(digit);
  }
  return [digits[0], digits[1], digits[2], digits[3]];
}

export function normalizePhoneKey(phone: string | undefined): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('251') && digits.length >= 12) return `+251${digits.slice(-9)}`;
  if (digits.startsWith('0') && digits.length === 10 && /^[79]/.test(digits[1])) {
    return `+251${digits.slice(1)}`;
  }
  if (digits.length === 9 && /^[79]/.test(digits)) return `+251${digits}`;
  return digits.length >= 7 ? digits : '';
}

export function maskPhoneNumber(phone: string): string {
  const key = normalizePhoneKey(phone);
  return key.startsWith('+251') && key.length === 13
    ? `+251 ${key.slice(4, 7)} *** ${key.slice(-3)}`
    : '+251 9** *** ***';
}

export function isPaidOrder(order: Pick<PurchasedTicketRecord, 'status'>): boolean {
  return ['PAID', 'Confirmed', 'Draw Scheduled', 'Winner'].includes(order.status);
}

export function isPendingOrder(
  order: Pick<PurchasedTicketRecord, 'status' | 'paymentStatus'>
): boolean {
  return order.status.toUpperCase() === 'PENDING' || order.paymentStatus === 'PENDING';
}

export function getLotteryServiceFee(lottery: Pick<CarLottery, 'serviceFeeEtb'> | null | undefined): number {
  return Math.max(0, Number(lottery?.serviceFeeEtb ?? SERVICE_FEE_PER_TICKET_ETB) || 0);
}

export function getTimeRemaining(targetIso: string): {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  expired: boolean;
} {
  const target = new Date(targetIso).getTime();
  const remaining = Number.isFinite(target) ? Math.max(0, target - Date.now()) : 0;
  return {
    days: Math.floor(remaining / 86_400_000),
    hours: Math.floor((remaining % 86_400_000) / 3_600_000),
    minutes: Math.floor((remaining % 3_600_000) / 60_000),
    seconds: Math.floor((remaining % 60_000) / 1000),
    expired: remaining === 0,
  };
}

export function formatPendingExpiryRemaining(
  expiresAtIso?: string,
  purchasedAtMs?: number
): { label: string; remainingMs: number; expired: boolean } {
  const expiry = expiresAtIso
    ? new Date(expiresAtIso).getTime()
    : purchasedAtMs
      ? purchasedAtMs + PENDING_ORDER_TTL_MS
      : 0;
  const remainingMs = Math.max(0, expiry - Date.now());
  if (!expiry || remainingMs === 0) {
    return { label: 'Expired', remainingMs: 0, expired: true };
  }
  const minutes = Math.floor(remainingMs / 60_000);
  const seconds = Math.floor((remainingMs % 60_000) / 1000);
  return {
    label: `${minutes}:${String(seconds).padStart(2, '0')}`,
    remainingMs,
    expired: false,
  };
}

export function parseMarketValueInput(value: string | number): number {
  const parsed = Number(String(value).replace(/[^\d.-]/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

function getTicketNumberForEntry(
  order: PurchasedTicketRecord,
  index: number
): string | null {
  const ticket = order.ticketNumbers[index];
  return parseTicketNumber001To2000(ticket) ?? parseTicketNumber001To2000(order.ticketIndexNumbers?.[index]);
}

export function collectTakenTicketNumberSet(
  orders: PurchasedTicketRecord[],
  lotteryId: string
): Set<string> {
  const result = new Set<string>();
  for (const order of orders) {
    if (order.lotteryId !== lotteryId || !isPaidOrder(order)) continue;
    order.ticketNumbers.forEach((_, index) => {
      const ticketNumber = getTicketNumberForEntry(order, index);
      if (ticketNumber) result.add(ticketNumber);
    });
  }
  return result;
}

export function collectPendingTicketNumberSet(
  orders: PurchasedTicketRecord[],
  lotteryId: string
): Set<string> {
  const result = new Set<string>();
  for (const order of orders) {
    if (order.lotteryId !== lotteryId || !isPendingOrder(order)) continue;
    order.ticketNumbers.forEach((_, index) => {
      const ticketNumber = getTicketNumberForEntry(order, index);
      if (ticketNumber) result.add(ticketNumber);
    });
  }
  return result;
}

export function collectTakenCombinationSet(
  orders: PurchasedTicketRecord[],
  lotteryId?: string
): Set<string> {
  const result = new Set<string>();
  for (const order of orders) {
    if (!isPaidOrder(order) || (lotteryId && order.lotteryId !== lotteryId)) continue;
    for (const ticket of order.ticketNumbers) {
      const ticketNumber = parseTicketNumber001To2000(ticket);
      const combination = ticketNumber
        ? ticketNumberToDistinctDigits(ticketNumber)
        : parseCombination(ticket);
      if (combination) result.add(formatCombinationCanonical(combination));
    }
  }
  return result;
}

export function collectPendingCombinationSet(
  orders: PurchasedTicketRecord[],
  lotteryId?: string
): Set<string> {
  const result = new Set<string>();
  for (const order of orders) {
    if (!isPendingOrder(order) || (lotteryId && order.lotteryId !== lotteryId)) continue;
    for (const ticket of order.ticketNumbers) {
      const ticketNumber = parseTicketNumber001To2000(ticket);
      const combination = ticketNumber
        ? ticketNumberToDistinctDigits(ticketNumber)
        : parseCombination(ticket);
      if (combination) result.add(formatCombinationCanonical(combination));
    }
  }
  return result;
}

export function collectGridOccupiedSet(
  lottery: CarLottery,
  orders: PurchasedTicketRecord[]
): Set<string> {
  const occupied = new Set<string>();
  for (const order of orders) {
    if (order.lotteryId !== lottery.id || (!isPaidOrder(order) && !isPendingOrder(order))) {
      continue;
    }
    for (const ticket of order.ticketNumbers) {
      const ticketNumber = parseTicketNumber001To2000(ticket);
      const combination = ticketNumber
        ? ticketNumberToDistinctDigits(ticketNumber)
        : parseCombination(ticket);
      if (combination) occupied.add(formatCombinationCanonical(combination));
    }
  }
  for (const ticketNumber of getGridSoldTicketNumberSet(
    lottery,
    collectTakenTicketNumberSet(orders, lottery.id),
    collectPendingTicketNumberSet(orders, lottery.id)
  )) {
    occupied.add(
      formatCombinationCanonical(ticketNumberToDistinctDigits(ticketNumber))
    );
  }
  return occupied;
}

function hashString32(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash;
}

function getGridSoldTicketNumberSet(
  lottery: CarLottery,
  realPaid: Set<string>,
  pending: Set<string>
): Set<string> {
  const cap = Math.min(
    Math.max(1, lottery.totalTickets || MAX_PARTICIPANTS_PER_LOTTERY),
    MAX_PARTICIPANTS_PER_LOTTERY
  );
  const gridTotal = Math.min(cap, TICKET_GRID_MAX);
  const soldTickets = Math.min(cap, Math.max(0, Number(lottery.ticketsSold || 0)));
  const remainingCap = Math.max(0, cap - soldTickets);
  const maxSoldInGrid = Math.max(0, gridTotal - Math.min(gridTotal, remainingCap));
  const scaledTarget = Math.min(
    maxSoldInGrid,
    Math.round((soldTickets / cap) * gridTotal)
  );
  const preSoldNeeded = Math.max(0, scaledTarget - realPaid.size);
  const sold = new Set(realPaid);
  if (preSoldNeeded === 0) return sold;

  const openPool: string[] = [];
  for (let number = 1; number <= gridTotal; number++) {
    const label = formatTicketNumber3(number);
    if (!realPaid.has(label) && !pending.has(label)) openPool.push(label);
  }
  if (openPool.length === 0) return sold;

  const count = Math.min(openPool.length, preSoldNeeded);
  const seed = hashString32(lottery.id || 'ethio-car') % openPool.length;
  for (let index = 0; index < openPool.length; index++) {
    if (
      Math.floor(((index + 1) * count) / openPool.length) >
      Math.floor((index * count) / openPool.length)
    ) {
      sold.add(openPool[(seed + index) % openPool.length]);
    }
  }
  return sold;
}

export function buildLotteryTicketGrid(params: {
  lottery: CarLottery;
  takenTicketNumbers: string[];
  pendingTicketNumbers: string[];
  selectedTickets: string[];
}): LotteryTicketGridItem[] {
  const { lottery, takenTicketNumbers, pendingTicketNumbers, selectedTickets } = params;
  const count = Math.min(
    Math.max(0, Math.floor(lottery.totalTickets || MAX_PARTICIPANTS_PER_LOTTERY)),
    TICKET_GRID_MAX
  );
  const normalizeTicketNumbers = (values: string[]) =>
    new Set(
      values
        .map(parseTicketNumber001To2000)
        .filter((value): value is string => value !== null)
    );
  const taken = new Set(
    getGridSoldTicketNumberSet(
      lottery,
      normalizeTicketNumbers(takenTicketNumbers),
      normalizeTicketNumbers(pendingTicketNumbers)
    )
  );
  const pending = normalizeTicketNumbers(pendingTicketNumbers);
  const selected = new Set(selectedTickets.map(formatCombinationCanonical));
  const items: LotteryTicketGridItem[] = [];

  for (let number = 1; number <= count; number++) {
    const ticketNumber = formatTicketNumber3(number);
    const combination = formatCombinationCanonical(ticketNumberToDistinctDigits(ticketNumber));
    const status = taken.has(ticketNumber)
      ? 'sold'
      : pending.has(ticketNumber)
        ? 'pending'
        : selected.has(combination)
          ? 'selected'
          : 'available';
    items.push({
      index: number,
      ticketNumber,
      ticketId: `TKT-${ticketNumber}`,
      combination,
      status,
    });
  }
  return items;
}

export function computeFinancialSummariesFromState(
  lotteries: CarLottery[],
  orders: PurchasedTicketRecord[]
): LotteryFinancialSummary[] {
  return lotteries.map((lottery) => {
    const lotteryOrders = orders.filter((order) => order.lotteryId === lottery.id);
    const paidOrders = lotteryOrders.filter(isPaidOrder);
    const pendingTickets = lotteryOrders
      .filter(isPendingOrder)
      .reduce((total, order) => total + order.ticketNumbers.length, 0);
    const soldTickets = paidOrders.reduce(
      (total, order) => total + order.ticketNumbers.length,
      0
    );
    const telebirrApprovedEtb = paidOrders
      .filter((order) => (order.paymentChannel || 'Telebirr') === 'Telebirr')
      .reduce((total, order) => total + order.totalPaidEtb, 0);
    const cbeApprovedEtb = paidOrders
      .filter((order) => order.paymentChannel === 'CBE')
      .reduce((total, order) => total + order.totalPaidEtb, 0);
    const cashApprovedEtb = paidOrders
      .filter((order) => order.paymentChannel === 'Cash / In-Person')
      .reduce((total, order) => total + order.totalPaidEtb, 0);
    const totalServiceFeesEtb = paidOrders.reduce(
      (total, order) => total + order.serviceFeeEtb,
      0
    );
    return {
      lotteryId: lottery.id,
      vehicleName: lottery.name,
      soldTickets,
      pendingTickets,
      availableTickets: Math.max(0, lottery.totalTickets - soldTickets - pendingTickets),
      totalTickets: lottery.totalTickets,
      telebirrApprovedEtb,
      cbeApprovedEtb,
      cashApprovedEtb,
      totalServiceFeesEtb,
      grandTotalRevenueEtb:
        telebirrApprovedEtb + cbeApprovedEtb + cashApprovedEtb,
    };
  });
}
