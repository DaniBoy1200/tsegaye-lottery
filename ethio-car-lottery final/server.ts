import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import nodemailer from 'nodemailer';
import {
  drawDigitByDigitWinners,
  type DigitDrawAttempt,
  type DigitByDigitDraw,
} from './src/modules/digitByDigitDraw';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(__dirname, 'data');
const STORE_FILE = path.join(DATA_DIR, 'telebirr_store.json');
const RECEIPTS_DIR = path.resolve(DATA_DIR, 'uploads', 'receipts');
const MAX_RECEIPT_SIZE_BYTES = 10 * 1024 * 1024;
const RECEIPT_FILENAME_RE = /^receipt-[a-f0-9-]+\.(png|jpg|jpeg)$/i;

const SERVICE_FEE_PER_TICKET_ETB = 0;
const DEFAULT_LOTTERY_TERMS =
  'Participation is limited to eligible members, and only tickets with payments confirmed by the operator are included in the draw. Telebirr and bank transfer payments remain pending until the receipt or reference is verified; unconfirmed, duplicate, or rejected payments are not eligible. Each ticket has a number from 0001 to 2000, and winners are selected through the published transparent random draw from confirmed tickets. Draw records are retained for audit. Winners are contacted using their registered details and must complete identity and eligibility verification before handover. Vehicle or prize handover and ownership transfer are arranged with the winner after verification.';
const MAX_PARTICIPANTS_PER_LOTTERY = 2000;
const TICKET_GRID_MAX = 2000;
const MIN_PICK_DIGIT = 0;
const MAX_PICK_DIGIT = 9;
const PRIMARY_ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'danielaklilu35@gmail.com')
  .trim()
  .toLowerCase();
const OTP_SIGNING_SECRET =
  (process.env.OTP_SIGNING_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');

// Telebirr & +251 SMS Gateway config (kept strictly server-side)
const TELEBIRR_SANDBOX_MODE =
  (process.env.TELEBIRR_SANDBOX_MODE || 'true').trim().toLowerCase() !== 'false';
const TELEBIRR_BASE_URL = (
  process.env.TELEBIRR_BASE_URL ||
  'https://developerportal.ethiotelebirr.et:38443/apiaccess/payment/gateway'
).trim();
const TELEBIRR_FABRIC_APP_ID = (process.env.TELEBIRR_FABRIC_APP_ID || '').trim();
const TELEBIRR_APP_SECRET = (process.env.TELEBIRR_APP_SECRET || '').trim();
const TELEBIRR_MERCHANT_APP_ID = (process.env.TELEBIRR_MERCHANT_APP_ID || '').trim();
const TELEBIRR_MERCHANT_CODE = (process.env.TELEBIRR_MERCHANT_CODE || '').trim();
const TELEBIRR_WEBHOOK_SECRET = (process.env.TELEBIRR_WEBHOOK_SECRET || '').trim();

const ETHIO_SMS_GATEWAY_URL = (process.env.ETHIO_SMS_GATEWAY_URL || '').trim();
const ETHIO_SMS_API_KEY = (process.env.ETHIO_SMS_API_KEY || '').trim();
const ETHIO_SMS_SENDER_ID = (process.env.ETHIO_SMS_SENDER_ID || 'TsegayeCarLottery').trim();

// Receiving payment account details displayed in Step 2 (Manual Transfer + Receipt Upload)
const TELEBIRR_MERCHANT_PHONE = (process.env.TELEBIRR_MERCHANT_PHONE || '+251 911 204 800').trim();
const TELEBIRR_RECIPIENT_NAME = (process.env.TELEBIRR_RECIPIENT_NAME || 'Tsegaye Car Lottery').trim();
const CBE_ACCOUNT_NUMBER = (process.env.CBE_ACCOUNT_NUMBER || '1000482910457').trim();
const CBE_RECIPIENT_NAME = (process.env.CBE_RECIPIENT_NAME || 'Tsegaye Car Lottery').trim();

// SMTP Email Configuration for Operator Credential Delivery
const SMTP_HOST = (process.env.SMTP_HOST || '').trim();
const SMTP_PORT = Number(process.env.SMTP_PORT || 587) || 587;
const SMTP_USER = (process.env.SMTP_USER || '').trim();
const SMTP_PASS = (process.env.SMTP_PASS || '').trim();
const SMTP_FROM_NAME = (process.env.SMTP_FROM_NAME || 'Tsegaye Car Lottery').trim();

const FIREBASE_CONFIG_FILE = path.resolve(__dirname, 'firebase-applet-config.json');
let FIREBASE_PROJECT_ID = (process.env.FIREBASE_PROJECT_ID || '').trim();
let FIREBASE_DATABASE_ID = (process.env.FIREBASE_DATABASE_ID || '(default)').trim();
try {
  if (fs.existsSync(FIREBASE_CONFIG_FILE)) {
    const parsedCfg = JSON.parse(fs.readFileSync(FIREBASE_CONFIG_FILE, 'utf8')) as {
      projectId?: string;
      firestoreDatabaseId?: string;
    };
    if (!FIREBASE_PROJECT_ID && parsedCfg.projectId) {
      FIREBASE_PROJECT_ID = String(parsedCfg.projectId).trim();
    }
    if (parsedCfg.firestoreDatabaseId) {
      FIREBASE_DATABASE_ID = String(parsedCfg.firestoreDatabaseId).trim();
    }
  }
} catch {
  // Ignore unreadable firebase-applet-config.json
}

const EXTRA_ADMIN_EMAILS = new Set(
  String(process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
);
const EXTRA_OPERATOR_EMAILS = new Set(
  String(process.env.OPERATOR_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
);

const PENDING_HOLD_TTL_MS = 24 * 60 * 60 * 1000;

interface LotteryRow {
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

type PaymentChannel = 'Telebirr' | 'CBE' | 'Cash / In-Person';

interface OrderRow {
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
  country?: string;
  location?: string;
  paymentStatus: 'PENDING' | 'PAID' | 'FAILED' | 'CANCELLED';
  status: 'PENDING' | 'PAID' | 'FAILED' | 'Confirmed' | 'Draw Scheduled' | 'Winner' | 'Closed' | 'CANCELLED';
}

interface SmsReceiptRow {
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

interface WinnerRow {
  id: string;
  maskedName: string;
  participantName?: string;
  initials: string;
  city: string;
  country?: string;
  location?: string;
  carWon: string;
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

interface AuditLogRow {
  drawId: string;
  vehicle: string;
  drawDate: string;
  totalPool: number;
  winningTicket: string;
  winningTicketId?: string;
  maskedPhone?: string;
  verificationHash: string;
  observer: string;
  drawTimestamp?: string;
  actorEmail?: string;
  lockedParticipantCount?: number;
  prizeTier?: string;
}

interface LatestDrawRow {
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
  drawType?: 'ONE_SPIN' | 'DIGIT_BY_DIGIT';
  country?: string;
  location?: string;
  prizeWinners?: Array<Record<string, unknown>>;
  drawAttempts?: DigitDrawAttempt[];
}

type PrizeClaimStatus = 'Assigned' | 'Verification Pending' | 'Handed Over';

interface PrizeRow {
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
  location?: string;
  phoneNumber?: string;
  maskedPhone: string;
  awardedAt: string;
  claimStatus: PrizeClaimStatus;
}

type DrawRoundOutcomeStatus = 'UNREGISTERED_REDRAW' | 'REGISTERED_MATCH';

interface DrawResultRow {
  id: string;
  drawId: string;
  lotteryId: string;
  vehicle: string;
  roundNumber: 1 | 2 | 3;
  attemptNumber?: number;
  prizeTier?: string;
  prizeTierAm?: string;
  sequence: [number, number, number, number];
  combination: string;
  displayCombination: string;
  outcomeStatus: DrawRoundOutcomeStatus;
  winningTicketId?: string;
  participantName?: string;
  maskedPhone?: string;
  country?: string;
  location?: string;
  redrawReason?: string;
  timestampIso: string;
  timestampDisplay: string;
  lockedParticipantCount?: number;
  actorEmail?: string;
  backupWinner?: boolean;
}

interface RegisteredPoolEntry {
  orderId: string;
  lotteryId: string;
  vehicle: string;
  drawDateDisplay: string;
  ticketId: string;
  ticketNumber: string;
  combination: string;
  digits: [number, number, number, number];
  participantName: string;
  phoneNumber: string;
  maskedPhone: string;
  country: string;
  location: string;
}

interface DrawLockRow {
  lockId: string;
  lotteryId: string;
  lockedAt: string;
  actorEmail: string;
  status: 'locked' | 'completed';
  entries: RegisteredPoolEntry[];
  usedTicketIds: string[];
  result?: Record<string, unknown>;
  backupResults?: Array<Record<string, unknown>>;
}

interface ParticipantRow {
  id: string;
  phoneNumber: string;
  compactPhone: string;
  maskedPhone: string;
  participantName: string;
  location?: string;
  country?: string;
  pinHash?: string;
  sessionVersion?: number;
  disabledAt?: string;
  verified: boolean;
  registeredAt: string;
  updatedAt: string;
}

interface OperatorAuditLogRow {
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

interface OperatorNotificationRow {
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

interface CustomerMessageRow {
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

type OperatorApplicationStatus = 'pending' | 'approved' | 'rejected' | 'suspended';

interface OperatorApplicationRow {
  id: string;
  companyName: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  compactPhone: string;
  permitNumber?: string;
  status: OperatorApplicationStatus;
  passwordHash?: string;
  mustChangePassword: boolean;
  rejectedReason?: string;
  createdAt: string;
  updatedAt: string;
  approvedAt?: string;
  suspendedAt?: string;
  lastEmailSentAt?: string;
  lastEmailError?: string;
}

interface StoreState {
  lotteries: LotteryRow[];
  orders: OrderRow[];
  smsReceipts: SmsReceiptRow[];
  winners: WinnerRow[];
  auditLogs: AuditLogRow[];
  prizes: PrizeRow[];
  drawResults: DrawResultRow[];
  participants: ParticipantRow[];
  operatorAuditLogs: OperatorAuditLogRow[];
  operatorNotifications: OperatorNotificationRow[];
  customerMessages: CustomerMessageRow[];
  operatorApplications: OperatorApplicationRow[];
  drawLocks: Record<string, DrawLockRow>;
  latestDraw?: LatestDrawRow | null;
}

const PAID_STATUSES = new Set(['PAID', 'Confirmed', 'Draw Scheduled', 'Winner']);

function isPaidOrder(order: { status?: string }): boolean {
  return PAID_STATUSES.has(String(order.status || ''));
}

function isPaymentCollectedOrder(order: { status?: string; paymentStatus?: string }): boolean {
  return (
    isPaidOrder(order) ||
    (String(order.status || '').toUpperCase() === 'CANCELLED' &&
      String(order.paymentStatus || '').toUpperCase() === 'PAID')
  );
}

function isPendingOrder(order: { status?: string; paymentStatus?: string }): boolean {
  return (
    String(order.status || '').toUpperCase() === 'PENDING' ||
    String(order.paymentStatus || '').toUpperCase() === 'PENDING'
  );
}

function isEffectiveSandboxMode(): boolean {
  const hasLiveCreds = Boolean(
    TELEBIRR_FABRIC_APP_ID &&
      TELEBIRR_APP_SECRET &&
      TELEBIRR_MERCHANT_APP_ID &&
      TELEBIRR_MERCHANT_CODE
  );
  return TELEBIRR_SANDBOX_MODE || !hasLiveCreds;
}

function normalizeEthioPhone(phone: string): string {
  const raw = String(phone || '').trim();
  const digits = raw.replace(/\D/g, '');
  let localNumber = '';
  if (digits.startsWith('251') && digits.length === 12) {
    localNumber = digits.slice(3);
  } else if (digits.startsWith('0') && digits.length === 10 && (digits[1] === '7' || digits[1] === '9')) {
    localNumber = digits.slice(1);
  } else if (digits.length === 9 && (digits[0] === '7' || digits[0] === '9')) {
    localNumber = digits;
  }
  return localNumber
    ? `+251 ${localNumber.slice(0, 3)} ${localNumber.slice(3, 6)} ${localNumber.slice(6)}`
    : raw.startsWith('+251') ? raw : `+251 ${raw}`;
}

function maskPhone(phone: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.startsWith('251') && digits.length >= 12) {
    return `+251 ${digits.slice(3, 6)} *** ${digits.slice(-3)}`;
  }
  if (digits.startsWith('0') && digits.length >= 10) {
    return `${digits.slice(0, 4)} *** ${digits.slice(-3)}`;
  }
  return '+251 9** *** ***';
}

function normalizePhoneKey(phone: string | undefined): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('251') && digits.length >= 12) {
    return `+251${digits.slice(-9)}`;
  }
  if (digits.startsWith('0') && digits.length === 10 && (digits[1] === '7' || digits[1] === '9')) {
    return `+251${digits.slice(1)}`;
  }
  if (digits.length === 9 && (digits[0] === '7' || digits[0] === '9')) {
    return `+251${digits}`;
  }
  return digits.length >= 7 ? digits : '';
}

function parseCombination(raw: string): [number, number, number, number] | null {
  const parts = String(raw || '')
    .trim()
    .replace(/^\[|\]$/g, '')
    .split(/[\s,\-·•/]+/)
    .filter(Boolean);
  if (parts.length !== 4) return null;
  const digits: number[] = [];
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const n = Number(part);
    if (!Number.isInteger(n) || n < MIN_PICK_DIGIT || n > MAX_PICK_DIGIT) return null;
    digits.push(n);
  }
  if (new Set(digits).size !== 4) return null;
  return [digits[0], digits[1], digits[2], digits[3]];
}

function formatCanonical(d: [number, number, number, number]): string {
  return `${d[0]}-${d[1]}-${d[2]}-${d[3]}`;
}

function formatTicketNumber3Server(index: number): string {
  const n = Math.max(1, Math.floor(Number(index) || 1));
  return String(n).padStart(4, '0');
}

function parseTicketNumber001To2000Server(raw: unknown): string | null {
  const trimmed = String(raw ?? '').trim().replace(/^#/, '');
  if (!/^\d{1,4}$/.test(trimmed)) return null;
  const n = Number(trimmed);
  if (!Number.isInteger(n) || n < 1 || n > TICKET_GRID_MAX) return null;
  return formatTicketNumber3Server(n);
}

function formatBracket(raw: string): string {
  const ticketNum = parseTicketNumber001To2000Server(raw);
  if (ticketNum) return `#${ticketNum}`;
  const parsed = parseCombination(raw);
  return parsed ? `[${parsed[0]} - ${parsed[1]} - ${parsed[2]} - ${parsed[3]}]` : raw;
}

function sanitizePrize(prize: PrizeRow): Omit<PrizeRow, 'phoneNumber'> {
  const { phoneNumber: _ignored, ...rest } = prize;
  return rest;
}

function sanitizePrizes(prizes: PrizeRow[]): Array<Omit<PrizeRow, 'phoneNumber'>> {
  return prizes.map(sanitizePrize);
}

const REG_TOKEN_TTL_MS = 3_600_000;

const CUSTOMER_SESSION_COOKIE = 'tsegaye_customer_session';
const CUSTOMER_SESSION_TTL_SEC = 7 * 24 * 60 * 60;

function issueRegistrationToken(compactPhone: string): string {
  const payload = {
    phone: compactPhone,
    exp: Date.now() + REG_TOKEN_TTL_MS,
    nonce: crypto.randomBytes(8).toString('hex'),
  };
  const b64 = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', OTP_SIGNING_SECRET)
    .update(b64)
    .digest('hex');
  return `${b64}.${sig}`;
}

function hashPin(pin: string): string {
  const saltHex = crypto.randomBytes(16).toString('hex');
  const hashHex = crypto.scryptSync(pin, saltHex, 32).toString('hex');
  return `${saltHex}:${hashHex}`;
}

function verifyPin(pin: string, storedHash: string): boolean {
  const parts = String(storedHash || '').split(':');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  try {
    const derived = crypto.scryptSync(pin, parts[0], 32);
    const expected = Buffer.from(parts[1], 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function signCustomerSession(participantId: string, compactPhone: string, sessionVersion = 0): string {
  const payload = {
    sub: participantId,
    phone: compactPhone,
    sv: sessionVersion,
    exp: Math.floor(Date.now() / 1000) + CUSTOMER_SESSION_TTL_SEC,
    nonce: crypto.randomBytes(8).toString('hex'),
  };
  const b64 = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', OTP_SIGNING_SECRET)
    .update(`cust:${b64}`)
    .digest('base64url');
  return `${b64}.${sig}`;
}

function verifyCustomerSessionCookie(
  req: Request
): { sub: string; phone: string; sessionVersion: number } | null {
  const cookies = parseCookies(req.headers.cookie);
  const raw = cookies[CUSTOMER_SESSION_COOKIE];
  if (!raw || !raw.includes('.')) return null;
  const [b64, sig] = raw.split('.', 2);
  if (!b64 || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', OTP_SIGNING_SECRET)
    .update(`cust:${b64}`)
    .digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf-8');
  const expBuf = Buffer.from(expectedSig, 'utf-8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(b64, 'base64url').toString('utf-8')) as {
      sub?: string;
      phone?: string;
      sv?: number;
      exp?: number;
    };
    if (!parsed.sub || !parsed.phone || !parsed.exp) return null;
    if (Math.floor(Date.now() / 1000) > parsed.exp) return null;
    const state = ensureStore();
    const participant = state.participants.find(
      (row) => row.compactPhone === parsed.phone || row.id === parsed.sub
    );
    const sessionVersion = Number(parsed.sv || 0);
    if (
      !participant?.pinHash ||
      participant.disabledAt ||
      !Number.isSafeInteger(sessionVersion) ||
      Number(participant.sessionVersion || 0) !== sessionVersion
    ) {
      return null;
    }
    return { sub: String(parsed.sub), phone: String(parsed.phone), sessionVersion };
  } catch {
    return null;
  }
}

function setCustomerSessionCookie(res: Response, token: string): void {
  res.append(
    'Set-Cookie',
    `${CUSTOMER_SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${CUSTOMER_SESSION_TTL_SEC}; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

function clearCustomerSessionCookie(res: Response): void {
  res.append(
    'Set-Cookie',
    `${CUSTOMER_SESSION_COOKIE}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

const OPERATOR_SESSION_COOKIE = 'tsegaye_operator_session';
const OPERATOR_SESSION_TTL_SEC = 7 * 24 * 60 * 60;

function generateTemporaryPassword(length = 10): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%';
  const all = upper + lower + digits + symbols;
  const chars = [
    upper[crypto.randomInt(0, upper.length)],
    lower[crypto.randomInt(0, lower.length)],
    digits[crypto.randomInt(0, digits.length)],
    symbols[crypto.randomInt(0, symbols.length)],
  ];
  while (chars.length < length) {
    chars.push(all[crypto.randomInt(0, all.length)]);
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

function hashOperatorPassword(plain: string): string {
  return bcrypt.hashSync(plain, 10);
}

function verifyOperatorPassword(plain: string, storedHash: string | undefined): boolean {
  if (!plain || !storedHash) return false;
  if (storedHash.startsWith('$2a$') || storedHash.startsWith('$2b$') || storedHash.startsWith('$2y$')) {
    try {
      return bcrypt.compareSync(plain, storedHash);
    } catch {
      return false;
    }
  }
  return verifyPin(plain, storedHash);
}

function signOperatorSession(opId: string, email: string, mustChangePassword: boolean): string {
  const payload = {
    sub: opId,
    email: email.trim().toLowerCase(),
    role: 'operator',
    mcp: Boolean(mustChangePassword),
    exp: Math.floor(Date.now() / 1000) + OPERATOR_SESSION_TTL_SEC,
    nonce: crypto.randomBytes(8).toString('hex'),
  };
  const b64 = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', OTP_SIGNING_SECRET)
    .update(`op:${b64}`)
    .digest('base64url');
  return `${b64}.${sig}`;
}

function verifyOperatorSessionCookie(
  req: Request
): { sub: string; email: string; mcp: boolean } | null {
  const cookies = parseCookies(req.headers.cookie);
  const raw = cookies[OPERATOR_SESSION_COOKIE];
  if (!raw || !raw.includes('.')) return null;
  const [b64, sig] = raw.split('.', 2);
  if (!b64 || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', OTP_SIGNING_SECRET)
    .update(`op:${b64}`)
    .digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf-8');
  const expBuf = Buffer.from(expectedSig, 'utf-8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(b64, 'base64url').toString('utf-8')) as {
      sub?: string;
      email?: string;
      role?: string;
      mcp?: boolean;
      exp?: number;
    };
    if (!parsed.sub || !parsed.email || parsed.role !== 'operator' || !parsed.exp) return null;
    if (Math.floor(Date.now() / 1000) > parsed.exp) return null;
    return {
      sub: String(parsed.sub),
      email: String(parsed.email).trim().toLowerCase(),
      mcp: Boolean(parsed.mcp),
    };
  } catch {
    return null;
  }
}

function setOperatorSessionCookie(res: Response, token: string): void {
  res.append(
    'Set-Cookie',
    `${OPERATOR_SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${OPERATOR_SESSION_TTL_SEC}; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

function clearOperatorSessionCookie(res: Response): void {
  res.append(
    'Set-Cookie',
    `${OPERATOR_SESSION_COOKIE}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

function sanitizeOperatorApplication(op: OperatorApplicationRow) {
  return {
    id: op.id,
    companyName: op.companyName,
    fullName: op.fullName,
    email: op.email,
    phoneNumber: op.phoneNumber,
    compactPhone: op.compactPhone,
    permitNumber: op.permitNumber || '',
    status: op.status,
    mustChangePassword: Boolean(op.mustChangePassword),
    rejectedReason: op.rejectedReason || '',
    createdAt: op.createdAt,
    updatedAt: op.updatedAt,
    approvedAt: op.approvedAt || '',
    suspendedAt: op.suspendedAt || '',
    lastEmailSentAt: op.lastEmailSentAt || '',
    lastEmailError: op.lastEmailError || '',
  };
}

function getOperatorPortalUrl(req: Request): string {
  const configured = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configured && /^https?:\/\//i.test(configured)) {
    return `${configured}/company`;
  }
  const proto = String(req.header('x-forwarded-proto') || req.protocol || 'https')
    .split(',')[0]
    .trim();
  const host = String(req.header('x-forwarded-host') || req.header('host') || '')
    .split(',')[0]
    .trim();
  if (!host) {
    throw new Error('Public host is unavailable for the operator portal URL.');
  }
  return `${proto}://${host}/company`;
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function sendOperatorCredentialsEmail(params: {
  toEmail: string;
  companyName: string;
  fullName: string;
  temporaryPassword: string;
  portalUrl: string;
  isPasswordReset?: boolean;
}): Promise<{ sent: boolean; configured: boolean; error?: string }> {
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) {
    return {
      sent: false,
      configured: false,
      error: 'SMTP credentials not configured (set SMTP_HOST, SMTP_USER, SMTP_PASS).',
    };
  }
  try {
    const transporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port: SMTP_PORT,
      secure: SMTP_PORT === 465,
      auth: {
        user: SMTP_USER,
        pass: SMTP_PASS,
      },
    });
    const subject = params.isPasswordReset
      ? 'Tsegaye Car Lottery — Operator Portal Password Reset'
      : 'Tsegaye Car Lottery — Your Operator Portal Credentials';
    const textBody = [
      `Hello ${params.fullName} (${params.companyName}),`,
      '',
      params.isPasswordReset
        ? 'The Super Admin has reset your Tsegaye Car Lottery Company Operator Portal password.'
        : 'Your Tsegaye Car Lottery Company Operator application has been approved!',
      '',
      `Portal URL: ${params.portalUrl}`,
      `Login ID (Email): ${params.toEmail}`,
      `Temporary Password: ${params.temporaryPassword}`,
      '',
      'Security Notice: On your first sign-in, you will be required to set a new private password before accessing the Operator Portal.',
      '',
      '— Tsegaye Car Lottery Team',
    ].join('\n');

    const htmlBody = `
      <div style="font-family:Inter,Arial,sans-serif;background:#090B0E;color:#E4E4E7;padding:24px;border-radius:12px;max-width:560px;margin:0 auto;border:1px solid #27272A;">
        <h2 style="color:#10B981;margin:0 0 8px 0;">Tsegaye Car Lottery · Operator Portal</h2>
        <p style="font-size:14px;color:#D4D4D8;line-height:1.5;">
          Hello <strong>${escapeHtml(params.fullName)}</strong> (${escapeHtml(params.companyName)}),
        </p>
        <p style="font-size:14px;color:#D4D4D8;line-height:1.5;">
          ${
            params.isPasswordReset
              ? 'Your Company Operator Portal password has been reset by the Super Admin.'
              : 'Your Company Operator registration has been approved by the Super Admin.'
          }
        </p>
        <div style="background:#11151B;border:1px solid #10B98144;border-radius:8px;padding:16px;margin:16px 0;">
          <p style="margin:4px 0;font-size:13px;"><strong>Portal Link:</strong> <a href="${escapeHtml(params.portalUrl)}" style="color:#34D399;">${escapeHtml(params.portalUrl)}</a></p>
          <p style="margin:4px 0;font-size:13px;"><strong>Login ID:</strong> ${escapeHtml(params.toEmail)}</p>
          <p style="margin:4px 0;font-size:13px;"><strong>Temporary Password:</strong> <code style="background:#090B0E;padding:2px 8px;border-radius:4px;color:#FBBF24;font-size:14px;">${escapeHtml(params.temporaryPassword)}</code></p>
        </div>
        <p style="font-size:12px;color:#FBBF24;line-height:1.5;">
          Important: You must set a new private password on first login before accessing your Operator Portal.
        </p>
      </div>
    `;

    await transporter.sendMail({
      from: `"${SMTP_FROM_NAME}" <${SMTP_USER}>`,
      to: params.toEmail,
      subject,
      text: textBody,
      html: htmlBody,
    });
    return { sent: true, configured: true };
  } catch (err) {
    return {
      sent: false,
      configured: true,
      error: err instanceof Error ? err.message : 'SMTP delivery failed.',
    };
  }
}

function verifySameOriginAjax(req: Request): boolean {
  const xrw = String(req.header('x-requested-with') || '').trim().toLowerCase();
  if (xrw !== 'xmlhttprequest') return false;
  const origin = String(req.header('origin') || '').trim();
  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      const rawHost = String(req.header('x-forwarded-host') || req.header('host') || '')
        .split(',')[0]
        .trim()
        .toLowerCase();
      if (rawHost && originHost !== rawHost) {
        return false;
      }
    } catch {
      return false;
    }
  }
  return true;
}

function sanitizeParticipant(p: ParticipantRow) {
  return {
    id: p.id,
    phoneNumber: p.phoneNumber,
    compactPhone: p.compactPhone,
    maskedPhone: p.maskedPhone,
    participantName: p.participantName,
    location: p.location || '',
    country: p.country || '',
    hasPin: Boolean(p.pinHash),
    verified: p.verified,
    registeredAt: p.registeredAt,
    updatedAt: p.updatedAt,
  };
}

function getLotteryServiceFeeEtb(lottery: Pick<LotteryRow, 'serviceFeeEtb'> | undefined): number {
  const raw = Number(lottery?.serviceFeeEtb);
  if (Number.isFinite(raw) && raw >= 0) {
    return Math.round(raw);
  }
  return SERVICE_FEE_PER_TICKET_ETB;
}

function isCustomerVisibleLottery(lottery: LotteryRow): boolean {
  const normalizedName = String(lottery.name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const isRemovedToyotaRound =
    lottery.id.toLowerCase() === 'land-cruiser-2024' ||
    normalizedName.startsWith('toyota land cruiser 2024');
  return (
    lottery.status === 'active' &&
    normalizedName.includes('land cruiser') &&
    Boolean(String(lottery.operatorEmail || '').trim()) &&
    !isRemovedToyotaRound
  );
}

function normalizeTransactionRef(raw: unknown): string {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, '')
    .toUpperCase()
    .slice(0, 64);
}

function isDuplicateActiveTransactionRef(
  state: StoreState,
  normalizedRef: string,
  excludeOrderId?: string
): boolean {
  if (!normalizedRef) return false;
  return (state.orders || []).some((o) => {
    if (excludeOrderId && o.id === excludeOrderId) return false;
    if (!isPendingOrder(o) && !isPaymentCollectedOrder(o)) return false;
    const ref = normalizeTransactionRef(o.transactionRef || o.telebirrRef);
    return ref !== '' && ref === normalizedRef;
  });
}

function appendOperatorAuditLog(
  state: StoreState,
  entry: Omit<OperatorAuditLogRow, 'id' | 'createdAt'>
): OperatorAuditLogRow {
  if (!Array.isArray(state.operatorAuditLogs)) {
    state.operatorAuditLogs = [];
  }
  const row: OperatorAuditLogRow = {
    id: `AUD-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    ...entry,
    createdAt: new Date().toISOString(),
  };
  state.operatorAuditLogs.unshift(row);
  if (state.operatorAuditLogs.length > 1000) {
    state.operatorAuditLogs.length = 1000;
  }
  return row;
}

function verifyOriginHostIfPresent(req: Request): boolean {
  const origin = String(req.header('origin') || '').trim();
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const rawHost = String(req.header('x-forwarded-host') || req.header('host') || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    if (rawHost && originHost !== rawHost) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function appendOperatorNotification(
  state: StoreState,
  entry: Omit<OperatorNotificationRow, 'id' | 'createdAt' | 'read'>
): OperatorNotificationRow {
  if (!Array.isArray(state.operatorNotifications)) {
    state.operatorNotifications = [];
  }
  const row: OperatorNotificationRow = {
    id: `NTF-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    ...entry,
    createdAt: new Date().toISOString(),
    read: false,
    resolved: false,
  };
  state.operatorNotifications.unshift(row);
  if (state.operatorNotifications.length > 500) {
    state.operatorNotifications.length = 500;
  }
  return row;
}

function resolveOperatorNotificationsForOrder(state: StoreState, orderId: string): void {
  if (!Array.isArray(state.operatorNotifications) || !orderId) return;
  for (const notif of state.operatorNotifications) {
    if (notif.orderId === orderId) {
      notif.read = true;
      notif.resolved = true;
    }
  }
}

function appendCustomerMessage(
  state: StoreState,
  entry: Omit<CustomerMessageRow, 'id' | 'createdAt' | 'read'>
): CustomerMessageRow {
  if (!Array.isArray(state.customerMessages)) {
    state.customerMessages = [];
  }
  const row: CustomerMessageRow = {
    id: `CMSG-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    ...entry,
    createdAt: new Date().toISOString(),
    read: false,
  };
  state.customerMessages.unshift(row);
  if (state.customerMessages.length > 1000) {
    state.customerMessages.length = 1000;
  }
  return row;
}

function cleanupExpiredPendingOrders(state: StoreState): boolean {
  const nowMs = Date.now();
  let changed = false;
  for (const order of state.orders || []) {
    if (!isPendingOrder(order)) continue;
    const expiresMs = order.expiresAtIso ? Date.parse(order.expiresAtIso) : NaN;
    const purchasedMs = Number(order.purchasedAtMs || 0);
    const expiredByIso = !Number.isNaN(expiresMs) && nowMs >= expiresMs;
    const expiredByAge = purchasedMs > 0 && nowMs - purchasedMs >= PENDING_HOLD_TTL_MS;
    if (expiredByIso || expiredByAge) {
      order.status = 'FAILED';
      order.paymentStatus = 'FAILED';
      order.rejectionReason = 'Expired after 24 hours without approval';
      appendOperatorAuditLog(state, {
        action: 'PENDING_ORDER_EXPIRED',
        actorEmail: 'system',
        actorRole: 'system',
        lotteryId: order.lotteryId,
        orderId: order.id,
        summary: `Order ${order.id} expired after 24h hold and released ${(order.ticketNumbers || []).length} ticket(s).`,
        details: `Tickets released: ${(order.ticketNumbers || []).map(formatBracket).join(', ')}`,
      });
      changed = true;
    }
  }
  return changed;
}

function maskPublicName(name: string | undefined): string {
  const clean = String(name || '').trim();
  if (!clean) return 'Verified Buyer';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return parts[0].length <= 2 ? `${parts[0][0]}*` : `${parts[0].slice(0, 1)}${'*'.repeat(Math.min(4, parts[0].length - 1))}`;
  }
  const first = parts[0];
  const lastInitial = parts[parts.length - 1][0]?.toUpperCase() || '';
  return `${first} ${lastInitial}.`;
}

function buildVerifiedParticipants(state: StoreState) {
  const participantsByPhone = new Map<string, ParticipantRow>();
  for (const participant of state.participants || []) {
    const phoneKey = normalizePhoneKey(participant.compactPhone || participant.phoneNumber);
    if (phoneKey) participantsByPhone.set(phoneKey, participant);
  }
  const rows: Array<{
    orderId: string;
    lotteryId: string;
    carName: string;
    ticketNumber: string;
    displayTicket: string;
    ticketId: string;
    maskedName: string;
    maskedPhone: string;
    country: string;
    location: string;
    paymentChannel: PaymentChannel;
    approvedAt: string;
  }> = [];
  for (const order of state.orders || []) {
    if (!isPaidOrder(order)) continue;
    const maskedName = maskPublicName(order.participantName);
    const maskedPhone = order.maskedPhone || maskPhone(order.phoneNumber);
    const participant = participantsByPhone.get(normalizePhoneKey(order.phoneNumber));
    const channel: PaymentChannel = order.paymentChannel || 'Telebirr';
    const approvedAt = order.approvedAt || order.paidAt || order.purchasedAt;
    const nums = order.ticketNumbers || [];
    for (let i = 0; i < nums.length; i++) {
      const raw = nums[i];
      const parsedNum = parseTicketNumber001To2000Server(raw) || parseTicketNumber001To2000Server(order.ticketIndexNumbers?.[i]);
      const ticketNumber = parsedNum || raw;
      rows.push({
        orderId: order.id,
        lotteryId: order.lotteryId,
        carName: order.carName,
        ticketNumber,
        displayTicket: parsedNum ? `#${parsedNum}` : formatBracket(raw),
        ticketId: order.ticketIds?.[i] || `${order.id}-${i + 1}`,
        maskedName,
        maskedPhone,
        country: order.country || participant?.country || '',
        location: order.location || participant?.location || '',
        paymentChannel: channel,
        approvedAt,
      });
    }
  }
  return rows.slice(0, 300);
}

function buildMembersByLottery(
  state: StoreState,
  lotteryIds: Set<string>,
  showFullPhone: boolean
) {
  const winnerTicketIds = new Map<string, Set<string>>();
  const winnerCombinations = new Map<string, Set<string>>();
  const participantsByPhone = new Map<string, ParticipantRow>();
  for (const participant of state.participants || []) {
    const phoneKey = normalizePhoneKey(participant.compactPhone || participant.phoneNumber);
    if (phoneKey) participantsByPhone.set(phoneKey, participant);
  }
  for (const result of state.drawResults || []) {
    if (result.outcomeStatus !== 'REGISTERED_MATCH') continue;
    if (result.winningTicketId) {
      const ids = winnerTicketIds.get(result.lotteryId) || new Set<string>();
      ids.add(result.winningTicketId);
      winnerTicketIds.set(result.lotteryId, ids);
    }
    const combo = String(result.combination || '').replace(/\D/g, '');
    if (combo) {
      const combos = winnerCombinations.get(result.lotteryId) || new Set<string>();
      combos.add(combo);
      winnerCombinations.set(result.lotteryId, combos);
    }
  }
  for (const prize of state.prizes || []) {
    if (prize.winningTicketId) {
      const ids = winnerTicketIds.get(prize.lotteryId) || new Set<string>();
      ids.add(prize.winningTicketId);
      winnerTicketIds.set(prize.lotteryId, ids);
    }
    const combo = String(prize.winningCombination || '').replace(/\D/g, '');
    if (combo) {
      const combos = winnerCombinations.get(prize.lotteryId) || new Set<string>();
      combos.add(combo);
      winnerCombinations.set(prize.lotteryId, combos);
    }
  }

  return state.lotteries
    .filter((lottery) => lotteryIds.has(lottery.id))
    .map((lottery) => {
      const members = new Map<
        string,
        {
          fullName: string;
          maskedPhone: string;
          phoneNumber?: string;
          country: string;
          location: string;
          tickets: Array<{ number: string; status: 'Confirmed' | 'Previous Round' | 'Winner'; ticketId?: string }>;
          references: string[];
        }
      >();
      const isPrevious = lottery.status === 'drawn';

      for (const order of state.orders || []) {
        if (order.lotteryId !== lottery.id || !isPaidOrder(order)) continue;
        const phoneKey = normalizePhoneKey(order.phoneNumber);
        const key = phoneKey || `order:${order.id}`;
        let member = members.get(key);
        if (!member) {
          const storedMaskedPhone = String(order.maskedPhone || '');
          const participant = participantsByPhone.get(phoneKey);
          member = {
            fullName: order.participantName || 'Verified Buyer',
            maskedPhone: storedMaskedPhone.includes('*')
              ? storedMaskedPhone
              : maskPhone(order.phoneNumber),
            ...(showFullPhone ? { phoneNumber: order.phoneNumber || '' } : {}),
            country: order.country || participant?.country || '',
            location: order.location || participant?.location || '',
            tickets: [],
            references: [],
          };
          members.set(key, member);
        }

        const ticketNumbers = order.ticketNumbers || [];
        const ticketIndexes = order.ticketIndexNumbers || [];
        const ticketIds = order.ticketIds || [];
        const ticketCount = Math.max(ticketNumbers.length, ticketIndexes.length, ticketIds.length);
        for (let index = 0; index < ticketCount; index++) {
          const rawNumber = ticketNumbers[index] || '';
          const parsed = parseTicketNumber001To2000Server(ticketIndexes[index]) ||
            parseTicketNumber001To2000Server(rawNumber);
          const number =
            parsed || formatBracket(rawNumber || ticketIndexes[index] || '') || 'Not recorded';
          const ticketId = ticketIds[index] || '';
          const combo = rawNumber.replace(/\D/g, '');
          const isWinner =
            order.status === 'Winner' ||
            Boolean(ticketId && winnerTicketIds.get(lottery.id)?.has(ticketId)) ||
            Boolean(combo && winnerCombinations.get(lottery.id)?.has(combo));
          member.tickets.push({
            number,
            status: isWinner ? 'Winner' : isPrevious ? 'Previous Round' : 'Confirmed',
            ...(showFullPhone && ticketId ? { ticketId } : {}),
          });
        }

        if (showFullPhone) {
          const reference = String(order.transactionRef || order.telebirrRef || '').trim();
          if (reference && !member.references.includes(reference)) {
            member.references.push(reference);
          }
        }
      }

      const memberRows = Array.from(members.values()).sort((a, b) =>
        a.fullName.localeCompare(b.fullName)
      );
      const searchTerms = [lottery.name || 'Vehicle'];
      for (const member of memberRows) {
        searchTerms.push(member.fullName, member.maskedPhone, member.country, member.location);
        if (showFullPhone) {
          searchTerms.push(member.phoneNumber || '', ...member.references);
        }
        for (const ticket of member.tickets) {
          searchTerms.push(ticket.number);
          if (showFullPhone && ticket.ticketId) searchTerms.push(ticket.ticketId);
        }
      }
      return {
        lotteryId: lottery.id,
        vehicleName: lottery.name || 'Vehicle',
        image: lottery.image || '',
        status: isPrevious ? 'Previous Draw' : 'Current Draw',
        memberCount: memberRows.length,
        ticketCount: memberRows.reduce((total, member) => total + member.tickets.length, 0),
        searchText: searchTerms.join(' '),
        members: memberRows,
      };
    });
}

function buildFinancialSummaries(state: StoreState, filterOperatorEmail?: string) {
  const summaries: Array<{
    lotteryId: string;
    vehicleName: string;
    status: string;
    totalTickets: number;
    soldTickets: number;
    pendingTickets: number;
    availableTickets: number;
    serviceFeeEtb: number;
    telebirrApprovedEtb: number;
    cbeApprovedEtb: number;
    cashApprovedEtb: number;
    totalServiceFeesEtb: number;
    grandTotalRevenueEtb: number;
    approvedOrdersCount: number;
    pendingOrdersCount: number;
    offlineCashOrdersCount: number;
  }> = [];

  for (const lot of state.lotteries || []) {
    if (filterOperatorEmail && lot.operatorEmail?.trim().toLowerCase() !== filterOperatorEmail.toLowerCase()) {
      continue;
    }
    const cap = Math.min(Math.max(1, lot.totalTickets || MAX_PARTICIPANTS_PER_LOTTERY), MAX_PARTICIPANTS_PER_LOTTERY);
    let pendingTickets = 0;
    let pendingOrdersCount = 0;
    let approvedOrdersCount = 0;
    let offlineCashOrdersCount = 0;
    let telebirrApprovedEtb = 0;
    let cbeApprovedEtb = 0;
    let cashApprovedEtb = 0;
    let totalServiceFeesEtb = 0;
    let grandTotalRevenueEtb = 0;

    for (const order of state.orders || []) {
      if (order.lotteryId !== lot.id) continue;
      if (isPendingOrder(order)) {
        pendingOrdersCount += 1;
        pendingTickets += (order.ticketNumbers || []).length;
      } else if (isPaymentCollectedOrder(order)) {
        approvedOrdersCount += 1;
        const paidTotal = Number(order.totalPaidEtb || 0);
        const fee = Number(order.serviceFeeEtb || 0);
        const ch = order.paymentChannel || 'Telebirr';
        if (ch === 'CBE') {
          cbeApprovedEtb += paidTotal;
        } else if (ch === 'Cash / In-Person') {
          cashApprovedEtb += paidTotal;
          offlineCashOrdersCount += 1;
        } else {
          telebirrApprovedEtb += paidTotal;
        }
        totalServiceFeesEtb += fee;
        grandTotalRevenueEtb += paidTotal;
      }
    }

    const soldTickets = Math.min(cap, Math.max(0, Number(lot.ticketsSold || 0)));
    summaries.push({
      lotteryId: lot.id,
      vehicleName: lot.name,
      status: lot.status || 'active',
      totalTickets: cap,
      soldTickets,
      pendingTickets,
      availableTickets: Math.max(0, cap - soldTickets - pendingTickets),
      serviceFeeEtb: getLotteryServiceFeeEtb(lot),
      telebirrApprovedEtb,
      cbeApprovedEtb,
      cashApprovedEtb,
      totalServiceFeesEtb,
      grandTotalRevenueEtb,
      approvedOrdersCount,
      pendingOrdersCount,
      offlineCashOrdersCount,
    });
  }
  return summaries;
}

function escapeCsvCell(value: unknown): string {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  return `"${text.replace(/"/g, '""')}"`;
}

function buildCustomerTicketsPayload(state: StoreState, compactPhone: string) {
  const matchedOrders = (state.orders || []).filter(
    (o) => normalizePhoneKey(o.phoneNumber) === compactPhone
  );
  const pendingTickets: Array<{
    orderId: string;
    lotteryId: string;
    carName: string;
    drawDateDisplay: string;
    ticketNumber: string;
    displayTicket: string;
    ticketId: string;
    participantName: string;
    maskedPhone: string;
    status: string;
    totalPaidEtb: number;
    serviceFeeEtb: number;
    purchasedAt: string;
    expiresAtIso?: string;
    purchasedAtMs?: number;
    paymentChannel?: PaymentChannel;
    telebirrRef: string;
  }> = [];
  const soldTickets: Array<{
    orderId: string;
    lotteryId: string;
    carName: string;
    drawDateDisplay: string;
    ticketNumber: string;
    displayTicket: string;
    ticketId: string;
    participantName: string;
    maskedPhone: string;
    status: string;
    totalPaidEtb: number;
    serviceFeeEtb: number;
    paidAt: string;
    approvedAt?: string;
    paymentChannel?: PaymentChannel;
    telebirrRef: string;
  }> = [];

  for (const order of matchedOrders) {
    const nums = order.ticketNumbers || [];
    const idxNums = order.ticketIndexNumbers || [];
    for (let i = 0; i < nums.length; i++) {
      const raw = nums[i];
      const idxRaw = idxNums[i];
      const parsedNum = parseTicketNumber001To2000Server(raw) || parseTicketNumber001To2000Server(idxRaw);
      const displayTicket = parsedNum ? `#${parsedNum}` : formatBracket(raw);
      const ticketNumber = parsedNum || raw;
      const ticketId = order.ticketIds?.[i] || `TKT-${order.id.replace(/^ORD-/, '')}-${i + 1}`;
      if (isPendingOrder(order)) {
        pendingTickets.push({
          orderId: order.id,
          lotteryId: order.lotteryId,
          carName: order.carName,
          drawDateDisplay: order.drawDateDisplay,
          ticketNumber,
          displayTicket,
          ticketId,
          participantName: order.participantName || 'Participant',
          maskedPhone: order.maskedPhone || maskPhone(order.phoneNumber),
          status: order.status || 'PENDING',
          totalPaidEtb: order.totalPaidEtb,
          serviceFeeEtb: order.serviceFeeEtb,
          purchasedAt: order.purchasedAt,
          expiresAtIso: order.expiresAtIso,
          purchasedAtMs: order.purchasedAtMs,
          paymentChannel: order.paymentChannel || 'Telebirr',
          telebirrRef: order.transactionRef || order.telebirrRef,
        });
      } else if (isPaidOrder(order)) {
        soldTickets.push({
          orderId: order.id,
          lotteryId: order.lotteryId,
          carName: order.carName,
          drawDateDisplay: order.drawDateDisplay,
          ticketNumber,
          displayTicket,
          ticketId,
          participantName: order.participantName || 'Verified Buyer',
          maskedPhone: order.maskedPhone || maskPhone(order.phoneNumber),
          status: order.status || 'PAID',
          totalPaidEtb: order.totalPaidEtb,
          serviceFeeEtb: order.serviceFeeEtb,
          paidAt: order.paidAt || order.purchasedAt,
          approvedAt: order.approvedAt || order.paidAt || order.purchasedAt,
          paymentChannel: order.paymentChannel || 'Telebirr',
          telebirrRef: order.transactionRef || order.telebirrRef,
        });
      }
    }
  }

  const rejectedOrders = matchedOrders.filter(
    (o) => String(o.status || '').toUpperCase() === 'FAILED'
  );
  const messages = (state.customerMessages || []).filter(
    (m) => normalizePhoneKey(m.recipientPhone) === compactPhone
  );
  const unreadMessageCount = messages.filter((m) => !m.read).length;

  return {
    orders: matchedOrders,
    pendingTickets,
    soldTickets,
    rejectedOrders,
    messages,
    unreadMessageCount,
  };
}

function upsertRegisteredParticipant(
  state: StoreState,
  cleanPhone: string,
  compactPhone: string,
  participantName = '',
  country = ''
): ParticipantRow {
  if (!Array.isArray(state.participants)) {
    state.participants = [];
  }
  const nowIso = new Date().toISOString();
  const cleanName = participantName.trim().slice(0, 120);
  const cleanCountry = country.trim().slice(0, 80);
  const existing = state.participants.find((p) => p.compactPhone === compactPhone);
  if (existing) {
    existing.phoneNumber = cleanPhone;
    existing.maskedPhone = maskPhone(cleanPhone);
    existing.verified = true;
    existing.updatedAt = nowIso;
    if (cleanName.length >= 2) {
      existing.participantName = cleanName;
    }
    if (cleanCountry) {
      existing.country = cleanCountry;
    }
    return existing;
  }
  const record: ParticipantRow = {
    id: `USR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    phoneNumber: cleanPhone,
    compactPhone,
    maskedPhone: maskPhone(cleanPhone),
    participantName: cleanName,
    country: cleanCountry,
    verified: true,
    registeredAt: nowIso,
    updatedAt: nowIso,
  };
  state.participants.unshift(record);
  return record;
}

function formatNowDisplay(): string {
  const now = new Date();
  const datePart = now.toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  });
  const timePart = now.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return `${datePart} · ${timePart}`;
}

function defaultSeedState(): StoreState {
  return {
    lotteries: [
      {
        id: 'land-cruiser-2024',
        name: 'Toyota Land Cruiser 2024',
        trim: 'VXR 300 Series Twin-Turbo',
        category: 'Flagship SUV',
        image: '/src/assets/images/car_land_cruiser_2024_1795673879265.jpg',
        marketValueEtb: 28500000,
        ticketPriceEtb: 2000,
        serviceFeeEtb: SERVICE_FEE_PER_TICKET_ETB,
        permitNumber: 'NLB-ET-2026-0104',
        inspectionLocation: 'Bole Showroom, Addis Ababa',
        requireFullSoldBeforeDraw: false,
        totalTickets: MAX_PARTICIPANTS_PER_LOTTERY,
        ticketsSold: 1842,
        drawDateIso: '2026-12-15T18:00:00+03:00',
        drawDateDisplay: 'Dec 15, 2026 · 6:00 PM EAT',
        specs: '3.5L V6 Twin-Turbo · Full-Time 4WD · Pearl Leather Interior',
        terms: DEFAULT_LOTTERY_TERMS,
        location: 'Bole Showroom, Addis Ababa',
        operatorEmail: PRIMARY_ADMIN_EMAIL,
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
        serviceFeeEtb: SERVICE_FEE_PER_TICKET_ETB,
        permitNumber: 'NLB-ET-2026-0105',
        inspectionLocation: 'Kazanchis Hub, Addis Ababa',
        requireFullSoldBeforeDraw: false,
        totalTickets: MAX_PARTICIPANTS_PER_LOTTERY,
        ticketsSold: 2110,
        drawDateIso: '2026-12-08T18:00:00+03:00',
        drawDateDisplay: 'Dec 08, 2026 · 6:00 PM EAT',
        specs: '1.6L Turbo Hybrid · Panoramic Sunroof · SmartSense Safety',
        terms: DEFAULT_LOTTERY_TERMS,
        location: 'Kazanchis Hub, Addis Ababa',
        operatorEmail: PRIMARY_ADMIN_EMAIL,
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
        serviceFeeEtb: SERVICE_FEE_PER_TICKET_ETB,
        permitNumber: 'NLB-ET-2026-0106',
        inspectionLocation: 'Bole Showroom, Addis Ababa',
        requireFullSoldBeforeDraw: false,
        totalTickets: MAX_PARTICIPANTS_PER_LOTTERY,
        ticketsSold: 1620,
        drawDateIso: '2026-12-22T18:00:00+03:00',
        drawDateDisplay: 'Dec 22, 2026 · 6:00 PM EAT',
        specs: '3.0L Inline-6 Mild Hybrid · MBUX Dual Display · Air Suspension',
        terms: DEFAULT_LOTTERY_TERMS,
        location: 'Bole Showroom, Addis Ababa',
        operatorEmail: PRIMARY_ADMIN_EMAIL,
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
        serviceFeeEtb: SERVICE_FEE_PER_TICKET_ETB,
        permitNumber: 'NLB-ET-2026-0107',
        inspectionLocation: 'Old Airport Gallery, Addis Ababa',
        requireFullSoldBeforeDraw: false,
        totalTickets: MAX_PARTICIPANTS_PER_LOTTERY,
        ticketsSold: 1490,
        drawDateIso: '2026-12-29T18:00:00+03:00',
        drawDateDisplay: 'Dec 29, 2026 · 6:00 PM EAT',
        specs: '3.0L TwinPower Turbo · Live Cockpit Pro · Adaptive M Chassis',
        terms: DEFAULT_LOTTERY_TERMS,
        location: 'Old Airport Gallery, Addis Ababa',
        operatorEmail: PRIMARY_ADMIN_EMAIL,
        status: 'active',
      },
    ],
    orders: [
      {
        id: 'ORD-94821',
        lotteryId: 'land-cruiser-2024',
        operatorEmail: PRIMARY_ADMIN_EMAIL,
        participantName: 'Abebe Kebede',
        carName: 'Toyota Land Cruiser 2024',
        drawDateDisplay: 'Dec 15, 2026 · 6:00 PM EAT',
        ticketNumbers: ['3-7-1-0', '5-2-9-4'],
        ticketIds: ['TKT-94821-1', 'TKT-94821-2'],
        ticketPriceEtb: 2000,
        serviceFeeEtb: 0,
        totalPaidEtb: 1020,
        phoneNumber: '+251 911 482 910',
        maskedPhone: '+251 911 *** 910',
        prepayId: 'TB-PREPAY-94821-1102',
        telebirrRef: 'TB-884920144',
        checkoutUrl: '/telebirr/checkout/ORD-94821',
        sandboxMode: true,
        purchasedAt: 'Nov 20, 2026 · 14:22',
        paidAt: 'Nov 20, 2026 · 14:22',
        paymentStatus: 'PAID',
        status: 'Draw Scheduled',
      },
      {
        id: 'ORD-93105',
        lotteryId: 'hyundai-tucson-2024',
        operatorEmail: PRIMARY_ADMIN_EMAIL,
        participantName: 'Abebe Kebede',
        carName: 'Hyundai Tucson 2024',
        drawDateDisplay: 'Dec 08, 2026 · 6:00 PM EAT',
        ticketNumbers: ['6-0-2-5'],
        ticketIds: ['TKT-93105-1'],
        ticketPriceEtb: 2000,
        serviceFeeEtb: 0,
        totalPaidEtb: 160,
        phoneNumber: '+251 911 482 910',
        maskedPhone: '+251 911 *** 910',
        prepayId: 'TB-PREPAY-93105-4018',
        telebirrRef: 'TB-879103552',
        checkoutUrl: '/telebirr/checkout/ORD-93105',
        sandboxMode: true,
        purchasedAt: 'Nov 14, 2026 · 09:45',
        paidAt: 'Nov 14, 2026 · 09:45',
        paymentStatus: 'PAID',
        status: 'Draw Scheduled',
      },
      {
        id: 'ORD-94108',
        lotteryId: 'land-cruiser-2024',
        operatorEmail: PRIMARY_ADMIN_EMAIL,
        participantName: 'Dawit Bekele',
        carName: 'Toyota Land Cruiser 2024',
        drawDateDisplay: 'Dec 15, 2026 · 6:00 PM EAT',
        ticketNumbers: ['8-1-4-7'],
        ticketIds: ['TKT-94108-1'],
        ticketPriceEtb: 2000,
        serviceFeeEtb: 0,
        totalPaidEtb: 510,
        phoneNumber: '+251 913 774 621',
        maskedPhone: '+251 913 *** 621',
        prepayId: 'TB-PREPAY-94108-7730',
        telebirrRef: 'TB-881204992',
        checkoutUrl: '/telebirr/checkout/ORD-94108',
        sandboxMode: true,
        purchasedAt: 'Nov 18, 2026 · 11:08',
        paidAt: 'Nov 18, 2026 · 11:08',
        paymentStatus: 'PAID',
        status: 'Draw Scheduled',
      },
      {
        id: 'ORD-92740',
        lotteryId: 'mercedes-gle-2024',
        operatorEmail: PRIMARY_ADMIN_EMAIL,
        participantName: 'Selamawit Tadesse',
        carName: 'Mercedes-Benz GLE 2024',
        drawDateDisplay: 'Dec 22, 2026 · 6:00 PM EAT',
        ticketNumbers: ['9-4-0-1', '2-8-3-6'],
        ticketIds: ['TKT-92740-1', 'TKT-92740-2'],
        ticketPriceEtb: 2000,
        serviceFeeEtb: 0,
        totalPaidEtb: 820,
        phoneNumber: '+251 924 510 388',
        maskedPhone: '+251 924 *** 388',
        prepayId: 'TB-PREPAY-92740-2214',
        telebirrRef: 'TB-874512009',
        checkoutUrl: '/telebirr/checkout/ORD-92740',
        sandboxMode: true,
        purchasedAt: 'Nov 11, 2026 · 16:30',
        paidAt: 'Nov 11, 2026 · 16:30',
        paymentStatus: 'PAID',
        status: 'Draw Scheduled',
      },
      {
        id: 'ORD-91952',
        lotteryId: 'bmw-x5-2024',
        operatorEmail: PRIMARY_ADMIN_EMAIL,
        participantName: 'Mekdes Alemu',
        carName: 'BMW X5 2024',
        drawDateDisplay: 'Dec 29, 2026 · 6:00 PM EAT',
        ticketNumbers: ['1-9-6-4'],
        ticketIds: ['TKT-91952-1'],
        ticketPriceEtb: 2000,
        serviceFeeEtb: 0,
        totalPaidEtb: 360,
        phoneNumber: '+251 917 803 145',
        maskedPhone: '+251 917 *** 145',
        prepayId: 'TB-PREPAY-91952-9015',
        telebirrRef: 'TB-871009384',
        checkoutUrl: '/telebirr/checkout/ORD-91952',
        sandboxMode: true,
        purchasedAt: 'Nov 09, 2026 · 18:15',
        paidAt: 'Nov 09, 2026 · 18:15',
        paymentStatus: 'PAID',
        status: 'Draw Scheduled',
      },
    ],
    smsReceipts: [
      {
        id: 'SMS-9482101',
        orderId: 'ORD-94821',
        lotteryId: 'land-cruiser-2024',
        carName: 'Toyota Land Cruiser 2024',
        participantName: 'Abebe Kebede',
        phoneNumber: '+251 911 482 910',
        maskedPhone: '+251 911 *** 910',
        ticketIds: ['TKT-94821-1', 'TKT-94821-2'],
        combinations: ['[3 - 7 - 1 - 0]', '[5 - 2 - 9 - 4]'],
        telebirrRef: 'TB-884920144',
        amountPaidEtb: 1020,
        message:
          'Tsegaye Car Lottery: Payment PAID via Telebirr (TB-884920144). Ticket ID(s): TKT-94821-1, TKT-94821-2 | Numbers: [3 - 7 - 1 - 0], [5 - 2 - 9 - 4] | Vehicle: Toyota Land Cruiser 2024 | Paid: 1,020 ETB.',
        provider: 'SANDBOX_SMS_GATEWAY',
        status: 'DELIVERED',
        sentAt: 'Nov 20, 2026 · 14:22',
      },
      {
        id: 'SMS-9410801',
        orderId: 'ORD-94108',
        lotteryId: 'land-cruiser-2024',
        carName: 'Toyota Land Cruiser 2024',
        participantName: 'Dawit Bekele',
        phoneNumber: '+251 913 774 621',
        maskedPhone: '+251 913 *** 621',
        ticketIds: ['TKT-94108-1'],
        combinations: ['[8 - 1 - 4 - 7]'],
        telebirrRef: 'TB-881204992',
        amountPaidEtb: 510,
        message:
          'Tsegaye Car Lottery: Payment PAID via Telebirr (TB-881204992). Ticket ID(s): TKT-94108-1 | Numbers: [8 - 1 - 4 - 7] | Vehicle: Toyota Land Cruiser 2024 | Paid: 510 ETB.',
        provider: 'SANDBOX_SMS_GATEWAY',
        status: 'DELIVERED',
        sentAt: 'Nov 18, 2026 · 11:08',
      },
    ],
    winners: [
      {
        id: 'win-1',
        maskedName: 'A***** M.',
        initials: 'AM',
        city: 'Addis Ababa',
        carWon: 'Toyota Land Cruiser 2024',
        ticketNumber: '[4 - 8 - 2 - 9]',
        winningTicketId: 'TKT-88412',
        maskedPhone: '+251 911 *** 204',
        drawDate: 'Oct 28, 2026',
        prizeValueEtb: 28500000,
        auditRef: 'ECL-2026-1028',
      },
      {
        id: 'win-2',
        maskedName: 'B***** T.',
        initials: 'BT',
        city: 'Adama',
        carWon: 'Mercedes-Benz GLE 2024',
        ticketNumber: '[1 - 0 - 5 - 3]',
        winningTicketId: 'TKT-72904',
        maskedPhone: '+251 912 *** 819',
        drawDate: 'Oct 12, 2026',
        prizeValueEtb: 24000000,
        auditRef: 'ECL-2026-1012',
      },
    ],
    auditLogs: [
      {
        drawId: 'ECL-2026-1028',
        vehicle: 'Toyota Land Cruiser 2024',
        drawDate: 'Oct 28, 2026',
        totalPool: 2400,
        winningTicket: '[4 - 8 - 2 - 9]',
        winningTicketId: 'TKT-88412',
        maskedPhone: '+251 911 *** 204',
        verificationHash: '0x9f4a...7c21b8',
        observer: 'Addis Notary & Audit LLP',
      },
      {
        drawId: 'ECL-2026-1012',
        vehicle: 'Mercedes-Benz GLE 2024',
        drawDate: 'Oct 12, 2026',
        totalPool: 2400,
        winningTicket: '[1 - 0 - 5 - 3]',
        winningTicketId: 'TKT-72904',
        maskedPhone: '+251 912 *** 819',
        verificationHash: '0x3b81...e409d1',
        observer: 'Ethio Legal Compliance Board',
      },
    ],
    prizes: [
      {
        prizeId: 'PRZ-2026-1028',
        drawId: 'ECL-2026-1028',
        lotteryId: 'land-cruiser-2024',
        vehicle: 'Toyota Land Cruiser 2024',
        prizeValueEtb: 28500000,
        winningTicketId: 'TKT-88412',
        winningCombination: '4-8-2-9',
        participantName: 'A***** M.',
        phoneNumber: '',
        maskedPhone: '+251 911 *** 204',
        awardedAt: 'Oct 28, 2026 · 6:00 PM',
        claimStatus: 'Handed Over',
      },
      {
        prizeId: 'PRZ-2026-1012',
        drawId: 'ECL-2026-1012',
        lotteryId: 'mercedes-gle-2024',
        vehicle: 'Mercedes-Benz GLE 2024',
        prizeValueEtb: 24000000,
        winningTicketId: 'TKT-72904',
        winningCombination: '1-0-5-3',
        participantName: 'B***** T.',
        phoneNumber: '',
        maskedPhone: '+251 912 *** 819',
        awardedAt: 'Oct 12, 2026 · 6:00 PM',
        claimStatus: 'Handed Over',
      },
      {
        prizeId: 'PRZ-2026-0925',
        drawId: 'ECL-2026-0925',
        lotteryId: 'hyundai-tucson-2024',
        vehicle: 'Hyundai Tucson 2024',
        prizeValueEtb: 9600000,
        winningTicketId: 'TKT-63118',
        winningCombination: '7-3-9-6',
        participantName: 'S***** K.',
        phoneNumber: '',
        maskedPhone: '+251 922 *** 541',
        awardedAt: 'Sep 25, 2026 · 6:00 PM',
        claimStatus: 'Handed Over',
      },
      {
        prizeId: 'PRZ-2026-0904',
        drawId: 'ECL-2026-0904',
        lotteryId: 'bmw-x5-2024',
        vehicle: 'BMW X5 2024',
        prizeValueEtb: 22800000,
        winningTicketId: 'TKT-50947',
        winningCombination: '2-6-1-8',
        participantName: 'D***** G.',
        phoneNumber: '',
        maskedPhone: '+251 918 *** 332',
        awardedAt: 'Sep 04, 2026 · 6:00 PM',
        claimStatus: 'Verification Pending',
      },
    ],
    drawResults: [
      {
        id: 'ECL-2026-1028-R3',
        drawId: 'ECL-2026-1028',
        lotteryId: 'land-cruiser-2024',
        vehicle: 'Toyota Land Cruiser 2024',
        roundNumber: 3,
        sequence: [4, 8, 2, 9],
        combination: '4-8-2-9',
        displayCombination: '[4 - 8 - 2 - 9]',
        outcomeStatus: 'REGISTERED_MATCH',
        winningTicketId: 'TKT-88412',
        participantName: 'A***** M.',
        maskedPhone: '+251 911 *** 204',
        timestampIso: '2026-10-28T18:00:00+03:00',
        timestampDisplay: 'Oct 28, 2026 · 6:00 PM',
      },
      {
        id: 'ECL-2026-1028-R2',
        drawId: 'ECL-2026-1028',
        lotteryId: 'land-cruiser-2024',
        vehicle: 'Toyota Land Cruiser 2024',
        roundNumber: 2,
        sequence: [9, 1, 7, 3],
        combination: '9-1-7-3',
        displayCombination: '[9 - 1 - 7 - 3]',
        outcomeStatus: 'UNREGISTERED_REDRAW',
        timestampIso: '2026-10-28T17:58:00+03:00',
        timestampDisplay: 'Oct 28, 2026 · 5:58 PM',
      },
      {
        id: 'ECL-2026-1028-R1',
        drawId: 'ECL-2026-1028',
        lotteryId: 'land-cruiser-2024',
        vehicle: 'Toyota Land Cruiser 2024',
        roundNumber: 1,
        sequence: [0, 5, 6, 2],
        combination: '0-5-6-2',
        displayCombination: '[0 - 5 - 6 - 2]',
        outcomeStatus: 'UNREGISTERED_REDRAW',
        timestampIso: '2026-10-28T17:56:00+03:00',
        timestampDisplay: 'Oct 28, 2026 · 5:56 PM',
      },
      {
        id: 'ECL-2026-1012-R3',
        drawId: 'ECL-2026-1012',
        lotteryId: 'mercedes-gle-2024',
        vehicle: 'Mercedes-Benz GLE 2024',
        roundNumber: 3,
        sequence: [1, 0, 5, 3],
        combination: '1-0-5-3',
        displayCombination: '[1 - 0 - 5 - 3]',
        outcomeStatus: 'REGISTERED_MATCH',
        winningTicketId: 'TKT-72904',
        participantName: 'B***** T.',
        maskedPhone: '+251 912 *** 819',
        timestampIso: '2026-10-12T18:00:00+03:00',
        timestampDisplay: 'Oct 12, 2026 · 6:00 PM',
      },
      {
        id: 'ECL-2026-0925-R3',
        drawId: 'ECL-2026-0925',
        lotteryId: 'hyundai-tucson-2024',
        vehicle: 'Hyundai Tucson 2024',
        roundNumber: 3,
        sequence: [7, 3, 9, 6],
        combination: '7-3-9-6',
        displayCombination: '[7 - 3 - 9 - 6]',
        outcomeStatus: 'REGISTERED_MATCH',
        winningTicketId: 'TKT-63118',
        participantName: 'S***** K.',
        maskedPhone: '+251 922 *** 541',
        timestampIso: '2026-09-25T18:00:00+03:00',
        timestampDisplay: 'Sep 25, 2026 · 6:00 PM',
      },
    ],
    participants: [],
    operatorAuditLogs: [],
    operatorNotifications: [],
    customerMessages: [],
    operatorApplications: [],
    drawLocks: {},
    latestDraw: null,
  };
}

function ensureStore(): StoreState {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(STORE_FILE)) {
    const seeded = defaultSeedState();
    fs.writeFileSync(STORE_FILE, JSON.stringify(seeded, null, 2), 'utf-8');
    return seeded;
  }
  const raw = fs.readFileSync(STORE_FILE, 'utf-8');
  const parsed = JSON.parse(raw) as Partial<StoreState>;
  const seeded = defaultSeedState();
  const state: StoreState = {
    lotteries: Array.isArray(parsed.lotteries) ? parsed.lotteries : seeded.lotteries,
    orders: Array.isArray(parsed.orders) ? parsed.orders : seeded.orders,
    smsReceipts: Array.isArray(parsed.smsReceipts) ? parsed.smsReceipts : seeded.smsReceipts,
    winners: Array.isArray(parsed.winners) ? parsed.winners : seeded.winners,
    auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : seeded.auditLogs,
    prizes: Array.isArray(parsed.prizes) ? parsed.prizes : seeded.prizes,
    drawResults: Array.isArray(parsed.drawResults) ? parsed.drawResults : seeded.drawResults,
    participants: Array.isArray(parsed.participants) ? parsed.participants : seeded.participants,
    operatorAuditLogs: Array.isArray(parsed.operatorAuditLogs) ? parsed.operatorAuditLogs : [],
    operatorNotifications: Array.isArray(parsed.operatorNotifications)
      ? parsed.operatorNotifications
      : [],
    customerMessages: Array.isArray(parsed.customerMessages) ? parsed.customerMessages : [],
    operatorApplications: Array.isArray(parsed.operatorApplications)
      ? parsed.operatorApplications
      : [],
    drawLocks:
      parsed.drawLocks && typeof parsed.drawLocks === 'object'
        ? parsed.drawLocks
        : {},
    latestDraw: parsed.latestDraw ?? null,
  };
  for (const lottery of state.lotteries) {
    if (typeof lottery.terms !== 'string' || !lottery.terms.trim()) {
      lottery.terms = DEFAULT_LOTTERY_TERMS;
    }
    lottery.totalTickets = Math.min(
      MAX_PARTICIPANTS_PER_LOTTERY,
      Math.max(1, Math.floor(Number(lottery.totalTickets) || MAX_PARTICIPANTS_PER_LOTTERY))
    );
    lottery.startingTicketNumber = '0001';
  }
  return state;
}

function writeStore(state: StoreState): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(STORE_FILE, JSON.stringify(state, null, 2), 'utf-8');
}

function getTakenCombinations(state: StoreState, lotteryId: string): Set<string> {
  const taken = new Set<string>();
  for (const order of state.orders) {
    if (order.lotteryId !== lotteryId || !isPaidOrder(order)) continue;
    for (const combo of order.ticketNumbers || []) {
      const parsed = parseCombination(combo);
      if (parsed) taken.add(formatCanonical(parsed));
    }
  }
  return taken;
}

function getPendingCombinations(state: StoreState, lotteryId: string): Set<string> {
  const pending = new Set<string>();
  for (const order of state.orders) {
    if (order.lotteryId !== lotteryId || !isPendingOrder(order)) continue;
    for (const combo of order.ticketNumbers || []) {
      const parsed = parseCombination(combo);
      if (parsed) pending.add(formatCanonical(parsed));
    }
  }
  return pending;
}

function buildTakenCombinationsMap(state: StoreState): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  for (const lot of state.lotteries) {
    map[lot.id] = Array.from(getTakenCombinations(state, lot.id)).sort();
  }
  return map;
}

function buildPendingCombinationsMap(state: StoreState): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  for (const lot of state.lotteries) {
    map[lot.id] = Array.from(getPendingCombinations(state, lot.id)).sort();
  }
  return map;
}

const ALL_DISTINCT_COMBOS_SERVER: string[] = (() => {
  const list: string[] = [];
  for (let a = MIN_PICK_DIGIT; a <= MAX_PICK_DIGIT; a++) {
    for (let b = MIN_PICK_DIGIT; b <= MAX_PICK_DIGIT; b++) {
      if (b === a) continue;
      for (let c = MIN_PICK_DIGIT; c <= MAX_PICK_DIGIT; c++) {
        if (c === a || c === b) continue;
        for (let d = MIN_PICK_DIGIT; d <= MAX_PICK_DIGIT; d++) {
          if (d === a || d === b || d === c) continue;
          list.push(`${a}-${b}-${c}-${d}`);
        }
      }
    }
  }
  return list;
})();

function hashLotterySeedServer(lotteryId: string): number {
  let h = 2166136261;
  for (let i = 0; i < lotteryId.length; i++) {
    h ^= lotteryId.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % ALL_DISTINCT_COMBOS_SERVER.length;
}

function getBlockedDrawCombinations(state: StoreState, lotteryId: string): Set<string> {
  const taken = getTakenCombinations(state, lotteryId);
  const pending = getPendingCombinations(state, lotteryId);
  const blocked = new Set<string>([...taken, ...pending]);
  const lottery = state.lotteries.find((l) => l.id === lotteryId);
  if (!lottery) return blocked;

  const cap = Math.min(
    Math.max(1, lottery.totalTickets || MAX_PARTICIPANTS_PER_LOTTERY),
    MAX_PARTICIPANTS_PER_LOTTERY
  );
  const realCount = blocked.size;
  const totalCombos = ALL_DISTINCT_COMBOS_SERVER.length;
  const seed = hashLotterySeedServer(lotteryId || 'ethio-car');
  const stride = 1999;
  const catalogRemainder: string[] = [];
  const neededRemainder = Math.max(0, cap - realCount);
  for (let k = 0; k < totalCombos && catalogRemainder.length < neededRemainder; k++) {
    const combo = ALL_DISTINCT_COMBOS_SERVER[(seed + k * stride) % totalCombos];
    if (!blocked.has(combo)) {
      catalogRemainder.push(combo);
    }
  }
  const preSoldNeeded = Math.min(
    catalogRemainder.length,
    Math.max(0, Math.min(cap, lottery.ticketsSold || 0) - taken.size)
  );
  const len = catalogRemainder.length;
  for (let j = 0; j < len; j++) {
    if (
      preSoldNeeded > 0 &&
      Math.floor(((j + 1) * preSoldNeeded) / len) > Math.floor((j * preSoldNeeded) / len)
    ) {
      blocked.add(catalogRemainder[j]);
    }
  }
  return blocked;
}

let txQueue: Promise<unknown> = Promise.resolve();
function withTxLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = txQueue.then(fn, fn);
  txQueue = next.catch(() => {});
  return next;
}

function inspectReceiptMagicBytes(
  buf: Buffer
): { ext: '.png' | '.jpg'; mimeType: 'image/png' | 'image/jpeg' } | null {
  if (!buf || buf.length < 4 || buf.length > MAX_RECEIPT_SIZE_BYTES) {
    return null;
  }
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: '.png', mimeType: 'image/png' };
  }
  // JPEG signature: FF D8 FF
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: '.jpg', mimeType: 'image/jpeg' };
  }
  return null;
}

function sanitizeOriginalFilename(rawName: string): string {
  const base = path.basename(String(rawName || 'receipt.png')).replace(/[^\w.\- ]+/g, '_').trim();
  return (base || 'receipt.png').slice(0, 120);
}

function hashString32Server(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function ticketNumberToDistinctDigitsServer(
  ticketNumRaw: string
): [number, number, number, number] {
  const n = Number(String(ticketNumRaw).replace(/^#/, '')) || 1;
  const idx = ((Math.max(1, n) - 1) * 7 + 13) % ALL_DISTINCT_COMBOS_SERVER.length;
  const parts = ALL_DISTINCT_COMBOS_SERVER[idx].split('-').map(Number);
  return [parts[0], parts[1], parts[2], parts[3]];
}

function getTakenTicketNumbersServer(state: StoreState, lotteryId: string): Set<string> {
  const taken = new Set<string>();
  for (const order of state.orders) {
    if (order.lotteryId !== lotteryId || !isPaidOrder(order)) continue;
    for (let i = 0; i < (order.ticketNumbers || []).length; i++) {
      const fromNum = parseTicketNumber001To2000Server(order.ticketNumbers[i]);
      if (fromNum) {
        taken.add(fromNum);
        continue;
      }
      const fromIdx = parseTicketNumber001To2000Server(order.ticketIndexNumbers?.[i]);
      if (fromIdx) taken.add(fromIdx);
    }
  }
  return taken;
}

function getPendingTicketNumbersServer(state: StoreState, lotteryId: string): Set<string> {
  const pending = new Set<string>();
  for (const order of state.orders) {
    if (order.lotteryId !== lotteryId || !isPendingOrder(order)) continue;
    for (let i = 0; i < (order.ticketNumbers || []).length; i++) {
      const fromNum = parseTicketNumber001To2000Server(order.ticketNumbers[i]);
      if (fromNum) {
        pending.add(fromNum);
        continue;
      }
      const fromIdx = parseTicketNumber001To2000Server(order.ticketIndexNumbers?.[i]);
      if (fromIdx) pending.add(fromIdx);
    }
  }
  return pending;
}

function buildTakenTicketNumbersMap(state: StoreState): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  for (const lot of state.lotteries) {
    map[lot.id] = Array.from(getTakenTicketNumbersServer(state, lot.id)).sort();
  }
  return map;
}

function buildPendingTicketNumbersMap(state: StoreState): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  for (const lot of state.lotteries) {
    map[lot.id] = Array.from(getPendingTicketNumbersServer(state, lot.id)).sort();
  }
  return map;
}

function computeGridSoldTicketNumbersServer(
  state: StoreState,
  lottery: LotteryRow
): Set<string> {
  const cap = Math.min(
    Math.max(1, lottery.totalTickets || MAX_PARTICIPANTS_PER_LOTTERY),
    MAX_PARTICIPANTS_PER_LOTTERY
  );
  const gridTotal = Math.min(cap, TICKET_GRID_MAX);
  const realPaid = getTakenTicketNumbersServer(state, lottery.id);
  const pending = getPendingTicketNumbersServer(state, lottery.id);
  const soldTickets = Math.min(cap, Math.max(0, Number(lottery.ticketsSold || 0)));
  const remainingCap = Math.max(0, cap - soldTickets);
  const maxSoldInGrid = Math.max(0, gridTotal - Math.min(gridTotal, remainingCap));
  const scaledTarget = Math.min(
    maxSoldInGrid,
    Math.round((soldTickets / cap) * gridTotal)
  );
  const preSoldNeeded = Math.max(0, scaledTarget - realPaid.size);

  const soldSet = new Set<string>(realPaid);
  if (preSoldNeeded <= 0) return soldSet;

  const openPool: string[] = [];
  for (let i = 1; i <= gridTotal; i++) {
    const label = formatTicketNumber3Server(i);
    if (!realPaid.has(label) && !pending.has(label)) {
      openPool.push(label);
    }
  }
  const remLen = openPool.length;
  if (remLen === 0) return soldSet;

  const count = Math.min(remLen, preSoldNeeded);
  const seed = hashString32Server(lottery.id || 'ethio-car') % remLen;
  for (let j = 0; j < remLen; j++) {
    if (Math.floor(((j + 1) * count) / remLen) > Math.floor((j * count) / remLen)) {
      soldSet.add(openPool[(seed + j) % remLen]);
    }
  }
  return soldSet;
}

function parseJsonStringArrayField(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x || '').trim()).filter(Boolean);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed.map((x) => String(x || '').trim()).filter(Boolean);
        }
      } catch {
        return [];
      }
    }
    return trimmed
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
  }
  return [];
}

function verifyTelebirrSignature(
  req: Request,
  rawBody: Buffer | undefined,
  bodyObj: Record<string, unknown>
): boolean {
  const sig = String(
    req.header('x-telebirr-signature') || bodyObj.sign || ''
  ).trim();
  if (isEffectiveSandboxMode()) {
    if (!TELEBIRR_WEBHOOK_SECRET || !sig) return true;
  } else if (!TELEBIRR_WEBHOOK_SECRET || !sig) {
    return false;
  }
  const expected = crypto
    .createHmac('sha256', TELEBIRR_WEBHOOK_SECRET)
    .update(rawBody || Buffer.from(JSON.stringify(bodyObj)))
    .digest('hex');
  const sigBuf = Buffer.from(sig.toLowerCase());
  const expBuf = Buffer.from(expected.toLowerCase());
  return sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);
}

async function dispatchEthioSmsReceipt(order: OrderRow): Promise<SmsReceiptRow> {
  const phone = normalizeEthioPhone(order.phoneNumber);
  const ticketIds = order.ticketIds || [];
  const combos = (order.ticketNumbers || []).map(formatBracket);
  const message =
    `Tsegaye Car Lottery: Payment PAID via Telebirr (${order.telebirrRef}). ` +
    `Ticket ID(s): ${ticketIds.join(', ')} | ` +
    `Numbers: ${combos.join(', ')} | ` +
    `Vehicle: ${order.carName} | Paid: ${Number(order.totalPaidEtb).toLocaleString('en-US')} ETB.`;

  let provider = isEffectiveSandboxMode() ? 'SANDBOX_SMS_GATEWAY' : 'ETHIO_SMS_GATEWAY';

  if (ETHIO_SMS_GATEWAY_URL && ETHIO_SMS_API_KEY) {
    try {
      const resp = await fetch(ETHIO_SMS_GATEWAY_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ETHIO_SMS_API_KEY}`,
        },
        body: JSON.stringify({
          to: phone.replace(/\s+/g, ''),
          sender_id: ETHIO_SMS_SENDER_ID,
          message,
        }),
      });
      if (resp.ok) {
        provider = 'ETHIO_SMS_GATEWAY';
      }
    } catch {
      provider = 'ETHIO_SMS_GATEWAY_FALLBACK';
    }
  }

  return {
    id: `SMS-${String(Date.now()).slice(-7)}`,
    orderId: order.id,
    lotteryId: order.lotteryId,
    carName: order.carName,
    participantName: order.participantName,
    phoneNumber: phone,
    maskedPhone: order.maskedPhone || maskPhone(phone),
    ticketIds,
    combinations: combos,
    telebirrRef: order.telebirrRef,
    amountPaidEtb: order.totalPaidEtb,
    message,
    provider,
    status: 'DELIVERED',
    sentAt: formatNowDisplay(),
  };
}

function sampleDistinctDigits(): [number, number, number, number] {
  const pool = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  return [pool[0], pool[1], pool[2], pool[3]];
}

function pickUnregisteredDigits(
  taken: Set<string>,
  exclude?: Set<string>
): [number, number, number, number] {
  for (let attempt = 0; attempt < 2500; attempt++) {
    const d = sampleDistinctDigits();
    const key = formatCanonical(d);
    if (!taken.has(key) && (!exclude || !exclude.has(key))) return d;
  }
  for (let a = MIN_PICK_DIGIT; a <= MAX_PICK_DIGIT; a++) {
    for (let b = MIN_PICK_DIGIT; b <= MAX_PICK_DIGIT; b++) {
      if (b === a) continue;
      for (let c = MIN_PICK_DIGIT; c <= MAX_PICK_DIGIT; c++) {
        if (c === a || c === b) continue;
        for (let d = MIN_PICK_DIGIT; d <= MAX_PICK_DIGIT; d++) {
          if (d === a || d === b || d === c) continue;
          const key = `${a}-${b}-${c}-${d}`;
          if (!taken.has(key) && (!exclude || !exclude.has(key))) return [a, b, c, d];
        }
      }
    }
  }
  return [0, 1, 2, 3];
}

function getWonExclusionSets(state: StoreState): {
  wonTicketIds: Set<string>;
  wonPhoneKeys: Set<string>;
} {
  const wonTicketIds = new Set<string>();
  const wonPhoneKeys = new Set<string>();

  for (const prize of state.prizes || []) {
    if (prize.winningTicketId) wonTicketIds.add(prize.winningTicketId);
    const pKey = normalizePhoneKey(prize.phoneNumber);
    if (pKey) wonPhoneKeys.add(pKey);
  }
  for (const winner of state.winners || []) {
    if (winner.winningTicketId) wonTicketIds.add(winner.winningTicketId);
  }
  if (wonTicketIds.size > 0) {
    for (const order of state.orders || []) {
      const tIds = order.ticketIds || [];
      if (tIds.some((tid) => wonTicketIds.has(tid))) {
        const key = normalizePhoneKey(order.phoneNumber);
        if (key) wonPhoneKeys.add(key);
      }
    }
  }
  return { wonTicketIds, wonPhoneKeys };
}

function collectRegisteredPoolEntries(
  state: StoreState,
  lotteryId?: string,
  excludeRepeatWinners = true
): RegisteredPoolEntry[] {
  const entries: RegisteredPoolEntry[] = [];

  const { wonTicketIds, wonPhoneKeys } = excludeRepeatWinners
    ? getWonExclusionSets(state)
    : { wonTicketIds: new Set<string>(), wonPhoneKeys: new Set<string>() };

  for (const order of state.orders) {
    if (!isPaidOrder(order)) continue;
    if (lotteryId && order.lotteryId !== lotteryId) continue;
    const phoneKey = normalizePhoneKey(order.phoneNumber);
    if (excludeRepeatWinners && phoneKey && wonPhoneKeys.has(phoneKey)) continue;
    const participant = state.participants.find(
      (row) => normalizePhoneKey(row.phoneNumber) === phoneKey
    );
    const country = order.country || participant?.country || '';
    const location = order.location || participant?.location || '';

    for (let i = 0; i < (order.ticketNumbers || []).length; i++) {
      const rawTicket = order.ticketNumbers[i];
      const ticketNum = parseTicketNumber001To2000Server(rawTicket);
      const ticketIndexNumber = parseTicketNumber001To2000Server(
        order.ticketIndexNumbers?.[i]
      );
      const issuedTicketNumber = ticketNum || ticketIndexNumber || '';
      const parsed = ticketNum
        ? ticketNumberToDistinctDigitsServer(ticketNum)
        : ticketIndexNumber
          ? ticketNumberToDistinctDigitsServer(ticketIndexNumber)
          : parseCombination(rawTicket);
      if (!parsed) continue;
      const ticketId =
        order.ticketIds?.[i] ||
        `TKT-${String(order.id || '90000').replace(/^ORD-/, '')}-${i + 1}`;
      if (excludeRepeatWinners && wonTicketIds.has(ticketId)) continue;

      entries.push({
        orderId: order.id,
        lotteryId: order.lotteryId,
        vehicle: order.carName,
        drawDateDisplay: order.drawDateDisplay,
        ticketId,
        ticketNumber: issuedTicketNumber,
        combination: ticketNum ? `#${ticketNum}` : formatCanonical(parsed),
        digits: parsed,
        participantName: order.participantName || 'Verified Participant',
        phoneNumber: order.phoneNumber || '',
        maskedPhone: order.maskedPhone || maskPhone(order.phoneNumber),
        country,
        location,
      });
    }
  }
  return entries;
}

function recordOneSpinWinner(
  state: StoreState,
  lottery: LotteryRow,
  picked: RegisteredPoolEntry,
  lockedCount: number,
  actorEmail: string,
  observer: string,
  winnerCity: string,
  backupWinner = false
): Record<string, unknown> {
  const now = new Date();
  const year = now.getFullYear();
  const drawNum = crypto.randomBytes(4).toString('hex').toUpperCase();
  const drawId = `ECL-${year}-${drawNum}`;
  const verificationHash = `0x${crypto.randomBytes(16).toString('hex')}`;
  const drawDate = now.toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  });
  const timestampIso = now.toISOString();
  const timestampDisplay = `${drawDate} · ${now.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })}`;
  const participantName = picked.participantName || 'Verified Participant';
  const city = winnerCity.trim() || 'Location pending confirmation';
  const winnerRecord: WinnerRow = {
    id: `win-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    maskedName: participantName,
    participantName,
    initials: participantName.split(/\s+/).map((part) => part[0]?.toUpperCase() || '').join('').slice(0, 2) || 'EW',
    city,
    carWon: lottery.name,
    ticketNumber: picked.combination,
    winningTicketId: picked.ticketId,
    maskedPhone: picked.maskedPhone,
    drawDate,
    prizeValueEtb: lottery.marketValueEtb,
    auditRef: drawId,
  };
  const auditRecord: AuditLogRow = {
    drawId,
    vehicle: lottery.name,
    drawDate,
    drawTimestamp: timestampIso,
    totalPool: lockedCount,
    winningTicket: picked.combination,
    winningTicketId: picked.ticketId,
    maskedPhone: picked.maskedPhone,
    verificationHash,
    observer,
    actorEmail,
    lockedParticipantCount: lockedCount,
  };
  const prizeRecord: PrizeRow = {
    prizeId: `PRZ-${year}-${drawNum}`,
    drawId,
    lotteryId: lottery.id,
    vehicle: lottery.name,
    prizeValueEtb: lottery.marketValueEtb,
    winningTicketId: picked.ticketId,
    winningCombination: picked.combination,
    participantName,
    phoneNumber: normalizePhoneKey(picked.phoneNumber) || picked.phoneNumber,
    maskedPhone: picked.maskedPhone,
    awardedAt: timestampDisplay,
    claimStatus: 'Assigned',
  };
  const roundResult: DrawResultRow = {
    id: `${drawId}-R1`,
    drawId,
    lotteryId: lottery.id,
    vehicle: lottery.name,
    roundNumber: 1,
    sequence: picked.digits,
    combination: picked.combination,
    displayCombination: formatBracket(picked.combination),
    outcomeStatus: 'REGISTERED_MATCH',
    winningTicketId: picked.ticketId,
    participantName,
    maskedPhone: picked.maskedPhone,
    timestampIso,
    timestampDisplay,
    lockedParticipantCount: lockedCount,
    actorEmail,
    backupWinner,
  };
  const latestDraw: LatestDrawRow = {
    drawType: 'ONE_SPIN',
    drawId,
    lotteryId: lottery.id,
    vehicle: lottery.name,
    drawDate,
    round1Sequence: picked.digits,
    round2Sequence: picked.digits,
    round3Sequence: picked.digits,
    winningCombination: picked.combination,
    winningTicketId: picked.ticketId,
    participantName,
    maskedPhone: picked.maskedPhone,
    verificationHash,
    drawTimestamp: timestampIso,
    lockedParticipantCount: lockedCount,
    actorEmail,
    observer,
    winnerCity: city,
    winnerImage: lottery.image,
  };
  if (!backupWinner) lottery.status = 'drawn';
  state.winners.unshift(winnerRecord);
  state.auditLogs.unshift(auditRecord);
  state.prizes.unshift(prizeRecord);
  state.drawResults.unshift(roundResult);
  state.latestDraw = latestDraw;
  return {
    ...latestDraw,
    phoneNumber: picked.phoneNumber,
    winnerCity: city,
    winnerRecord,
    auditRecord,
    prizeRecord: sanitizePrize(prizeRecord),
    roundResults: [roundResult],
    backupWinner,
  };
}

function recordDigitByDigitDrawServer(
  state: StoreState,
  lottery: LotteryRow,
  draw: DigitByDigitDraw<RegisteredPoolEntry>,
  lockedCount: number,
  actorEmail: string,
  observer: string,
  winnerCity: string
): Record<string, unknown> {
  const now = new Date();
  const year = now.getFullYear();
  const drawId = `ECL-${year}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const verificationHash = `0x${crypto.randomBytes(16).toString('hex')}`;
  const drawDate = now.toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  });
  const timestampIso = now.toISOString();
  const timestampDisplay = `${drawDate} · ${now.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })}`;
  const city = winnerCity.trim() || 'Addis Ababa';
  const winnerRecords: WinnerRow[] = [];
  const auditRecords: AuditLogRow[] = [];
  const prizeRecords: PrizeRow[] = [];
  const prizeWinners: Array<Record<string, unknown>> = [];

  for (const winner of draw.winners) {
    const entry = winner.entry;
    const prizeValueEtb = winner.place === 1 ? lottery.marketValueEtb : winner.valueEtb || 0;
    const winnerRecord: WinnerRow = {
      id: `win-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      maskedName: entry.participantName || 'Verified Participant',
      participantName: entry.participantName || 'Verified Participant',
      initials:
        entry.participantName
          .split(/\s+/)
          .map((part) => part[0]?.toUpperCase() || '')
          .join('')
          .slice(0, 2) || 'EW',
      city,
      country: entry.country || '',
      location: entry.location || '',
      carWon: winner.title,
      prizeTier: winner.rank,
      prizeTierAm: winner.rankAm,
      prizeTitle: winner.title,
      prizeTitleAm: winner.titleAm,
      ticketNumber: winner.ticketNumber,
      winningTicketId: entry.ticketId,
      maskedPhone: entry.maskedPhone,
      drawDate,
      prizeValueEtb,
      auditRef: drawId,
    };
    const auditRecord: AuditLogRow = {
      drawId,
      vehicle: lottery.name,
      drawDate,
      drawTimestamp: timestampIso,
      totalPool: lockedCount,
      winningTicket: winner.ticketNumber,
      winningTicketId: entry.ticketId,
      maskedPhone: entry.maskedPhone,
      verificationHash,
      observer,
      actorEmail,
      lockedParticipantCount: lockedCount,
      prizeTier: winner.rank,
    };
    const prizeRecord: PrizeRow = {
      prizeId: `PRZ-${year}-${drawId.slice(-8)}-${winner.place}`,
      drawId,
      lotteryId: lottery.id,
      vehicle: lottery.name,
      prizeTier: winner.rank,
      prizeTierAm: winner.rankAm,
      prizeTitle: winner.title,
      prizeTitleAm: winner.titleAm,
      prizeValueEtb,
      winningTicketId: entry.ticketId,
      winningCombination: winner.ticketNumber,
      ticketNumber: winner.ticketNumber,
      participantName: entry.participantName,
      country: entry.country,
      location: entry.location,
      phoneNumber: normalizePhoneKey(entry.phoneNumber) || entry.phoneNumber,
      maskedPhone: entry.maskedPhone,
      awardedAt: timestampDisplay,
      claimStatus: 'Assigned',
    };
    winnerRecords.push(winnerRecord);
    auditRecords.push(auditRecord);
    prizeRecords.push(prizeRecord);
    prizeWinners.push({
      place: winner.place,
      prizeTier: winner.rank,
      prizeTierAm: winner.rankAm,
      prizeTitle: winner.title,
      prizeTitleAm: winner.titleAm,
      prizeValueEtb,
      ticketNumber: winner.ticketNumber,
      winningTicketId: entry.ticketId,
      participantName: entry.participantName,
      maskedPhone: entry.maskedPhone,
      country: entry.country || '',
      location: entry.location || '',
      sequence: winner.sequence,
    });
  }

  const roundResults: DrawResultRow[] = draw.attempts.map((attempt) => ({
    id: `${drawId}-A${attempt.attemptNumber}`,
    drawId,
    lotteryId: lottery.id,
    vehicle: lottery.name,
    roundNumber: attempt.place,
    attemptNumber: attempt.attemptNumber,
    prizeTier: attempt.prizeTier,
    prizeTierAm: attempt.prizeTierAm,
    sequence: attempt.sequence,
    combination: attempt.ticketNumber,
    displayCombination: `#${attempt.ticketNumber}`,
    outcomeStatus: attempt.outcomeStatus,
    redrawReason: attempt.redrawReason,
    winningTicketId: attempt.winningTicketId,
    participantName: attempt.participantName,
    maskedPhone: attempt.maskedPhone,
    country: attempt.country,
    location: attempt.location,
    timestampIso: attempt.timestampIso,
    timestampDisplay,
    lockedParticipantCount: lockedCount,
    actorEmail,
  }));
  const primary = prizeWinners[0] as Record<string, unknown>;
  const latestDraw: LatestDrawRow = {
    drawType: 'DIGIT_BY_DIGIT',
    drawId,
    lotteryId: lottery.id,
    vehicle: lottery.name,
    drawDate,
    round1Sequence: draw.attempts[0].sequence,
    round2Sequence: draw.attempts[Math.min(1, draw.attempts.length - 1)].sequence,
    round3Sequence: primary.sequence as [number, number, number, number],
    winningCombination: String(primary.ticketNumber),
    winningTicketId: String(primary.winningTicketId),
    participantName: String(primary.participantName),
    maskedPhone: String(primary.maskedPhone),
    country: String(primary.country || ''),
    location: String(primary.location || ''),
    verificationHash,
    drawTimestamp: timestampIso,
    lockedParticipantCount: lockedCount,
    actorEmail,
    observer,
    winnerCity: city,
    winnerImage: lottery.image,
    prizeWinners,
    drawAttempts: draw.attempts,
  };
  lottery.status = 'drawn';
  state.winners.unshift(...winnerRecords);
  state.auditLogs.unshift(...auditRecords);
  state.prizes.unshift(...prizeRecords);
  state.drawResults.unshift(...roundResults);
  state.latestDraw = latestDraw;

  return {
    ...latestDraw,
    winnerCity: city,
    winnerRecord: winnerRecords[0],
    winnerRecords,
    auditRecord: auditRecords[0],
    auditRecords,
    prizeRecord: prizeRecords[0],
    prizeRecords,
    prizeWinners,
    roundResults,
    drawAttempts: draw.attempts,
  };
}

let firebaseCertCache: { expiresAtMs: number; certs: Record<string, string> } = {
  expiresAtMs: 0,
  certs: {},
};

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  if (Date.now() < firebaseCertCache.expiresAtMs && Object.keys(firebaseCertCache.certs).length > 0) {
    return firebaseCertCache.certs;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('Unable to load Firebase signing certificates.');
  }
  const cacheHeader = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheHeader.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  const certs = (await resp.json()) as Record<string, string>;
  firebaseCertCache = {
    expiresAtMs: Date.now() + Math.max(60, maxAgeSec) * 1000,
    certs,
  };
  return certs;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const buf = Buffer.from(padded, 'base64');
  return JSON.parse(buf.toString('utf8')) as T;
}

async function firestoreDocExistsForUser(
  collectionName: 'admins' | 'companies',
  uid: string,
  idToken: string
): Promise<boolean> {
  if (!FIREBASE_PROJECT_ID || !uid) return false;
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      FIREBASE_PROJECT_ID
    )}/databases/${encodeURIComponent(
      FIREBASE_DATABASE_ID || '(default)'
    )}/documents/${collectionName}/${encodeURIComponent(uid)}`;
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    return resp.ok;
  } catch {
    return false;
  }
}

type StaffAuthResult =
  | {
      ok: true;
      uid: string;
      email: string;
      isAdmin: boolean;
      authMethod: 'firebase' | 'operator_session';
      operator?: OperatorApplicationRow;
    }
  | { ok: false; status: 401 | 403; detail: string; code?: string };

async function verifyFirebaseStaffToken(req: Request): Promise<StaffAuthResult> {
  const authHeader = String(req.headers.authorization || '').trim();
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match || !match[1]) {
    return {
      ok: false,
      status: 401,
      detail: 'Authentication required. Only authorized Lottery Operators or Admins may perform this action.',
    };
  }
  const token = match[1].trim();
  const parts = token.split('.');
  if (parts.length !== 3) {
    return { ok: false, status: 401, detail: 'Invalid authentication token format.' };
  }

  try {
    const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(parts[0]);
    const payload = decodeBase64UrlJson<{
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      email?: string;
      email_verified?: boolean;
    }>(parts[1]);

    if (header.alg !== 'RS256' || !header.kid) {
      return { ok: false, status: 401, detail: 'Unsupported authentication token algorithm.' };
    }

    const certs = await getFirebasePublicCerts();
    const certPem = certs[header.kid];
    if (!certPem) {
      return { ok: false, status: 401, detail: 'Unknown authentication signing key.' };
    }

    const signingInput = `${parts[0]}.${parts[1]}`;
    const sigBuf = Buffer.from(parts[2].replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    const verifiedSig = crypto
      .createVerify('RSA-SHA256')
      .update(signingInput)
      .verify(certPem, sigBuf);

    if (!verifiedSig) {
      return { ok: false, status: 401, detail: 'Invalid authentication signature.' };
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (
      !FIREBASE_PROJECT_ID ||
      payload.aud !== FIREBASE_PROJECT_ID ||
      payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}` ||
      !payload.sub ||
      Number(payload.exp || 0) <= nowSec ||
      Number(payload.iat || 0) > nowSec + 300
    ) {
      return { ok: false, status: 401, detail: 'Authentication token is expired or invalid for this project.' };
    }

    if (!payload.email_verified || !payload.email) {
      return { ok: false, status: 403, detail: 'Verified Google email required.' };
    }

    const email = String(payload.email).trim().toLowerCase();
    const uid = String(payload.sub).trim();

    const isAdmin =
      email === PRIMARY_ADMIN_EMAIL ||
      EXTRA_ADMIN_EMAILS.has(email) ||
      (await firestoreDocExistsForUser('admins', uid, token));

    const store = ensureStore();
    const matchedOpApp = (store.operatorApplications || []).find(
      (op) => op.email.trim().toLowerCase() === email
    );
    if (!isAdmin && matchedOpApp && matchedOpApp.status === 'suspended') {
      return {
        ok: false,
        status: 403,
        code: 'SUSPENDED',
        detail: 'Your operator account has been suspended by the Super Admin.',
      };
    }
    const approvedOp = matchedOpApp && matchedOpApp.status === 'approved' ? matchedOpApp : undefined;

    const isCompany =
      isAdmin ||
      Boolean(approvedOp) ||
      EXTRA_OPERATOR_EMAILS.has(email) ||
      (await firestoreDocExistsForUser('companies', uid, token));

    if (!isAdmin && !isCompany) {
      return {
        ok: false,
        status: 403,
        detail: 'Forbidden: authorized Lottery Operator or Admin role required.',
      };
    }

    return { ok: true, uid, email, isAdmin, authMethod: 'firebase', operator: approvedOp };
  } catch {
    return { ok: false, status: 401, detail: 'Failed to verify authentication token.' };
  }
}

async function verifyStaffAuth(
  req: Request,
  options?: { allowTempPasswordChange?: boolean }
): Promise<StaffAuthResult> {
  const authHeader = String(req.headers.authorization || '').trim();
  if (/^Bearer\s+.+$/i.test(authHeader)) {
    const fbResult = await verifyFirebaseStaffToken(req);
    if (fbResult.ok) return fbResult;
    // If Bearer failed, allow checking operator cookie only when no valid bearer was sent; otherwise return firebase error if no cookie exists
    const opCookie = verifyOperatorSessionCookie(req);
    if (!opCookie) return fbResult;
  }

  const opCookie = verifyOperatorSessionCookie(req);
  if (!opCookie) {
    return {
      ok: false,
      status: 401,
      detail: 'Authentication required. Please sign in to the Operator or Admin Portal.',
    };
  }

  const state = ensureStore();
  const op = (state.operatorApplications || []).find(
    (a) => a.id === opCookie.sub || a.email.trim().toLowerCase() === opCookie.email
  );
  if (!op) {
    return {
      ok: false,
      status: 401,
      detail: 'Operator session expired or account not found.',
    };
  }
  if (op.status === 'pending') {
    return {
      ok: false,
      status: 403,
      code: 'PENDING_APPROVAL',
      detail:
        'Your operator registration is pending Super Admin approval. You will receive an email with your login credentials once approved.',
    };
  }
  if (op.status !== 'approved') {
    return {
      ok: false,
      status: 403,
      code: op.status === 'suspended' ? 'SUSPENDED' : 'REJECTED',
      detail:
        op.status === 'suspended'
          ? 'Your operator account has been suspended by the Super Admin.'
          : 'Your operator account is not authorized.',
    };
  }
  if (!options?.allowTempPasswordChange && op.mustChangePassword) {
    return {
      ok: false,
      status: 403,
      code: 'PASSWORD_CHANGE_REQUIRED',
      detail: 'You must set a new private password before entering the Operator Portal.',
    };
  }

  return {
    ok: true,
    uid: op.id,
    email: op.email.trim().toLowerCase(),
    isAdmin: false,
    authMethod: 'operator_session',
    operator: op,
  };
}

function parseMarketValueText(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw > 0 ? Math.round(raw) : 0;
  }
  const text = String(raw ?? '').trim();
  if (!text) return 0;
  const groups = text.match(/[\d,]+(?:\.\d+)?/g) || [];
  let best = 0;
  for (const g of groups) {
    const val = Number(g.replace(/,/g, ''));
    if (Number.isFinite(val) && val > best) {
      best = val;
    }
  }
  return best > 0 ? Math.round(best) : 0;
}

function formatEatDateDisplayServer(localIso: string): string {
  const parsed = new Date(localIso);
  if (Number.isNaN(parsed.getTime())) return 'Scheduled Draw';
  const datePart = parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  });
  const timePart = parsed.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return `${datePart} · ${timePart} EAT`;
}

function buildShowcaseDraw(state: StoreState) {
  const latest = state.latestDraw;
  const unavailable = {
    officialDrawAvailable: false,
    status: 'WAITING_FOR_OPERATOR',
    latestDraw: null,
  };
  if (!latest || !Array.isArray(latest.round3Sequence)) return unavailable;

  const soldById = new Map(
    collectRegisteredPoolEntries(state, latest.lotteryId, false).map((entry) => [
      entry.ticketId,
      entry.ticketNumber,
    ])
  );
  const sequenceFor = (raw: unknown): { number: string; sequence: [number, number, number, number] } | null => {
    const number = parseTicketNumber001To2000Server(raw);
    if (!number) return null;
    const value = Number(number);
    return {
      number,
      sequence: [
        Math.floor(value / 1000),
        Math.floor(value / 100) % 10,
        Math.floor(value / 10) % 10,
        value % 10,
      ],
    };
  };

  if (latest.drawType === 'ONE_SPIN') {
    const winner = sequenceFor(latest.winningCombination);
    if (
      !winner ||
      soldById.get(latest.winningTicketId) !== winner.number
    ) {
      return unavailable;
    }
    return {
      officialDrawAvailable: true,
      status: 'OFFICIAL_COMPLETE',
      ...latest,
      round1Sequence: winner.sequence,
      round2Sequence: winner.sequence,
      round3Sequence: winner.sequence,
      winningCombination: winner.number,
    };
  }

  if (latest.drawType !== 'DIGIT_BY_DIGIT') return unavailable;
  const prizeWinners = latest.prizeWinners;
  const attempts = latest.drawAttempts;
  if (!prizeWinners || prizeWinners.length !== 3 || !attempts?.length) return unavailable;

  const winningTicketIds = new Set<string>();
  for (const winner of prizeWinners) {
    const rolled = sequenceFor(winner.ticketNumber);
    if (
      !rolled ||
      !winner.winningTicketId ||
      soldById.get(winner.winningTicketId) !== rolled.number ||
      winningTicketIds.has(winner.winningTicketId)
    ) {
      return unavailable;
    }
    winningTicketIds.add(winner.winningTicketId);
  }

  for (const attempt of attempts) {
    const rolled = sequenceFor(attempt.ticketNumber);
    if (!rolled || JSON.stringify(attempt.sequence) !== JSON.stringify(rolled.sequence)) {
      return unavailable;
    }
    if (
      attempt.outcomeStatus === 'REGISTERED_MATCH' &&
      (!attempt.winningTicketId ||
        soldById.get(attempt.winningTicketId) !== rolled.number ||
        !winningTicketIds.has(attempt.winningTicketId))
    ) {
      return unavailable;
    }
  }

  const primary = prizeWinners[0];
  const primaryTicket = sequenceFor(primary.ticketNumber);
  if (
    !primaryTicket ||
    JSON.stringify(latest.round3Sequence) !== JSON.stringify(primaryTicket.sequence) ||
    latest.winningTicketId !== primary.winningTicketId
  ) {
    return unavailable;
  }
  return { officialDrawAvailable: true, status: 'OFFICIAL_COMPLETE', ...latest };
}

async function startServer() {
  const app = express();

  app.use(
    express.json({
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );

  app.get('/api/telebirr/config', (_req: Request, res: Response) => {
    res.json({
      sandboxMode: isEffectiveSandboxMode(),
      merchantName: 'Tsegaye Car Lottery',
      gatewayMode: isEffectiveSandboxMode() ? 'SANDBOX' : 'LIVE',
      receivingAccounts: {
        telebirr: {
          phone: TELEBIRR_MERCHANT_PHONE,
          recipientName: TELEBIRR_RECIPIENT_NAME,
        },
        cbe: {
          accountNumber: CBE_ACCOUNT_NUMBER,
          recipientName: CBE_RECIPIENT_NAME,
        },
      },
    });
  });

  app.get('/api/receipts/:filename', (req: Request, res: Response) => {
    const rawName = String(req.params.filename || '').trim();
    if (!RECEIPT_FILENAME_RE.test(rawName) || rawName.includes('..') || rawName.includes('/') || rawName.includes('\\')) {
      res.status(400).json({ detail: 'Invalid receipt filename.' });
      return;
    }
    const resolved = path.resolve(RECEIPTS_DIR, rawName);
    if (!resolved.startsWith(RECEIPTS_DIR + path.sep)) {
      res.status(400).json({ detail: 'Invalid receipt path.' });
      return;
    }
    if (!fs.existsSync(resolved)) {
      res.status(404).json({ detail: 'Receipt file not found.' });
      return;
    }
    const buf = fs.readFileSync(resolved);
    const detected = inspectReceiptMagicBytes(buf);
    if (!detected) {
      res.status(415).json({ detail: 'Unsupported receipt image format.' });
      return;
    }
    res.setHeader('Content-Type', detected.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.send(buf);
  });

  app.get('/api/state', async (req: Request, res: Response) => {
    const state = ensureStore();
    if (cleanupExpiredPendingOrders(state)) {
      writeStore(state);
    }
    const staffAuth = await verifyStaffAuth(req);
    let customerOrders: OrderRow[] = [];
    let customerSmsReceipts: SmsReceiptRow[] = [];
    if (staffAuth.ok) {
      if (staffAuth.isAdmin) {
        customerOrders = state.orders;
        customerSmsReceipts = state.smsReceipts;
      } else {
        const staffEmail = staffAuth.email.trim().toLowerCase();
        const assignedLotteryIds = new Set(
          state.lotteries
            .filter((lottery) => lottery.operatorEmail?.trim().toLowerCase() === staffEmail)
            .map((lottery) => lottery.id)
        );
        customerOrders = state.orders.filter(
          (order) =>
            order.operatorEmail?.trim().toLowerCase() === staffEmail ||
            assignedLotteryIds.has(order.lotteryId)
        );
        const phoneKeys = new Set(
          customerOrders.map((order) => normalizePhoneKey(order.phoneNumber)).filter(Boolean)
        );
        customerSmsReceipts = state.smsReceipts.filter((receipt) =>
          phoneKeys.has(normalizePhoneKey(receipt.phoneNumber))
        );
      }
    } else {
      const customerSession = verifyCustomerSessionCookie(req);
      const customer = customerSession
        ? (state.participants || []).find(
            (participant) =>
              participant.compactPhone === customerSession.phone ||
              participant.id === customerSession.sub
          )
        : undefined;
      if (customer) {
        customerOrders = buildCustomerTicketsPayload(state, customer.compactPhone).orders;
        customerSmsReceipts = state.smsReceipts.filter(
          (receipt) => normalizePhoneKey(receipt.phoneNumber) === customer.compactPhone
        );
      }
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({
      lotteries: (staffAuth.ok
        ? state.lotteries
        : state.lotteries.filter(isCustomerVisibleLottery)
      ).map((lot) => ({
        ...lot,
        serviceFeeEtb: getLotteryServiceFeeEtb(lot),
        requireFullSoldBeforeDraw: Boolean(lot.requireFullSoldBeforeDraw),
      })),
      orders: customerOrders,
      smsReceipts: customerSmsReceipts,
      winners: state.winners,
      auditLogs: state.auditLogs,
      prizes: sanitizePrizes(state.prizes),
      drawResults: state.drawResults,
      verifiedParticipants: buildVerifiedParticipants({
        ...state,
        orders: customerOrders,
      }),
      registeredMembersCount: (state.participants || []).length,
      latestDraw: state.latestDraw ?? null,
      takenCombinations: buildTakenCombinationsMap(state),
      pendingCombinations: buildPendingCombinationsMap(state),
      takenTicketNumbers: buildTakenTicketNumbersMap(state),
      pendingTicketNumbers: buildPendingTicketNumbersMap(state),
    });
  });

  app.get('/api/members-by-lottery', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const state = ensureStore();
    const staffAuth = await verifyStaffAuth(req);
    if (staffAuth.ok) {
      const assignedLotteryIds = new Set(
        state.lotteries
          .filter(
            (lottery) =>
              staffAuth.isAdmin ||
              lottery.operatorEmail.trim().toLowerCase() === staffAuth.email
          )
          .map((lottery) => lottery.id)
      );
      res.json({
        rounds: buildMembersByLottery(state, assignedLotteryIds, true),
      });
      return;
    }

    const customerSession = verifyCustomerSessionCookie(req);
    if (!customerSession) {
      res.status(401).json({
        code: 'AUTH_REQUIRED',
        detail: 'Please sign in to view member ticket history.',
      });
      return;
    }
    const customer = (state.participants || []).find(
      (participant) =>
        participant.compactPhone === customerSession.phone ||
        participant.id === customerSession.sub
    );
    if (!customer) {
      res.status(401).json({
        code: 'AUTH_REQUIRED',
        detail: 'Please sign in to view member ticket history.',
      });
      return;
    }
    res.json({
      rounds: buildMembersByLottery(
        state,
        new Set(state.lotteries.map((lottery) => lottery.id)),
        false
      ),
    });
  });

  app.get('/api/prizes', (_req: Request, res: Response) => {
    const state = ensureStore();
    res.json({ prizes: sanitizePrizes(state.prizes) });
  });

  app.patch('/api/prizes/:prizeId', async (req: Request, res: Response) => {
    const authCheck = await verifyStaffAuth(req);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ detail: authCheck.detail, ...(authCheck.code ? { code: authCheck.code } : {}) });
      return;
    }
    await withTxLock(async () => {
      const body = (req.body || {}) as Record<string, unknown>;
      const claimStatus = String(body.claimStatus || '').trim() as PrizeClaimStatus;
      const validStatuses: PrizeClaimStatus[] = ['Assigned', 'Verification Pending', 'Handed Over'];
      if (!validStatuses.includes(claimStatus)) {
        res.status(400).json({ detail: 'Invalid claimStatus value.' });
        return;
      }
      const state = ensureStore();
      const prize = state.prizes.find((p) => p.prizeId === req.params.prizeId);
      if (!prize) {
        res.status(404).json({ detail: 'Prize record not found.' });
        return;
      }
      const lottery = state.lotteries.find((l) => l.id === prize.lotteryId);
      if (
        !authCheck.isAdmin &&
        lottery?.operatorEmail &&
        lottery.operatorEmail.trim().toLowerCase() !== authCheck.email
      ) {
        res.status(403).json({ detail: 'Forbidden: you are not assigned to this prize vehicle.' });
        return;
      }
      prize.claimStatus = claimStatus;
      appendOperatorAuditLog(state, {
        action: 'PRIZE_STATUS_UPDATED',
        actorEmail: authCheck.email,
        actorRole: authCheck.isAdmin ? 'admin' : 'operator',
        lotteryId: prize.lotteryId,
        drawId: prize.drawId,
        summary: `Updated prize ${prize.prizeId} (${prize.vehicle}) claim status to ${claimStatus}.`,
      });
      writeStore(state);
      res.json({ prize: sanitizePrize(prize) });
    });
  });

  app.get('/api/results', (req: Request, res: Response) => {
    const state = ensureStore();
    const lotteryId = String(req.query.lotteryId || '').trim();
    const outcomeStatus = String(req.query.outcomeStatus || '').trim();
    const results = state.drawResults.filter((r) => {
      if (lotteryId && r.lotteryId !== lotteryId) return false;
      if (outcomeStatus && r.outcomeStatus !== outcomeStatus) return false;
      return true;
    });
    res.json({ results });
  });

  app.get('/api/customer/me', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const session = verifyCustomerSessionCookie(req);
    if (!session) {
      res.json({
        authenticated: false,
        customer: null,
        orders: [],
        pendingTickets: [],
        soldTickets: [],
        rejectedOrders: [],
        messages: [],
        unreadMessageCount: 0,
      });
      return;
    }
    const state = ensureStore();
    if (cleanupExpiredPendingOrders(state)) {
      writeStore(state);
    }
    const participant = (state.participants || []).find(
      (p) => p.compactPhone === session.phone || p.id === session.sub
    );
    if (!participant) {
      clearCustomerSessionCookie(res);
      res.json({
        authenticated: false,
        customer: null,
        orders: [],
        pendingTickets: [],
        soldTickets: [],
        rejectedOrders: [],
        messages: [],
        unreadMessageCount: 0,
      });
      return;
    }
    res.json({
      authenticated: true,
      customer: sanitizeParticipant(participant),
      ...buildCustomerTicketsPayload(state, participant.compactPhone),
    });
  });

  app.post('/api/customer/register', async (req: Request, res: Response) => {
    if (!verifySameOriginAjax(req)) {
      res.status(403).json({ detail: 'Invalid request origin or missing AJAX header.' });
      return;
    }
    await withTxLock(async () => {
      const body = (req.body || {}) as Record<string, unknown>;
      const fullName = String(body.fullName || body.participantName || '').trim().slice(0, 120);
      const location = String(body.location || '').trim().slice(0, 160);
      const country = String(body.country || '').trim();
      const rawPhone = String(body.phoneNumber || '').trim();
      const rawPin = String(body.pin || '').trim();

      if (fullName.length < 2) {
        res.status(400).json({ detail: 'Enter your full name (at least 2 characters).' });
        return;
      }
      if (country.length < 2 || country.length > 80) {
        res.status(400).json({ detail: 'Enter a valid Country / Region.' });
        return;
      }
      const cleanPhone = normalizeEthioPhone(rawPhone);
      const compactPhone = cleanPhone.replace(/\s+/g, '');
      if (!/^\+251[79]\d{8}$/.test(compactPhone)) {
        res.status(400).json({ detail: 'Enter a valid Ethiopian mobile number (+251 9XX XXX XXX).' });
        return;
      }
      if (!/^\d{4}$/.test(rawPin)) {
        res.status(400).json({ detail: 'PIN must be exactly 4 digits.' });
        return;
      }

      const state = ensureStore();
      if (!Array.isArray(state.participants)) {
        state.participants = [];
      }
      const existing = state.participants.find((p) => p.compactPhone === compactPhone);
      if (existing) {
        res.status(409).json({
          code: 'ALREADY_REGISTERED',
          detail: 'This phone number is already registered. Please switch to Login.',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const participant: ParticipantRow = {
        id: `USR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        phoneNumber: cleanPhone,
        compactPhone,
        maskedPhone: maskPhone(cleanPhone),
        participantName: fullName,
        location,
        country,
        pinHash: hashPin(rawPin),
        sessionVersion: 0,
        verified: true,
        registeredAt: nowIso,
        updatedAt: nowIso,
      };
      state.participants.unshift(participant);
      appendOperatorNotification(state, {
        type: 'CUSTOMER_REGISTERED',
        title: 'New Customer Registered',
        message: `${fullName} (${maskPhone(cleanPhone)}) created a buyer account.`,
        participantName: fullName,
        phoneNumber: cleanPhone,
        maskedPhone: maskPhone(cleanPhone),
        operatorEmail: '',
      });
      writeStore(state);

      const token = signCustomerSession(participant.id, participant.compactPhone, participant.sessionVersion);
      setCustomerSessionCookie(res, token);

      res.status(201).json({
        ok: true,
        authenticated: true,
        customer: sanitizeParticipant(participant),
        ...buildCustomerTicketsPayload(state, participant.compactPhone),
      });
    });
  });

  app.post('/api/customer/login', async (req: Request, res: Response) => {
    if (!verifySameOriginAjax(req)) {
      res.status(403).json({ detail: 'Invalid request origin or missing AJAX header.' });
      return;
    }
    await withTxLock(async () => {
      const body = (req.body || {}) as Record<string, unknown>;
      const rawPhone = String(body.phoneNumber || '').trim();
      const rawPin = String(body.pin || '').trim();

      const cleanPhone = normalizeEthioPhone(rawPhone);
      const compactPhone = cleanPhone.replace(/\s+/g, '');
      if (!/^\+251[79]\d{8}$/.test(compactPhone)) {
        res.status(400).json({ detail: 'Enter a valid Ethiopian mobile number (+251 9XX XXX XXX).' });
        return;
      }
      if (!/^\d{4}$/.test(rawPin)) {
        res.status(400).json({ detail: 'PIN must be exactly 4 digits.' });
        return;
      }

      const state = ensureStore();
      const existing = (state.participants || []).find((p) => p.compactPhone === compactPhone);
      if (!existing) {
        res.status(404).json({
          code: 'NOT_REGISTERED',
          detail: 'No account found for this phone number. Please switch to Register.',
        });
        return;
      }
      if (existing.disabledAt) {
        res.status(403).json({
          code: 'ACCOUNT_DISABLED',
          detail: 'This customer account has been disabled. Contact an administrator.',
        });
        return;
      }

      if (!existing.pinHash) {
        res.status(401).json({
          code: 'PIN_NOT_SET',
          requiresPin: true,
          detail: 'This account needs a PIN reset before login. Contact an administrator.',
        });
        return;
      }
      if (!verifyPin(rawPin, existing.pinHash)) {
        res.status(401).json({
          code: 'INVALID_PIN',
          requiresPin: true,
          detail: 'Invalid 4-digit PIN for this account.',
        });
        return;
      }

      existing.updatedAt = new Date().toISOString();
      writeStore(state);

      const token = signCustomerSession(existing.id, existing.compactPhone, existing.sessionVersion || 0);
      setCustomerSessionCookie(res, token);

      res.json({
        ok: true,
        authenticated: true,
        customer: sanitizeParticipant(existing),
        ...buildCustomerTicketsPayload(state, existing.compactPhone),
      });
    });
  });

  app.post('/api/admin/customer/reset-pin', async (req: Request, res: Response) => {
    if (!verifySameOriginAjax(req)) {
      res.status(403).json({ detail: 'Invalid request origin or missing AJAX header.' });
      return;
    }
    const authCheck = await verifyStaffAuth(req);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ detail: authCheck.detail });
      return;
    }
    if (!authCheck.isAdmin) {
      res.status(403).json({ detail: 'Super Admin privileges required.' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    if (body.identityVerified !== true) {
      res.status(400).json({ detail: "Confirm that the customer's identity was verified outside the app." });
      return;
    }
    const cleanPhone = normalizeEthioPhone(String(body.phoneNumber || ''));
    const compactPhone = cleanPhone.replace(/\s+/g, '');
    if (!/^\+251[79]\d{8}$/.test(compactPhone)) {
      res.status(400).json({ detail: 'Enter a valid Ethiopian mobile number (+251 9XX XXX XXX).' });
      return;
    }
    const newPin = String(body.newPin || '').trim();
    if (!/^\d{4}$/.test(newPin)) {
      res.status(400).json({ detail: 'PIN must be exactly 4 digits.' });
      return;
    }

    await withTxLock(async () => {
      const state = ensureStore();
      const participant = state.participants.find((row) => row.compactPhone === compactPhone);
      if (!participant) {
        res.status(404).json({ detail: 'No customer account found for that phone number.' });
        return;
      }

      participant.pinHash = hashPin(newPin);
      participant.sessionVersion = Math.max(0, Number(participant.sessionVersion) || 0) + 1;
      participant.updatedAt = new Date().toISOString();
      appendOperatorAuditLog(state, {
        action: 'CUSTOMER_PIN_RESET',
        actorEmail: authCheck.email,
        actorRole: 'admin',
        summary: `Reset customer PIN for ${maskPhone(cleanPhone)} after external identity verification.`,
      });
      writeStore(state);
      res.json({
        ok: true,
        maskedPhone: maskPhone(cleanPhone),
        detail: 'PIN reset successfully. Existing customer sessions were revoked.',
      });
    });

    app.post('/api/admin/customer/deactivate', async (req: Request, res: Response) => {
      const authCheck = await verifyStaffAuth(req);
      if (!authCheck.ok) {
        res.status(authCheck.status).json({ detail: authCheck.detail });
        return;
      }
      if (!authCheck.isAdmin) {
        res.status(403).json({ detail: 'Super Admin privileges required.' });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const compactPhone = normalizeEthioPhone(String(body.phoneNumber || '')).replace(/\s+/g, '');
      if (!/^\+251[79]\d{8}$/.test(compactPhone)) {
        res.status(400).json({ detail: 'Enter a valid Ethiopian mobile number (+251 9XX XXX XXX).' });
        return;
      }

      await withTxLock(async () => {
        const state = ensureStore();
        const participant = state.participants.find((row) => row.compactPhone === compactPhone);
        if (!participant) {
          res.status(404).json({ detail: 'No customer account found for that phone number.' });
          return;
        }
        if (participant.disabledAt) {
          res.json({ ok: true, alreadyDisabled: true, maskedPhone: participant.maskedPhone });
          return;
        }

        participant.disabledAt = new Date().toISOString();
        participant.sessionVersion = Math.max(0, Number(participant.sessionVersion) || 0) + 1;
        participant.updatedAt = participant.disabledAt;
        appendOperatorAuditLog(state, {
          action: 'CUSTOMER_ACCOUNT_DISABLED',
          actorEmail: authCheck.email,
          actorRole: 'admin',
          summary: `Disabled customer account ${participant.maskedPhone}; order history retained.`,
        });
        writeStore(state);
        res.json({ ok: true, maskedPhone: participant.maskedPhone });
      });
    });
  });

  app.post('/api/customer/logout', (req: Request, res: Response) => {
    if (!verifySameOriginAjax(req)) {
      res.status(403).json({ detail: 'Invalid request origin or missing AJAX header.' });
      return;
    }
    clearCustomerSessionCookie(res);
    res.json({ ok: true, authenticated: false });
  });

  app.get('/api/customer/messages', (req: Request, res: Response) => {
    const session = verifyCustomerSessionCookie(req);
    if (!session) {
      res.status(401).json({ code: 'AUTH_REQUIRED', detail: 'Please login or register to view your messages.' });
      return;
    }
    const state = ensureStore();
    const participant = (state.participants || []).find(
      (p) => p.compactPhone === session.phone || p.id === session.sub
    );
    if (!participant) {
      clearCustomerSessionCookie(res);
      res.status(401).json({ code: 'AUTH_REQUIRED', detail: 'Please login or register to view your messages.' });
      return;
    }
    const messages = (state.customerMessages || []).filter(
      (m) => normalizePhoneKey(m.recipientPhone) === participant.compactPhone
    );
    res.json({
      messages,
      unreadCount: messages.filter((m) => !m.read).length,
    });
  });

  app.post('/api/customer/messages/read', async (req: Request, res: Response) => {
    if (!verifySameOriginAjax(req)) {
      res.status(403).json({ detail: 'Invalid request origin or missing AJAX header.' });
      return;
    }
    const session = verifyCustomerSessionCookie(req);
    if (!session) {
      res.status(401).json({ code: 'AUTH_REQUIRED', detail: 'Please login or register first.' });
      return;
    }
    await withTxLock(async () => {
      const state = ensureStore();
      const participant = (state.participants || []).find(
        (p) => p.compactPhone === session.phone || p.id === session.sub
      );
      if (!participant) {
        clearCustomerSessionCookie(res);
        res.status(401).json({ code: 'AUTH_REQUIRED', detail: 'Please login or register first.' });
        return;
      }
      const body = (req.body || {}) as Record<string, unknown>;
      const messageId = String(body.messageId || '').trim();
      const markAll = Boolean(body.markAll);
      let changed = false;
      for (const msg of state.customerMessages || []) {
        if (normalizePhoneKey(msg.recipientPhone) !== participant.compactPhone) continue;
        if (markAll || (messageId && msg.id === messageId)) {
          if (!msg.read) {
            msg.read = true;
            changed = true;
          }
        }
      }
      if (changed) {
        writeStore(state);
      }
      const messages = (state.customerMessages || []).filter(
        (m) => normalizePhoneKey(m.recipientPhone) === participant.compactPhone
      );
      res.json({
        ok: true,
        messages,
        unreadCount: messages.filter((m) => !m.read).length,
      });
    });
  });

  // =========================================================================
  // Company Operator Registration, Password Auth & Super Admin Approval Queue
  // =========================================================================

  app.post('/api/operator/register', async (req: Request, res: Response) => {
    if (!verifySameOriginAjax(req)) {
      res.status(403).json({ detail: 'Invalid request origin or missing AJAX header.' });
      return;
    }
    await withTxLock(async () => {
      const body = (req.body || {}) as Record<string, unknown>;
      const companyName = String(body.companyName || '').trim().slice(0, 120);
      const fullName = String(body.fullName || body.operatorName || '').trim().slice(0, 120);
      const email = String(body.email || '').trim().toLowerCase().slice(0, 160);
      const rawPhone = String(body.phoneNumber || '').trim();
      const permitNumber = String(body.permitNumber || '').trim().slice(0, 120);

      if (companyName.length < 2) {
        res.status(400).json({ detail: 'Company / Ekub Name is required (at least 2 characters).' });
        return;
      }
      if (fullName.length < 2) {
        res.status(400).json({ detail: 'Operator Full Name is required (at least 2 characters).' });
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ detail: 'Enter a valid Email Address.' });
        return;
      }
      const cleanPhone = normalizeEthioPhone(rawPhone);
      const compactPhone = cleanPhone.replace(/\s+/g, '');
      if (!/^\+251[79]\d{8}$/.test(compactPhone)) {
        res.status(400).json({ detail: 'Enter a valid Ethiopian mobile number (+251 9XX XXX XXX).' });
        return;
      }

      const state = ensureStore();
      if (!Array.isArray(state.operatorApplications)) {
        state.operatorApplications = [];
      }
      const dupEmail = state.operatorApplications.find((op) => op.email.toLowerCase() === email);
      if (dupEmail) {
        if (dupEmail.status === 'pending') {
          res.status(409).json({
            code: 'ALREADY_PENDING',
            detail:
              'Your operator registration is already pending Super Admin approval. You will receive an email with your login credentials once approved.',
          });
          return;
        }
        res.status(409).json({
          code: 'EMAIL_EXISTS',
          detail: 'An operator application with this email address already exists. Please use Operator Login.',
        });
        return;
      }
      const dupPhone = state.operatorApplications.find((op) => op.compactPhone === compactPhone);
      if (dupPhone) {
        res.status(409).json({
          code: 'PHONE_EXISTS',
          detail: 'An operator application with this phone number already exists.',
        });
        return;
      }

      const nowIso = new Date().toISOString();
      const appRecord: OperatorApplicationRow = {
        id: `OP-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        companyName,
        fullName,
        email,
        phoneNumber: cleanPhone,
        compactPhone,
        ...(permitNumber ? { permitNumber } : {}),
        status: 'pending',
        mustChangePassword: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      state.operatorApplications.unshift(appRecord);
      appendOperatorAuditLog(state, {
        action: 'OPERATOR_APPLICATION_SUBMITTED',
        actorEmail: email,
        actorRole: 'operator',
        summary: `New operator application from ${companyName} (${fullName} · ${email}).`,
        details: permitNumber ? `Permit: ${permitNumber}` : undefined,
      });
      writeStore(state);

      res.status(201).json({
        ok: true,
        application: sanitizeOperatorApplication(appRecord),
        message:
          'Your operator registration is pending Super Admin approval. You will receive an email with your login credentials once approved.',
      });
    });
  });

  app.post('/api/operator/login', async (req: Request, res: Response) => {
    if (!verifySameOriginAjax(req)) {
      res.status(403).json({ detail: 'Invalid request origin or missing AJAX header.' });
      return;
    }
    await withTxLock(async () => {
      const body = (req.body || {}) as Record<string, unknown>;
      const loginId = String(body.loginId || body.email || body.phoneNumber || '').trim();
      const password = String(body.password || '');

      if (!loginId) {
        res.status(400).json({ detail: 'Enter your registered Email or Ethiopian Phone Number.' });
        return;
      }

      const state = ensureStore();
      const apps = state.operatorApplications || [];
      const lowerId = loginId.toLowerCase();
      const phoneKey = normalizePhoneKey(loginId);

      const op = apps.find((item) => {
        if (lowerId.includes('@')) {
          return item.email.trim().toLowerCase() === lowerId;
        }
        if (phoneKey && item.compactPhone === phoneKey) return true;
        return item.email.trim().toLowerCase() === lowerId;
      });

      if (!op) {
        res.status(401).json({
          code: 'INVALID_CREDENTIALS',
          detail: 'Invalid Login ID or password. If you have not applied yet, switch to Register Operator / Company.',
        });
        return;
      }

      if (op.status === 'pending') {
        res.status(403).json({
          code: 'PENDING_APPROVAL',
          detail:
            'Your operator registration is pending Super Admin approval. You will receive an email with your login credentials once approved.',
        });
        return;
      }
      if (op.status === 'rejected') {
        res.status(403).json({
          code: 'REJECTED',
          detail: op.rejectedReason
            ? `Your operator registration was declined: ${op.rejectedReason}`
            : 'Your operator registration was declined by the Super Admin.',
        });
        return;
      }
      if (op.status === 'suspended') {
        res.status(403).json({
          code: 'SUSPENDED',
          detail: 'Your operator account has been suspended by the Super Admin.',
        });
        return;
      }

      if (!password) {
        res.status(400).json({ detail: 'Enter your password.' });
        return;
      }

      if (!verifyOperatorPassword(password, op.passwordHash)) {
        res.status(401).json({
          code: 'INVALID_CREDENTIALS',
          detail: 'Invalid Login ID or password.',
        });
        return;
      }

      op.updatedAt = new Date().toISOString();
      writeStore(state);

      const token = signOperatorSession(op.id, op.email, op.mustChangePassword);
      setOperatorSessionCookie(res, token);

      res.json({
        ok: true,
        authenticated: true,
        mustChangePassword: Boolean(op.mustChangePassword),
        operator: sanitizeOperatorApplication(op),
      });
    });
  });

  app.get('/api/operator/me', (req: Request, res: Response) => {
    const cookie = verifyOperatorSessionCookie(req);
    if (!cookie) {
      res.json({ authenticated: false, operator: null });
      return;
    }
    const state = ensureStore();
    const op = (state.operatorApplications || []).find(
      (a) => a.id === cookie.sub || a.email.trim().toLowerCase() === cookie.email
    );
    if (!op || op.status !== 'approved') {
      clearOperatorSessionCookie(res);
      res.json({ authenticated: false, operator: null });
      return;
    }
    res.json({
      authenticated: true,
      mustChangePassword: Boolean(op.mustChangePassword),
      operator: sanitizeOperatorApplication(op),
    });
  });

  app.post('/api/operator/change-password', async (req: Request, res: Response) => {
    if (!verifySameOriginAjax(req)) {
      res.status(403).json({ detail: 'Invalid request origin or missing AJAX header.' });
      return;
    }
    const cookie = verifyOperatorSessionCookie(req);
    if (!cookie) {
      res.status(401).json({ detail: 'Please sign in to the Operator Portal first.' });
      return;
    }
    await withTxLock(async () => {
      const body = (req.body || {}) as Record<string, unknown>;
      const currentPassword = String(body.currentPassword || '');
      const newPassword = String(body.newPassword || '');

      if (newPassword.length < 8) {
        res.status(400).json({ detail: 'New password must be at least 8 characters long.' });
        return;
      }
      if (!/[A-Za-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
        res.status(400).json({ detail: 'New password must include both letters and numbers.' });
        return;
      }

      const state = ensureStore();
      const op = (state.operatorApplications || []).find(
        (a) => a.id === cookie.sub || a.email.trim().toLowerCase() === cookie.email
      );
      if (!op || op.status !== 'approved') {
        clearOperatorSessionCookie(res);
        res.status(403).json({ detail: 'Operator account is not approved.' });
        return;
      }

      if (!op.mustChangePassword && !currentPassword) {
        res.status(400).json({ detail: 'Current password is required.' });
        return;
      }
      if (currentPassword && !verifyOperatorPassword(currentPassword, op.passwordHash)) {
        res.status(401).json({ detail: 'Current temporary password is incorrect.' });
        return;
      }
      if (verifyOperatorPassword(newPassword, op.passwordHash)) {
        res.status(400).json({ detail: 'New password must be different from your temporary password.' });
        return;
      }

      op.passwordHash = hashOperatorPassword(newPassword);
      op.mustChangePassword = false;
      op.updatedAt = new Date().toISOString();

      appendOperatorAuditLog(state, {
        action: 'OPERATOR_PASSWORD_CHANGED',
        actorEmail: op.email,
        actorRole: 'operator',
        summary: `Operator ${op.companyName} (${op.email}) completed private password update.`,
      });
      writeStore(state);

      const refreshedToken = signOperatorSession(op.id, op.email, false);
      setOperatorSessionCookie(res, refreshedToken);

      res.json({
        ok: true,
        authenticated: true,
        mustChangePassword: false,
        operator: sanitizeOperatorApplication(op),
      });
    });
  });

  app.post('/api/operator/logout', (req: Request, res: Response) => {
    if (!verifySameOriginAjax(req)) {
      res.status(403).json({ detail: 'Invalid request origin or missing AJAX header.' });
      return;
    }
    clearOperatorSessionCookie(res);
    res.json({ ok: true, authenticated: false });
  });

  app.get('/api/admin/operators', async (req: Request, res: Response) => {
    const authCheck = await verifyStaffAuth(req);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ detail: authCheck.detail });
      return;
    }
    if (!authCheck.isAdmin) {
      res.status(403).json({ detail: 'Super Admin privileges required.' });
      return;
    }
    const state = ensureStore();
    const operators = (state.operatorApplications || []).map(sanitizeOperatorApplication);
    res.json({ operators });
  });

  app.post('/api/admin/operators/:id/approve', async (req: Request, res: Response) => {
    const authCheck = await verifyStaffAuth(req);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ detail: authCheck.detail });
      return;
    }
    if (!authCheck.isAdmin) {
      res.status(403).json({ detail: 'Super Admin privileges required.' });
      return;
    }

    await withTxLock(async () => {
      const targetId = String(req.params.id || '').trim();
      const state = ensureStore();
      const op = (state.operatorApplications || []).find((item) => item.id === targetId);
      if (!op) {
        res.status(404).json({ detail: 'Operator application not found.' });
        return;
      }

      const tempPassword = generateTemporaryPassword(10);
      const portalUrl = getOperatorPortalUrl(req);
      const emailResult = await sendOperatorCredentialsEmail({
        toEmail: op.email,
        companyName: op.companyName,
        fullName: op.fullName,
        temporaryPassword: tempPassword,
        portalUrl,
        isPasswordReset: false,
      });

      const nowIso = new Date().toISOString();
      op.status = 'approved';
      op.passwordHash = hashOperatorPassword(tempPassword);
      op.mustChangePassword = true;
      op.rejectedReason = '';
      op.approvedAt = nowIso;
      op.updatedAt = nowIso;
      if (emailResult.sent) {
        op.lastEmailSentAt = nowIso;
        op.lastEmailError = '';
      } else {
        op.lastEmailError = emailResult.error || 'SMTP delivery failed.';
      }

      appendOperatorAuditLog(state, {
        action: 'OPERATOR_APPROVED',
        actorEmail: authCheck.email,
        actorRole: 'admin',
        summary: `Approved operator ${op.companyName} (${op.email}) and generated temporary credentials (SMTP sent: ${emailResult.sent}).`,
      });
      writeStore(state);

      res.json({
        ok: true,
        operator: sanitizeOperatorApplication(op),
        credentials: {
          email: op.email,
          temporaryPassword: tempPassword,
          portalUrl,
        },
        emailStatus: emailResult,
      });
    });
  });

  app.post('/api/admin/operators/:id/reject', async (req: Request, res: Response) => {
    const authCheck = await verifyStaffAuth(req);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ detail: authCheck.detail });
      return;
    }
    if (!authCheck.isAdmin) {
      res.status(403).json({ detail: 'Super Admin privileges required.' });
      return;
    }

    await withTxLock(async () => {
      const targetId = String(req.params.id || '').trim();
      const body = (req.body || {}) as Record<string, unknown>;
      const reason = String(body.reason || body.rejectedReason || '')
        .trim()
        .slice(0, 300);

      const state = ensureStore();
      const op = (state.operatorApplications || []).find((item) => item.id === targetId);
      if (!op) {
        res.status(404).json({ detail: 'Operator application not found.' });
        return;
      }

      op.status = 'rejected';
      op.rejectedReason = reason || 'Application declined by Super Admin.';
      op.updatedAt = new Date().toISOString();

      appendOperatorAuditLog(state, {
        action: 'OPERATOR_REJECTED',
        actorEmail: authCheck.email,
        actorRole: 'admin',
        summary: `Rejected operator application ${op.companyName} (${op.email}).`,
        details: op.rejectedReason,
      });
      writeStore(state);

      res.json({
        ok: true,
        operator: sanitizeOperatorApplication(op),
      });
    });
  });

  app.post('/api/admin/operators/:id/suspend', async (req: Request, res: Response) => {
    const authCheck = await verifyStaffAuth(req);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ detail: authCheck.detail });
      return;
    }
    if (!authCheck.isAdmin) {
      res.status(403).json({ detail: 'Super Admin privileges required.' });
      return;
    }

    await withTxLock(async () => {
      const targetId = String(req.params.id || '').trim();
      const body = (req.body || {}) as Record<string, unknown>;
      const action = String(body.action || '').trim().toLowerCase();
      const state = ensureStore();
      const op = (state.operatorApplications || []).find((item) => item.id === targetId);
      if (!op) {
        res.status(404).json({ detail: 'Operator application not found.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const nextStatus: OperatorApplicationStatus =
        action === 'reactivate' || (action !== 'suspend' && op.status === 'suspended')
          ? 'approved'
          : 'suspended';
      op.status = nextStatus;
      op.updatedAt = nowIso;
      if (nextStatus === 'suspended') {
        op.suspendedAt = nowIso;
      }

      appendOperatorAuditLog(state, {
        action: nextStatus === 'suspended' ? 'OPERATOR_SUSPENDED' : 'OPERATOR_REACTIVATED',
        actorEmail: authCheck.email,
        actorRole: 'admin',
        summary: `${nextStatus === 'suspended' ? 'Suspended' : 'Reactivated'} operator ${op.companyName} (${op.email}).`,
      });
      writeStore(state);

      res.json({
        ok: true,
        operator: sanitizeOperatorApplication(op),
      });
    });
  });

  app.post('/api/admin/operators/:id/reset-password', async (req: Request, res: Response) => {
    const authCheck = await verifyStaffAuth(req);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ detail: authCheck.detail });
      return;
    }
    if (!authCheck.isAdmin) {
      res.status(403).json({ detail: 'Super Admin privileges required.' });
      return;
    }

    await withTxLock(async () => {
      const targetId = String(req.params.id || '').trim();
      const state = ensureStore();
      const op = (state.operatorApplications || []).find((item) => item.id === targetId);
      if (!op) {
        res.status(404).json({ detail: 'Operator application not found.' });
        return;
      }

      const tempPassword = generateTemporaryPassword(10);
      const portalUrl = getOperatorPortalUrl(req);
      const emailResult = await sendOperatorCredentialsEmail({
        toEmail: op.email,
        companyName: op.companyName,
        fullName: op.fullName,
        temporaryPassword: tempPassword,
        portalUrl,
        isPasswordReset: true,
      });

      const nowIso = new Date().toISOString();
      op.status = 'approved';
      op.passwordHash = hashOperatorPassword(tempPassword);
      op.mustChangePassword = true;
      op.updatedAt = nowIso;
      if (emailResult.sent) {
        op.lastEmailSentAt = nowIso;
        op.lastEmailError = '';
      } else {
        op.lastEmailError = emailResult.error || 'SMTP delivery failed.';
      }

      appendOperatorAuditLog(state, {
        action: 'OPERATOR_PASSWORD_RESET',
        actorEmail: authCheck.email,
        actorRole: 'admin',
        summary: `Reset password for operator ${op.companyName} (${op.email}) (SMTP sent: ${emailResult.sent}).`,
      });
      writeStore(state);

      res.json({
        ok: true,
        operator: sanitizeOperatorApplication(op),
        credentials: {
          email: op.email,
          temporaryPassword: tempPassword,
          portalUrl,
        },
        emailStatus: emailResult,
      });
    });
  });

  app.get('/api/operator/notifications', async (req: Request, res: Response) => {
    const authCheck = await verifyStaffAuth(req);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ detail: authCheck.detail, ...(authCheck.code ? { code: authCheck.code } : {}) });
      return;
    }
    const state = ensureStore();
    if (cleanupExpiredPendingOrders(state)) {
      writeStore(state);
    }
    const filtered = (state.operatorNotifications || []).filter((n) => {
      if (authCheck.isAdmin) return true;
      if (n.type === 'CUSTOMER_REGISTERED') return true;
      const opEmail = String(n.operatorEmail || '').trim().toLowerCase();
      return opEmail === authCheck.email;
    });
    res.json({
      notifications: filtered.slice(0, 100),
      unreadCount: filtered.filter((n) => !n.read).length,
    });
  });

  app.post('/api/operator/notifications/read', async (req: Request, res: Response) => {
    const authCheck = await verifyStaffAuth(req);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ detail: authCheck.detail, ...(authCheck.code ? { code: authCheck.code } : {}) });
      return;
    }
    await withTxLock(async () => {
      const state = ensureStore();
      const body = (req.body || {}) as Record<string, unknown>;
      const notificationId = String(body.notificationId || '').trim();
      const markAll = Boolean(body.markAll);
      let changed = false;
      for (const n of state.operatorNotifications || []) {
        const opEmail = String(n.operatorEmail || '').trim().toLowerCase();
        const allowed =
          authCheck.isAdmin || n.type === 'CUSTOMER_REGISTERED' || opEmail === authCheck.email;
        if (!allowed) continue;
        if (markAll || (notificationId && n.id === notificationId)) {
          if (!n.read) {
            n.read = true;
            changed = true;
          }
        }
      }
      if (changed) {
        writeStore(state);
      }
      const filtered = (state.operatorNotifications || []).filter((n) => {
        if (authCheck.isAdmin) return true;
        if (n.type === 'CUSTOMER_REGISTERED') return true;
        const opEmail = String(n.operatorEmail || '').trim().toLowerCase();
        return opEmail === authCheck.email;
      });
      res.json({
        ok: true,
        notifications: filtered.slice(0, 100),
        unreadCount: filtered.filter((n) => !n.read).length,
      });
    });
  });

  app.post('/api/register-phone', async (req: Request, res: Response) => {
    await withTxLock(async () => {
      const body = (req.body || {}) as Record<string, unknown>;
      const cleanPhone = normalizeEthioPhone(String(body.phoneNumber || ''));
      const compactPhone = cleanPhone.replace(/\s+/g, '');
      const country = String(body.country || '').trim();
      if (country.length < 2 || country.length > 80) {
        res.status(400).json({ detail: 'Enter a valid Country / Region.' });
        return;
      }
      if (!/^\+251[79]\d{8}$/.test(compactPhone)) {
        res.status(400).json({ detail: 'Enter a valid Ethiopian mobile number (+251 9XX XXX XXX).' });
        return;
      }
      const participantName = String(body.participantName || '').trim();
      const state = ensureStore();
      const participant = upsertRegisteredParticipant(
        state,
        cleanPhone,
        compactPhone,
        participantName,
        country
      );
      writeStore(state);
      res.json({
        ok: true,
        registered: true,
        verified: true,
        phoneNumber: cleanPhone,
        maskedPhone: participant.maskedPhone,
        participantName: participant.participantName,
        registrationToken: issueRegistrationToken(compactPhone),
      });
    });
  });

  app.get('/api/live-draw/showcase', (_req: Request, res: Response) => {
    const state = ensureStore();
    res.json(buildShowcaseDraw(state));
  });

  app.post('/api/draws/verify', (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const lotteryId = String(body.lotteryId || '').trim();
    const parsed = parseCombination(String(body.combination || ''));
    if (!parsed) {
      res.status(400).json({
        detail: 'Each ticket must have 4 distinct digits between 0 and 9 (no repeating digits).',
      });
      return;
    }
    const canonical = formatCanonical(parsed);
    const state = ensureStore();
    const pool = collectRegisteredPoolEntries(state, lotteryId || undefined, true);
    const matched = pool.find((entry) => entry.combination === canonical) || null;
    res.json({
      verified: matched !== null,
      combination: canonical,
      displayCombination: formatBracket(canonical),
      digits: parsed,
      lotteryId: lotteryId || matched?.lotteryId || '',
      poolCount: pool.length,
      matchedEntry: matched
        ? {
            orderId: matched.orderId,
            lotteryId: matched.lotteryId,
            vehicle: matched.vehicle,
            drawDateDisplay: matched.drawDateDisplay,
            ticketId: matched.ticketId,
            combination: matched.combination,
            digits: matched.digits,
            participantName: matched.participantName,
            maskedPhone: matched.maskedPhone,
          }
        : null,
    });
  });

  app.post('/api/lotteries', async (req: Request, res: Response) => {
    const authCheck = await verifyStaffAuth(req);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ detail: authCheck.detail, ...(authCheck.code ? { code: authCheck.code } : {}) });
      return;
    }

    await withTxLock(async () => {
      const body = (req.body || {}) as Record<string, unknown>;
      const name = String(body.name || '').trim().slice(0, 120);
      const trim = String(body.trim || '').trim().slice(0, 120);
      const category = String(body.category || '').trim().slice(0, 60);
      const carModelYear = String(body.carModelYear || '').trim().slice(0, 120);
      const startingTicketNumber = '0001';
      const rawMarketValueDisplay = String(body.marketValueDisplay || body.marketValueEtb || '').trim().slice(0, 120);
      const parsedMarketValue = parseMarketValueText(body.marketValueEtb ?? rawMarketValueDisplay);
      const parsedTicketPrice = Number(body.ticketPriceEtb);
      const parsedTotalTickets = Number(body.totalTickets);
      const drawDateLocal = String(body.drawDateLocal || body.drawDateIso || '').trim();
      const specs = String(body.specs || '').trim().slice(0, 600);
      const location = authCheck.isAdmin
        ? String(body.location || '').trim().slice(0, 160)
        : '';
      const image =
        String(body.image || '').trim() ||
        '/src/assets/images/car_hyundai_tucson_2024_1795673880237.jpg';

      if (name.length < 2 || trim.length < 2) {
        res.status(400).json({ detail: 'Vehicle Name / Make and Trim / Edition are required.' });
        return;
      }
      if (category.length < 2) {
        res.status(400).json({ detail: 'Vehicle Category is required.' });
        return;
      }
      if (!Number.isFinite(parsedMarketValue) || parsedMarketValue <= 0) {
        res.status(400).json({ detail: 'Enter a valid estimated market value.' });
        return;
      }
      if (!Number.isFinite(parsedTicketPrice) || parsedTicketPrice <= 0) {
        res.status(400).json({ detail: 'Ticket Price in ETB must be greater than 0.' });
        return;
      }
      if (!Number.isFinite(parsedTotalTickets) || parsedTotalTickets < 1 || parsedTotalTickets > MAX_PARTICIPANTS_PER_LOTTERY) {
        res.status(400).json({
          detail: `Total Tickets must be between 1 and ${MAX_PARTICIPANTS_PER_LOTTERY}.`,
        });
        return;
      }
      const rawId = String(body.id || '').trim();
      const validId = /^[a-zA-Z0-9_\-]{2,128}$/.test(rawId)
        ? rawId
        : `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'vehicle'}-${Date.now().toString().slice(-4)}`;

      const drawDateIso = drawDateLocal.includes('+03:00')
        ? drawDateLocal
        : drawDateLocal
        ? `${drawDateLocal}:00+03:00`
        : new Date(Date.now() + 30 * 86400 * 1000).toISOString();
      const drawDateDisplay =
        String(body.drawDateDisplay || '').trim() || formatEatDateDisplayServer(drawDateLocal || drawDateIso);

      const parsedServiceFee = authCheck.isAdmin
        ? body.serviceFeeEtb !== undefined &&
          body.serviceFeeEtb !== null &&
          String(body.serviceFeeEtb).trim() !== ''
          ? Number(body.serviceFeeEtb)
          : SERVICE_FEE_PER_TICKET_ETB
        : SERVICE_FEE_PER_TICKET_ETB;
      const permitNumber = authCheck.isAdmin
        ? String(body.permitNumber || '').trim().slice(0, 120)
        : '';
      const inspectionLocation = authCheck.isAdmin
        ? String(body.inspectionLocation || '').trim().slice(0, 200)
        : '';
      const requireFullSoldBeforeDraw = Boolean(body.requireFullSoldBeforeDraw);
      const clonedFromLotteryId = String(body.clonedFromLotteryId || '').trim().slice(0, 128);

      if (authCheck.isAdmin && (!Number.isFinite(parsedServiceFee) || parsedServiceFee < 0)) {
        res.status(400).json({ detail: 'Service Fee in ETB must be 0 or greater.' });
        return;
      }

      const requestedOperator = String(body.operatorEmail || '').trim().toLowerCase();
      const operatorEmail = authCheck.isAdmin && requestedOperator ? requestedOperator : authCheck.email;

      const state = ensureStore();
      const existingIdx = state.lotteries.findIndex((l) => l.id === validId);
      if (
        existingIdx >= 0 &&
        !authCheck.isAdmin &&
        (state.lotteries[existingIdx].operatorEmail || '').trim().toLowerCase() !== authCheck.email
      ) {
        res.status(403).json({ detail: 'Forbidden: you cannot overwrite a lottery owned by another operator.' });
        return;
      }
      const serviceFeeEtb = authCheck.isAdmin
        ? Math.round(parsedServiceFee)
        : existingIdx >= 0
        ? getLotteryServiceFeeEtb(state.lotteries[existingIdx])
        : SERVICE_FEE_PER_TICKET_ETB;
      const newLottery: LotteryRow = {
        id: validId,
        name,
        trim,
        category,
        ...(carModelYear ? { carModelYear } : {}),
        ...(startingTicketNumber ? { startingTicketNumber } : {}),
        ...(rawMarketValueDisplay ? { marketValueDisplay: rawMarketValueDisplay } : {}),
        image,
        marketValueEtb: parsedMarketValue,
        ticketPriceEtb: Math.round(parsedTicketPrice),
        serviceFeeEtb,
        ...(permitNumber ? { permitNumber } : {}),
        ...(inspectionLocation ? { inspectionLocation } : {}),
        requireFullSoldBeforeDraw,
        totalTickets: Math.round(parsedTotalTickets),
        ticketsSold: existingIdx >= 0 ? state.lotteries[existingIdx].ticketsSold : 0,
        drawDateIso,
        drawDateDisplay,
        specs,
        terms: DEFAULT_LOTTERY_TERMS,
        location,
        operatorEmail,
        status: existingIdx >= 0 ? state.lotteries[existingIdx].status : 'active',
      };

      if (existingIdx >= 0) {
        state.lotteries[existingIdx] = newLottery;
      } else {
        state.lotteries.unshift(newLottery);
      }

      appendOperatorAuditLog(state, {
        action: clonedFromLotteryId
          ? 'LOTTERY_CLONED'
          : existingIdx >= 0
          ? 'LOTTERY_UPDATED'
          : 'LOTTERY_CREATED',
        actorEmail: authCheck.email,
        actorRole: authCheck.isAdmin ? 'admin' : 'operator',
        lotteryId: newLottery.id,
        summary: clonedFromLotteryId
          ? `Cloned ${newLottery.name} (${newLottery.id}) from ${clonedFromLotteryId} with ${newLottery.serviceFeeEtb} ETB service fee.`
          : `${existingIdx >= 0 ? 'Updated' : 'Created'} lottery ${newLottery.name} (${newLottery.id}) · Fee ${newLottery.serviceFeeEtb} ETB.`,
      });

      writeStore(state);
      res.status(201).json(newLottery);
    });
  });

  app.delete('/api/lotteries/:lotteryId', async (req: Request, res: Response) => {
    const authCheck = await verifyStaffAuth(req);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ detail: authCheck.detail, ...(authCheck.code ? { code: authCheck.code } : {}) });
      return;
    }
    await withTxLock(async () => {
      const lotteryId = String(req.params.lotteryId || '').trim();
      const state = ensureStore();
      const idx = state.lotteries.findIndex((l) => l.id === lotteryId);
      if (idx < 0) {
        res.status(404).json({ detail: 'Lottery not found.' });
        return;
      }
      const target = state.lotteries[idx];
      if (!authCheck.isAdmin && (target.operatorEmail || '').trim().toLowerCase() !== authCheck.email) {
        res.status(403).json({ detail: 'Forbidden: you are not assigned to delete this lottery.' });
        return;
      }
      state.lotteries.splice(idx, 1);
      appendOperatorAuditLog(state, {
        action: 'LOTTERY_DELETED',
        actorEmail: authCheck.email,
        actorRole: authCheck.isAdmin ? 'admin' : 'operator',
        lotteryId,
        summary: `Deleted lottery ${target.name} (${lotteryId}).`,
      });
      writeStore(state);
      res.json({ ok: true, id: lotteryId });
    });
  });

  app.put('/api/lotteries/:lotteryId', async (req: Request, res: Response) => {
    const authCheck = await verifyStaffAuth(req);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ detail: authCheck.detail, ...(authCheck.code ? { code: authCheck.code } : {}) });
      return;
    }
    const staffAuth = authCheck;
    await withTxLock(async () => {
      const lotteryId = String(req.params.lotteryId || '').trim();
      const state = ensureStore();
      const lottery = state.lotteries.find((l) => l.id === lotteryId);
      if (!lottery) {
        res.status(404).json({ detail: 'Lottery not found.' });
        return;
      }
      if (!staffAuth.isAdmin && (lottery.operatorEmail || '').trim().toLowerCase() !== staffAuth.email) {
        res.status(403).json({ detail: 'Forbidden: you are not assigned to edit this lottery.' });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      if (body.name !== undefined) {
        const name = String(body.name || '').trim().slice(0, 120);
        if (name.length < 2) {
          res.status(400).json({ detail: 'Vehicle name must be at least 2 characters.' });
          return;
        }
        lottery.name = name;
      }
      if (body.ticketPriceEtb !== undefined) {
        const price = Number(body.ticketPriceEtb);
        if (!Number.isFinite(price) || price <= 0) {
          res.status(400).json({ detail: 'Ticket Price must be greater than 0.' });
          return;
        }
        lottery.ticketPriceEtb = Math.round(price);
      }
      if (body.totalTickets !== undefined) {
        const limit = Number(body.totalTickets);
        if (!Number.isFinite(limit) || limit < Math.max(1, lottery.ticketsSold) || limit > MAX_PARTICIPANTS_PER_LOTTERY) {
          res.status(400).json({
            detail: `Total ticket limit must be between ${Math.max(1, lottery.ticketsSold)} and ${MAX_PARTICIPANTS_PER_LOTTERY}.`,
          });
          return;
        }
        lottery.totalTickets = Math.round(limit);
      }
      if (authCheck.isAdmin && body.serviceFeeEtb !== undefined) {
        const fee = Number(body.serviceFeeEtb);
        if (!Number.isFinite(fee) || fee < 0) {
          res.status(400).json({ detail: 'Service fee must be 0 or greater.' });
          return;
        }
        lottery.serviceFeeEtb = Math.round(fee);
      }
      if (body.permitNumber !== undefined) {
        lottery.permitNumber = String(body.permitNumber || '').trim().slice(0, 120);
      }
      if (body.inspectionLocation !== undefined) {
        lottery.inspectionLocation = String(body.inspectionLocation || '').trim().slice(0, 200);
      }
      if (body.requireFullSoldBeforeDraw !== undefined) {
        lottery.requireFullSoldBeforeDraw = Boolean(body.requireFullSoldBeforeDraw);
      }
      if (body.drawDateIso !== undefined && String(body.drawDateIso).trim()) {
        lottery.drawDateIso = String(body.drawDateIso).trim();
        lottery.drawDateDisplay =
          String(body.drawDateDisplay || '').trim() || formatEatDateDisplayServer(lottery.drawDateIso);
      }
      if (body.status === 'active' || body.status === 'paused' || body.status === 'drawn') {
        lottery.status = body.status;
      }
      if (authCheck.isAdmin && body.operatorEmail !== undefined && String(body.operatorEmail).trim()) {
        lottery.operatorEmail = String(body.operatorEmail).trim().toLowerCase().slice(0, 160);
      }

      appendOperatorAuditLog(state, {
        action: 'LOTTERY_UPDATED',
        actorEmail: authCheck.email,
        actorRole: authCheck.isAdmin ? 'admin' : 'operator',
        lotteryId: lottery.id,
        summary: `Updated ${lottery.name} (${lottery.id}) · Price ${lottery.ticketPriceEtb} ETB · Fee ${getLotteryServiceFeeEtb(lottery)} ETB.`,
      });

      writeStore(state);
      res.json(lottery);
    });
  });

  app.patch('/api/lotteries/:lotteryId/rules', async (req: Request, res: Response) => {
    const authCheck = await verifyStaffAuth(req);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ detail: authCheck.detail, ...(authCheck.code ? { code: authCheck.code } : {}) });
      return;
    }
    await withTxLock(async () => {
      const lotteryId = String(req.params.lotteryId || '').trim();
      const state = ensureStore();
      const lottery = state.lotteries.find((l) => l.id === lotteryId);
      if (!lottery) {
        res.status(404).json({ detail: 'Lottery not found.' });
        return;
      }
      if (!authCheck.isAdmin && (lottery.operatorEmail || '').trim().toLowerCase() !== authCheck.email) {
        res.status(403).json({ detail: 'Forbidden: you are not assigned to this lottery.' });
        return;
      }
      const body = (req.body || {}) as Record<string, unknown>;
      const nextVal = Boolean(body.requireFullSoldBeforeDraw);
      lottery.requireFullSoldBeforeDraw = nextVal;
      appendOperatorAuditLog(state, {
        action: 'DRAW_LOCK_TOGGLED',
        actorEmail: authCheck.email,
        actorRole: authCheck.isAdmin ? 'admin' : 'operator',
        lotteryId: lottery.id,
        summary: `${nextVal ? 'Enabled' : 'Disabled'} full-sold draw lock on ${lottery.name} (${lottery.id}).`,
      });
      writeStore(state);
      res.json({ ok: true, lottery });
    });
  });

  app.post('/api/draws/lock', async (req: Request, res: Response) => {
    const authCheck = await verifyStaffAuth(req);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ detail: authCheck.detail, ...(authCheck.code ? { code: authCheck.code } : {}) });
      return;
    }

    await withTxLock(async () => {
      const body = (req.body || {}) as Record<string, unknown>;
      const lotteryId = String(body.lotteryId || '').trim();
      const state = ensureStore();
      const expiredCleaned = cleanupExpiredPendingOrders(state);
      const lottery = state.lotteries.find((item) => item.id === lotteryId);
      if (!lottery) {
        if (expiredCleaned) writeStore(state);
        res.status(404).json({ detail: 'Lottery not found.' });
        return;
      }
      if (!authCheck.isAdmin && (lottery.operatorEmail || '').trim().toLowerCase() !== authCheck.email) {
        if (expiredCleaned) writeStore(state);
        res.status(403).json({ detail: 'Forbidden: you are not the assigned operator for this vehicle.' });
        return;
      }
      if (lottery.status === 'drawn') {
        if (expiredCleaned) writeStore(state);
        res.status(409).json({ detail: 'Draw already completed for this lottery.' });
        return;
      }
      const pendingCount = state.orders.filter((order) => order.lotteryId === lottery.id && isPendingOrder(order)).length;
      if (pendingCount > 0) {
        if (expiredCleaned) writeStore(state);
        res.status(409).json({
          detail: `Cannot lock ticket pool: ${pendingCount} unreviewed Pending order(s) remain. Approve or reject them first.`,
        });
        return;
      }
      const cap = Math.min(
        Math.max(1, lottery.totalTickets || MAX_PARTICIPANTS_PER_LOTTERY),
        MAX_PARTICIPANTS_PER_LOTTERY
      );
      if (Boolean(lottery.requireFullSoldBeforeDraw) && (lottery.ticketsSold || 0) < cap) {
        if (expiredCleaned) writeStore(state);
        res.status(409).json({
          detail: `Draw locked: ${(lottery.ticketsSold || 0).toLocaleString('en-US')} / ${cap.toLocaleString('en-US')} tickets sold.`,
        });
        return;
      }

      const existing = state.drawLocks[lottery.id];
      if (existing?.status === 'locked') {
        res.json({
          lockId: existing.lockId,
          lotteryId: lottery.id,
          vehicle: lottery.name,
          lockedAt: existing.lockedAt,
          lockedParticipantCount: existing.entries.length,
          participants: existing.entries.map(({ ticketId, ticketNumber, combination, participantName, maskedPhone, country, location }) => ({
            ticketId, ticketNumber, combination, participantName, maskedPhone, country, location,
          })),
        });
        return;
      }
      const entries = collectRegisteredPoolEntries(state, lottery.id, true);
      if (entries.length === 0) {
        if (expiredCleaned) writeStore(state);
        res.status(400).json({ detail: 'No eligible confirmed paid tickets remain for this draw.' });
        return;
      }
      const lockedAt = new Date().toISOString();
      const lock: DrawLockRow = {
        lockId: crypto.randomBytes(24).toString('base64url'),
        lotteryId: lottery.id,
        lockedAt,
        actorEmail: authCheck.email,
        status: 'locked',
        entries,
        usedTicketIds: [],
      };
      state.drawLocks[lottery.id] = lock;
      appendOperatorAuditLog(state, {
        action: 'DRAW_POOL_LOCKED',
        actorEmail: authCheck.email,
        actorRole: authCheck.isAdmin ? 'admin' : 'operator',
        lotteryId: lottery.id,
        summary: `Locked ${entries.length.toLocaleString('en-US')} confirmed paid tickets for ${lottery.name}.`,
        details: `lockedAt=${lockedAt}`,
      });
      writeStore(state);
      res.json({
        lockId: lock.lockId,
        lotteryId: lottery.id,
        vehicle: lottery.name,
        lockedAt,
        lockedParticipantCount: entries.length,
        participants: entries.map(({ ticketId, ticketNumber, combination, participantName, maskedPhone, country, location }) => ({
          ticketId, ticketNumber, combination, participantName, maskedPhone, country, location,
        })),
      });
    });
  });

  app.post('/api/draws', async (req: Request, res: Response) => {
    const authCheck = await verifyStaffAuth(req);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ detail: authCheck.detail, ...(authCheck.code ? { code: authCheck.code } : {}) });
      return;
    }
    const staffAuth = authCheck;

    await withTxLock(async () => {
      const body = (req.body || {}) as Record<string, unknown>;
      const lotteryId = String(body.lotteryId || '').trim();
      const observer = String(body.observer || '').trim() || 'Addis Notary & Audit LLP';
      const winnerCity = String(body.winnerCity || '').trim() || 'Addis Ababa';
      const winnerNameOverride = String(body.winnerMaskedName || '').trim();

      const state = ensureStore();
      const expiredCleaned = cleanupExpiredPendingOrders(state);
      const lottery = state.lotteries.find((l) => l.id === lotteryId) || state.lotteries[0];
      if (!lottery) {
        if (expiredCleaned) writeStore(state);
        res.status(404).json({ detail: 'Lottery not found.' });
        return;
      }
      if (!staffAuth.isAdmin && (lottery.operatorEmail || '').trim().toLowerCase() !== staffAuth.email) {
        if (expiredCleaned) writeStore(state);
        res.status(403).json({ detail: 'Forbidden: you are not the assigned operator for this vehicle.' });
        return;
      }
      if (lottery.status === 'drawn') {
        if (expiredCleaned) writeStore(state);
        res.status(409).json({ detail: 'Draw already completed for this lottery.' });
        return;
      }

      {
      const lockId = String(body.lockId || '').trim();
      const drawLock = state.drawLocks[lottery.id];
      if (!drawLock || drawLock.lockId !== lockId || drawLock.status !== 'locked') {
        res.status(409).json({ detail: 'Lock the confirmed ticket pool before spinning.' });
        return;
      }
      if (drawLock.entries.length === 0) {
        res.status(400).json({ detail: 'The locked ticket pool is empty.' });
        return;
      }
      let draw: DigitByDigitDraw<RegisteredPoolEntry>;
      try {
        draw = drawDigitByDigitWinners(
          drawLock.entries.filter((entry) => !drawLock.usedTicketIds.includes(entry.ticketId)),
          (max) => crypto.randomInt(max)
        );
      } catch (caught) {
        const detail = caught instanceof Error ? caught.message : 'Unable to complete the digit draw.';
        res.status(detail.startsWith('At least three') ? 400 : 503).json({ detail });
        return;
      }

      const rawOutcome = recordDigitByDigitDrawServer(
        state,
        lottery,
        draw,
        drawLock.entries.length,
        staffAuth.email,
        observer,
        winnerCity
      );
      const outcome = rawOutcome as Record<string, unknown> & {
        prizeRecords: PrizeRow[];
        prizeRecord: PrizeRow;
      };
      drawLock.usedTicketIds.push(...draw.winners.map(({ entry }) => entry.ticketId));
      drawLock.status = 'completed';
      drawLock.result = outcome;
      appendOperatorAuditLog(state, {
        action: 'OFFICIAL_DRAW_EXECUTED',
        actorEmail: staffAuth.email,
        actorRole: staffAuth.isAdmin ? 'admin' : 'operator',
        lotteryId: lottery.id,
        drawId: String(outcome.drawId),
        summary: `Executed digit-by-digit three-prize draw ${String(outcome.drawId)} for ${lottery.name}. ${draw.winners.length} winners from ${drawLock.entries.length.toLocaleString('en-US')} locked tickets.`,
        details: `lockedAt=${drawLock.lockedAt}; attempts=${draw.attempts.length}; drawTimestamp=${String(outcome.drawTimestamp)}`,
      });
      writeStore(state);
      res.json({
        ...outcome,
        prizeRecord: sanitizePrize(outcome.prizeRecord),
        prizeRecords: outcome.prizeRecords.map(sanitizePrize),
        lockedAt: drawLock.lockedAt,
      });
      return;
      }

      const pendingForLottery = (state.orders || []).filter(
        (o) => o.lotteryId === lottery.id && isPendingOrder(o)
      );
      if (pendingForLottery.length > 0) {
        if (expiredCleaned) writeStore(state);
        res.status(409).json({
          detail: `Cannot execute official draw: ${pendingForLottery.length} unreviewed Pending order(s) remain for ${lottery.name}. Approve or reject all pending receipts first.`,
        });
        return;
      }

      const cap = Math.min(
        Math.max(1, lottery.totalTickets || MAX_PARTICIPANTS_PER_LOTTERY),
        MAX_PARTICIPANTS_PER_LOTTERY
      );
      if (Boolean(lottery.requireFullSoldBeforeDraw) && (lottery.ticketsSold || 0) < cap) {
        if (expiredCleaned) writeStore(state);
        res.status(409).json({
          detail: `Draw locked: ${(lottery.ticketsSold || 0).toLocaleString('en-US')} / ${cap.toLocaleString('en-US')} tickets sold. All ${cap.toLocaleString('en-US')} tickets must be sold before unlocking the draw.`,
        });
        return;
      }

      const pool = collectRegisteredPoolEntries(state, lottery.id, true);
      if (pool.length === 0) {
        if (expiredCleaned) writeStore(state);
        res.status(400).json({
          detail:
            'Cannot execute draw: all registered entries for this vehicle belong to previous prize winners or no eligible verified tickets remain.',
        });
        return;
      }

      const blocked = getBlockedDrawCombinations(state, lottery.id);
      const r1 = pickUnregisteredDigits(blocked);
      const r2 = pickUnregisteredDigits(blocked, new Set([formatCanonical(r1)]));
      const picked = pool[crypto.randomInt(0, pool.length)];

      const drawNum = crypto.randomInt(1000, 10000);
      const year = new Date().getFullYear();
      const drawId = `ECL-${year}-${drawNum}`;
      const verificationHash = `0x${crypto.randomBytes(6).toString('hex')}`;
      const now = new Date();
      const todayDisplay = now.toLocaleDateString('en-US', {
        month: 'short',
        day: '2-digit',
        year: 'numeric',
      });
      const timestampIso = now.toISOString();
      const timestampDisplay = `${todayDisplay} · ${now.toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      })}`;
      const participantName = (winnerNameOverride || picked.participantName).slice(0, 60);
      const initials =
        participantName
          .split(/\s+/)
          .map((p) => p[0]?.toUpperCase() || '')
          .join('')
          .slice(0, 2) || 'EW';

      const winnerRecord: WinnerRow = {
        id: `win-${Date.now()}`,
        maskedName: participantName,
        participantName,
        initials,
        city: winnerCity,
        carWon: lottery.name,
        ticketNumber: picked.combination,
        winningTicketId: picked.ticketId,
        maskedPhone: picked.maskedPhone,
        drawDate: todayDisplay,
        prizeValueEtb: lottery.marketValueEtb,
        auditRef: drawId,
      };
      const auditRecord: AuditLogRow = {
        drawId,
        vehicle: lottery.name,
        drawDate: todayDisplay,
        totalPool: Math.max(1, lottery.ticketsSold || lottery.totalTickets),
        winningTicket: picked.combination,
        winningTicketId: picked.ticketId,
        maskedPhone: picked.maskedPhone,
        verificationHash,
        observer,
      };
      const prizeRecord: PrizeRow = {
        prizeId: `PRZ-${year}-${drawNum}`,
        drawId,
        lotteryId: lottery.id,
        vehicle: lottery.name,
        prizeValueEtb: lottery.marketValueEtb,
        winningTicketId: picked.ticketId,
        winningCombination: picked.combination,
        participantName,
        phoneNumber: normalizePhoneKey(picked.phoneNumber) || picked.phoneNumber,
        maskedPhone: picked.maskedPhone,
        awardedAt: timestampDisplay,
        claimStatus: 'Assigned',
      };

      const r1Canonical = formatCanonical(r1);
      const r2Canonical = formatCanonical(r2);
      const r3Result: DrawResultRow = {
        id: `${drawId}-R3`,
        drawId,
        lotteryId: lottery.id,
        vehicle: lottery.name,
        roundNumber: 3,
        sequence: picked.digits,
        combination: picked.combination,
        displayCombination: formatBracket(picked.combination),
        outcomeStatus: 'REGISTERED_MATCH',
        winningTicketId: picked.ticketId,
        participantName,
        maskedPhone: picked.maskedPhone,
        timestampIso,
        timestampDisplay,
      };
      const r2Result: DrawResultRow = {
        id: `${drawId}-R2`,
        drawId,
        lotteryId: lottery.id,
        vehicle: lottery.name,
        roundNumber: 2,
        sequence: r2,
        combination: r2Canonical,
        displayCombination: formatBracket(r2Canonical),
        outcomeStatus: 'UNREGISTERED_REDRAW',
        timestampIso,
        timestampDisplay,
      };
      const r1Result: DrawResultRow = {
        id: `${drawId}-R1`,
        drawId,
        lotteryId: lottery.id,
        vehicle: lottery.name,
        roundNumber: 1,
        sequence: r1,
        combination: r1Canonical,
        displayCombination: formatBracket(r1Canonical),
        outcomeStatus: 'UNREGISTERED_REDRAW',
        timestampIso,
        timestampDisplay,
      };

      const latestDraw: LatestDrawRow = {
        drawId,
        lotteryId: lottery.id,
        vehicle: lottery.name,
        drawDate: todayDisplay,
        round1Sequence: r1,
        round2Sequence: r2,
        round3Sequence: picked.digits,
        winningCombination: picked.combination,
        winningTicketId: picked.ticketId,
        participantName,
        maskedPhone: picked.maskedPhone,
        verificationHash,
      };

      lottery.status = 'drawn';
      state.winners.unshift(winnerRecord);
      state.auditLogs.unshift(auditRecord);
      state.prizes.unshift(prizeRecord);
      state.drawResults.unshift(r3Result, r2Result, r1Result);
      state.latestDraw = latestDraw;

      appendOperatorAuditLog(state, {
        action: 'OFFICIAL_DRAW_EXECUTED',
        actorEmail: staffAuth.email,
        actorRole: staffAuth.isAdmin ? 'admin' : 'operator',
        lotteryId: lottery.id,
        drawId,
        summary: `Executed official 3-round draw ${drawId} for ${lottery.name}. Winner: ${picked.combination} (${picked.ticketId}).`,
      });

      writeStore(state);

      res.json({
        ...latestDraw,
        winningTicket: picked.combination,
        winnerCity,
        observer,
        winnerRecord,
        auditRecord,
        prizeRecord: sanitizePrize(prizeRecord),
        roundResults: [r3Result, r2Result, r1Result],
      });
    });
  });

  app.post('/api/draws/backup', async (req: Request, res: Response) => {
    const authCheck = await verifyStaffAuth(req);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ detail: authCheck.detail, ...(authCheck.code ? { code: authCheck.code } : {}) });
      return;
    }
    const staffAuth = authCheck;

    await withTxLock(async () => {
      const body = (req.body || {}) as Record<string, unknown>;
      const lotteryId = String(body.lotteryId || '').trim();
      const lockId = String(body.lockId || '').trim();
      const state = ensureStore();
      const lottery = state.lotteries.find((item) => item.id === lotteryId);
      if (!lottery) {
        res.status(404).json({ detail: 'Lottery not found.' });
        return;
      }
      if (!staffAuth.isAdmin && (lottery.operatorEmail || '').trim().toLowerCase() !== staffAuth.email) {
        res.status(403).json({ detail: 'Forbidden: you are not the assigned operator for this vehicle.' });
        return;
      }
      const drawLock = state.drawLocks[lottery.id];
      if (!drawLock || drawLock.lockId !== lockId || drawLock.status !== 'completed') {
        res.status(409).json({ detail: 'Complete the official draw before selecting a backup winner.' });
        return;
      }
      const used = new Set(drawLock.usedTicketIds);
      const remaining = drawLock.entries.filter((entry) => !used.has(entry.ticketId));
      if (remaining.length === 0) {
        res.status(409).json({ detail: 'No unused tickets remain in the locked pool.' });
        return;
      }
      const picked = remaining[crypto.randomInt(0, remaining.length)];
      const previousDraw = state.latestDraw;
      const outcome = recordOneSpinWinner(
        state,
        lottery,
        picked,
        drawLock.entries.length,
        staffAuth.email,
        previousDraw?.observer || 'Addis Notary & Audit LLP',
        String(body.winnerCity || previousDraw?.winnerCity || 'Location pending confirmation'),
        true
      );
      drawLock.usedTicketIds.push(picked.ticketId);
      drawLock.backupResults = [outcome, ...(drawLock.backupResults || [])];
      appendOperatorAuditLog(state, {
        action: 'BACKUP_WINNER_SELECTED',
        actorEmail: staffAuth.email,
        actorRole: staffAuth.isAdmin ? 'admin' : 'operator',
        lotteryId: lottery.id,
        drawId: String(outcome.drawId),
        summary: `Selected backup winner ${picked.ticketId} for ${lottery.name}.`,
        details: `lockedParticipantCount=${drawLock.entries.length}`,
      });
      writeStore(state);
      res.json({ ...outcome, lockedAt: drawLock.lockedAt });
    });
  });

  app.post('/api/draws/winner-sms', async (req: Request, res: Response) => {
    const authCheck = await verifyStaffAuth(req);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ detail: authCheck.detail, ...(authCheck.code ? { code: authCheck.code } : {}) });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const lotteryId = String(body.lotteryId || '').trim();
    const lockId = String(body.lockId || '').trim();
    const ticketId = String(body.ticketId || '').trim();
    const state = ensureStore();
    const lottery = state.lotteries.find((item) => item.id === lotteryId);
    if (!lottery) {
      res.status(404).json({ detail: 'Lottery not found.' });
      return;
    }
    if (!authCheck.isAdmin && (lottery.operatorEmail || '').trim().toLowerCase() !== authCheck.email) {
      res.status(403).json({ detail: 'Forbidden: you are not the assigned operator for this vehicle.' });
      return;
    }
    const drawLock = state.drawLocks[lottery.id];
    if (!drawLock || drawLock.lockId !== lockId) {
      res.status(404).json({ detail: 'Draw record not found.' });
      return;
    }
    const results = [drawLock.result, ...(drawLock.backupResults || [])];
    let winner: (Record<string, unknown> & { phoneNumber?: string }) | undefined;
    for (const result of results) {
      if (!result) continue;
      const prizeWinners = Array.isArray(result.prizeWinners)
        ? result.prizeWinners as Array<Record<string, unknown>>
        : [];
      const prizeWinner = prizeWinners.find((item) => item.winningTicketId === ticketId);
      if (prizeWinner) {
        const lockedEntry = drawLock.entries.find((item) => item.ticketId === ticketId);
        winner = {
          ...prizeWinner,
          drawId: result.drawId,
          phoneNumber: lockedEntry?.phoneNumber || '',
        };
        break;
      }
      if (result.winningTicketId === ticketId) {
        winner = result;
        break;
      }
    }
    if (!winner) {
      res.status(404).json({ detail: 'Winner ticket not found in this locked draw.' });
      return;
    }
    if (!ETHIO_SMS_GATEWAY_URL || !ETHIO_SMS_API_KEY) {
      res.status(503).json({ detail: 'SMS gateway is not configured.' });
      return;
    }
    const destination = normalizeEthioPhone(String(winner.phoneNumber || '')).replace(/\s+/g, '');
    if (!/^\+251[79]\d{8}$/.test(destination)) {
      res.status(400).json({ detail: 'Winner phone number is invalid.' });
      return;
    }
    try {
      const response = await fetch(ETHIO_SMS_GATEWAY_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ETHIO_SMS_API_KEY}`,
        },
        body: JSON.stringify({
          to: destination,
          sender_id: ETHIO_SMS_SENDER_ID,
          message: `Congratulations ${String(winner.participantName || 'Winner')}! Ticket ${ticketId} won the ${lottery.name}. Our team will contact you shortly.`,
        }),
      });
      if (!response.ok) {
        res.status(502).json({ detail: `SMS gateway returned HTTP ${response.status}.` });
        return;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'network error';
      res.status(502).json({ detail: `SMS gateway request failed: ${message.slice(0, 160)}` });
      return;
    }
    await withTxLock(async () => {
      const currentState = ensureStore();
      appendOperatorAuditLog(currentState, {
        action: 'WINNER_SMS_SENT',
        actorEmail: authCheck.email,
        actorRole: authCheck.isAdmin ? 'admin' : 'operator',
        lotteryId: lottery.id,
        drawId: String(winner.drawId || ''),
        summary: `Sent winner notification SMS for ticket ${ticketId}.`,
      });
      writeStore(currentState);
    });
    res.json({ sent: true });
  });

  app.get('/api/lotteries/:lotteryId/availability', (req: Request, res: Response) => {
    const state = ensureStore();
    if (cleanupExpiredPendingOrders(state)) {
      writeStore(state);
    }
    const lottery = state.lotteries.find((l) => l.id === req.params.lotteryId);
    if (!lottery || !isCustomerVisibleLottery(lottery)) {
      res.status(404).json({ detail: 'Lottery not found.' });
      return;
    }
    const cap = Math.min(lottery.totalTickets || MAX_PARTICIPANTS_PER_LOTTERY, MAX_PARTICIPANTS_PER_LOTTERY);
    const gridTotal = Math.min(cap, TICKET_GRID_MAX);
    const sold = lottery.ticketsSold || 0;
    const pendingNums = getPendingTicketNumbersServer(state, lottery.id);
    res.json({
      lotteryId: lottery.id,
      totalTickets: cap,
      gridTotal,
      ticketsSold: sold,
      pendingCount: pendingNums.size,
      remaining: Math.max(0, cap - sold),
      serviceFeeEtb: getLotteryServiceFeeEtb(lottery),
      requireFullSoldBeforeDraw: Boolean(lottery.requireFullSoldBeforeDraw),
      permitNumber: lottery.permitNumber || '',
      inspectionLocation: lottery.inspectionLocation || lottery.location,
      takenCombinations: Array.from(getTakenCombinations(state, lottery.id)).sort(),
      pendingCombinations: Array.from(getPendingCombinations(state, lottery.id)).sort(),
      takenTicketNumbers: Array.from(getTakenTicketNumbersServer(state, lottery.id)).sort(),
      pendingTicketNumbers: Array.from(pendingNums).sort(),
    });
  });

  const receiptUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_RECEIPT_SIZE_BYTES, files: 1 },
  });

  const optionalReceiptUploadMiddleware = (req: Request, res: Response, next: NextFunction) => {
    const contentType = String(req.headers['content-type'] || '').toLowerCase();
    if (!contentType.includes('multipart/form-data')) {
      next();
      return;
    }
    receiptUpload.single('paymentReceipt')(req, res, (err: unknown) => {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          res.status(400).json({ detail: 'Payment receipt image must be 10MB or smaller.' });
          return;
        }
        const message = err instanceof Error ? err.message : 'Invalid file upload payload.';
        res.status(400).json({ detail: message });
        return;
      }
      next();
    });
  };

  const requireCustomerOrderSession = (req: Request, res: Response, next: NextFunction) => {
    if (!verifyOriginHostIfPresent(req)) {
      res.status(403).json({ detail: 'Invalid request origin.' });
      return;
    }
    const session = verifyCustomerSessionCookie(req);
    if (!session) {
      res.status(401).json({
        code: 'AUTH_REQUIRED',
        detail: 'Please login or register to select and buy tickets.',
      });
      return;
    }
    const state = ensureStore();
    const participant = (state.participants || []).find(
      (p) => p.compactPhone === session.phone || p.id === session.sub
    );
    if (!participant) {
      clearCustomerSessionCookie(res);
      res.status(401).json({
        code: 'AUTH_REQUIRED',
        detail: 'Please login or register to select and buy tickets.',
      });
      return;
    }
    (req as Request & { customerSession?: { phone: string; participant: ParticipantRow } }).customerSession = {
      phone: participant.compactPhone,
      participant,
    };
    next();
  };

  app.post('/api/orders', requireCustomerOrderSession, optionalReceiptUploadMiddleware, async (req: Request, res: Response) => {
    await withTxLock(async () => {
      const custCtx = (req as Request & { customerSession?: { phone: string; participant: ParticipantRow } }).customerSession;
      if (!custCtx) {
        res.status(401).json({
          code: 'AUTH_REQUIRED',
          detail: 'Please login or register to select and buy tickets.',
        });
        return;
      }
      const body = (req.body || {}) as Record<string, unknown>;
      const lotteryId = String(body.lotteryId || '').trim();
      const participantName = String(body.participantName || custCtx.participant.participantName || '').trim();
      const rawPhone = String(body.phoneNumber || custCtx.participant.phoneNumber || '').trim();
      const rawTickets = parseJsonStringArrayField(body.ticketNumbers);
      const senderAccountNumber = String(body.senderAccountNumber || '')
        .trim()
        .slice(0, 80);
      const rawPaymentChannel = String(body.paymentChannel || 'Telebirr').trim();
      const paymentChannel: PaymentChannel =
        rawPaymentChannel === 'CBE' ? 'CBE' : 'Telebirr';
      const normalizedTxRef = normalizeTransactionRef(body.transactionRef || body.telebirrRef || '');
      const agentCode = String(body.agentCode || '')
        .trim()
        .replace(/[^A-Za-z0-9_\-]/g, '')
        .slice(0, 64);
      const lang = body.lang === 'am' ? 'am' : body.lang === 'om' ? 'om' : 'en';
      const userId = typeof body.userId === 'string' ? body.userId.trim() : undefined;
      const uploadedFile = (req as Request & { file?: Express.Multer.File }).file;

      let validatedReceipt: {
        buffer: Buffer;
        ext: '.png' | '.jpg';
        mimeType: 'image/png' | 'image/jpeg';
        originalFilename: string;
        sizeBytes: number;
      } | null = null;

      if (uploadedFile) {
        if (uploadedFile.size > MAX_RECEIPT_SIZE_BYTES) {
          res.status(400).json({ detail: 'Payment receipt image must be 10MB or smaller.' });
          return;
        }
        const detected = inspectReceiptMagicBytes(uploadedFile.buffer);
        if (!detected) {
          res.status(400).json({
            detail: 'Invalid proof of payment file. Only PNG or JPG/JPEG images up to 10MB are accepted.',
          });
          return;
        }
        validatedReceipt = {
          buffer: uploadedFile.buffer,
          ext: detected.ext,
          mimeType: detected.mimeType,
          originalFilename: sanitizeOriginalFilename(uploadedFile.originalname),
          sizeBytes: uploadedFile.size,
        };
      }

      const state = ensureStore();
      cleanupExpiredPendingOrders(state);

      if (!normalizedTxRef || !/^[A-Z0-9_\-./]{3,64}$/.test(normalizedTxRef)) {
        res.status(400).json({
          detail: 'Transaction Reference / ID is required (e.g., Telebirr DET... or CBE FT...).',
        });
        return;
      }

      if (isDuplicateActiveTransactionRef(state, normalizedTxRef)) {
        res.status(409).json({
          code: 'DUPLICATE_TRANSACTION_REF',
          detail: `Transaction Reference "${normalizedTxRef}" has already been submitted for an active Pending or confirmed Sold order.`,
        });
        return;
      }

      const lottery = state.lotteries.find((l) => l.id === lotteryId);
      if (!lottery || !isCustomerVisibleLottery(lottery)) {
        res.status(404).json({ detail: 'Active lottery not found.' });
        return;
      }
      if (participantName.length < 2) {
        res.status(400).json({ detail: 'Participant full name is required (at least 2 characters).' });
        return;
      }

      const cleanPhone = normalizeEthioPhone(rawPhone);
      const compactPhone = cleanPhone.replace(/\s+/g, '');
      if (!/^\+251[79]\d{8}$/.test(compactPhone)) {
        res.status(400).json({ detail: 'Enter a valid Ethiopian mobile number (+251 9XX XXX XXX).' });
        return;
      }
      if (compactPhone !== custCtx.phone) {
        res.status(403).json({
          detail: 'Submitted phone number must match your signed-in account.',
        });
        return;
      }

      upsertRegisteredParticipant(state, cleanPhone, compactPhone, participantName);

      if (rawTickets.length < 1 || rawTickets.length > 10) {
        res.status(400).json({ detail: 'Select between 1 and 10 ticket numbers.' });
        return;
      }

      const cap = Math.min(lottery.totalTickets || MAX_PARTICIPANTS_PER_LOTTERY, MAX_PARTICIPANTS_PER_LOTTERY);
      const gridTotal = Math.min(cap, TICKET_GRID_MAX);
      const soldTicketNums = computeGridSoldTicketNumbersServer(state, lottery);
      const pendingTicketNums = getPendingTicketNumbersServer(state, lottery.id);

      const seen = new Set<string>();
      const canonicalTickets: string[] = [];
      const resolvedIndexNumbers: string[] = [];

      for (const rawEntry of rawTickets) {
        const ticketNum = parseTicketNumber001To2000Server(rawEntry);
        if (!ticketNum || Number(ticketNum) > gridTotal) {
          res.status(400).json({
            detail: `Select valid ticket numbers between 0001 and ${formatTicketNumber3Server(gridTotal)}.`,
          });
          return;
        }
        if (seen.has(ticketNum)) {
          res.status(400).json({ detail: `Duplicate ticket number: #${ticketNum}.` });
          return;
        }
        if (soldTicketNums.has(ticketNum)) {
          res.status(400).json({ detail: `Ticket #${ticketNum} is already sold.` });
          return;
        }
        if (pendingTicketNums.has(ticketNum)) {
          res.status(400).json({
            detail: `Ticket #${ticketNum} is currently pending payment. Please choose another available ticket.`,
          });
          return;
        }
        seen.add(ticketNum);
        canonicalTickets.push(ticketNum);
        resolvedIndexNumbers.push(ticketNum);
      }

      const remaining = Math.max(0, cap - lottery.ticketsSold);
      if (canonicalTickets.length > remaining) {
        res.status(400).json({
          detail: `Participant cap (${cap.toLocaleString('en-US')}) exceeded. Only ${remaining} slot(s) remaining.`,
        });
        return;
      }

      let storedReceiptFields: Partial<OrderRow> = {};
      if (validatedReceipt) {
        fs.mkdirSync(RECEIPTS_DIR, { recursive: true });
        const receiptSha256 = crypto
          .createHash('sha256')
          .update(validatedReceipt.buffer)
          .digest('hex');
        const duplicateOrderIds = (state.orders || [])
          .filter((o) => o.receiptSha256 && o.receiptSha256 === receiptSha256)
          .map((o) => o.id);
        const storedFilename = `receipt-${crypto.randomUUID()}${validatedReceipt.ext}`;
        const destPath = path.resolve(RECEIPTS_DIR, storedFilename);
        if (!destPath.startsWith(RECEIPTS_DIR + path.sep)) {
          res.status(500).json({ detail: 'Failed to store payment receipt safely.' });
          return;
        }
        fs.writeFileSync(destPath, validatedReceipt.buffer);
        storedReceiptFields = {
          receiptUrl: `/api/receipts/${storedFilename}`,
          receiptFilename: validatedReceipt.originalFilename,
          receiptMimeType: validatedReceipt.mimeType,
          receiptSizeBytes: validatedReceipt.sizeBytes,
          receiptSha256,
          duplicateReceiptImage: duplicateOrderIds.length > 0,
          ...(duplicateOrderIds.length > 0
            ? { duplicateReceiptOrderIds: duplicateOrderIds.slice(0, 10) }
            : {}),
        };
      }

      const qty = canonicalTickets.length;
      const perTicketFee = getLotteryServiceFeeEtb(lottery);
      const serviceFee = qty * perTicketFee;
      const totalPaid = qty * lottery.ticketPriceEtb + serviceFee;
      const orderNum = Math.floor(10000 + Math.random() * 89999);
      const orderId = `ORD-${orderNum}`;
      const prepayId = `TB-PREPAY-${orderNum}-${Math.floor(1000 + Math.random() * 8999)}`;
      const ticketIds = canonicalTickets.map((_, idx) => `TKT-${orderNum}-${idx + 1}`);
      const sandboxMode = isEffectiveSandboxMode();
      const checkoutUrl = sandboxMode
        ? `/telebirr/checkout/${orderId}?lang=${lang}`
        : `${TELEBIRR_BASE_URL.replace(/\/+$/, '')}/h5/pay?prepay_id=${prepayId}&merch_order_id=${orderId}&app_id=${TELEBIRR_MERCHANT_APP_ID}`;
      const nowMs = Date.now();
      const expiresAtIso = new Date(nowMs + PENDING_HOLD_TTL_MS).toISOString();

      const record: OrderRow = {
        id: orderId,
        ...(userId ? { userId } : {}),
        lotteryId: lottery.id,
        operatorEmail: lottery.operatorEmail || PRIMARY_ADMIN_EMAIL,
        participantName,
        carName: lottery.name,
        drawDateDisplay: lottery.drawDateDisplay,
        ticketNumbers: canonicalTickets,
        ticketIds,
        ...(resolvedIndexNumbers.length === canonicalTickets.length
          ? { ticketIndexNumbers: resolvedIndexNumbers }
          : {}),
        ticketPriceEtb: lottery.ticketPriceEtb,
        serviceFeeEtb: serviceFee,
        totalPaidEtb: totalPaid,
        phoneNumber: cleanPhone,
        maskedPhone: maskPhone(cleanPhone),
        prepayId,
        telebirrRef: normalizedTxRef,
        transactionRef: normalizedTxRef,
        paymentChannel,
        ...(agentCode ? { agentCode } : {}),
        purchasedAtMs: nowMs,
        expiresAtIso,
        checkoutUrl,
        sandboxMode,
        ...(senderAccountNumber ? { senderAccountNumber } : {}),
        ...storedReceiptFields,
        purchasedAt: formatNowDisplay(),
        paymentStatus: 'PENDING',
        status: 'PENDING',
      };

      // ticketsSold is NOT incremented until Operator/Admin approval or Telebirr notify confirms PAID
      state.orders.unshift(record);
      appendOperatorNotification(state, {
        type: 'RECEIPT_SUBMITTED',
        title: 'New Ticket Receipt Submitted',
        message: `${participantName} submitted ${paymentChannel} Ref ${normalizedTxRef} for ${canonicalTickets.map((t) => `#${t}`).join(', ')} (${totalPaid.toLocaleString('en-US')} ETB).`,
        participantName,
        phoneNumber: cleanPhone,
        maskedPhone: maskPhone(cleanPhone),
        lotteryId: lottery.id,
        carName: lottery.name,
        orderId,
        ticketNumbers: canonicalTickets,
        totalPaidEtb: totalPaid,
        transactionRef: normalizedTxRef,
        paymentChannel,
        operatorEmail: lottery.operatorEmail || PRIMARY_ADMIN_EMAIL,
      });
      writeStore(state);
      res.status(201).json(record);
    });
  });

  app.post('/api/orders/:orderId/approve', async (req: Request, res: Response) => {
    const authCheck = await verifyStaffAuth(req);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ detail: authCheck.detail, ...(authCheck.code ? { code: authCheck.code } : {}) });
      return;
    }

    await withTxLock(async () => {
      const orderId = String(req.params.orderId || '').trim();
      const state = ensureStore();
      const expiredCleaned = cleanupExpiredPendingOrders(state);
      const order = state.orders.find((o) => o.id === orderId);
      if (!order) {
        if (expiredCleaned) writeStore(state);
        res.status(404).json({ detail: 'Order not found.' });
        return;
      }

      const ownerLottery = state.lotteries.find((l) => l.id === order.lotteryId);
      const ownerEmail = String(order.operatorEmail || ownerLottery?.operatorEmail || '')
        .trim()
        .toLowerCase();
      if (!authCheck.isAdmin && ownerEmail !== authCheck.email) {
        if (expiredCleaned) writeStore(state);
        res.status(403).json({ detail: 'Forbidden: you are not assigned to approve orders for this lottery.' });
        return;
      }
      if (String(order.status || '').toUpperCase() === 'CANCELLED') {
        res.status(409).json({ detail: 'Cancelled orders cannot be approved.' });
        return;
      }

      if (isPaidOrder(order)) {
        res.json({
          ok: true,
          idempotent: true,
          alreadyPaid: true,
          order,
          smsReceipt: null,
        });
        return;
      }
      if (String(order.status || '').toUpperCase() === 'FAILED') {
        if (expiredCleaned) writeStore(state);
        res.status(409).json({
          detail: order.rejectionReason || 'Rejected or expired orders cannot be approved.',
        });
        return;
      }

      const lottery = state.lotteries.find((l) => l.id === order.lotteryId);
      if (!lottery) {
        res.status(404).json({ detail: 'Lottery not found for order.' });
        return;
      }

      const qty = order.ticketNumbers.length;
      const cap = Math.min(
        lottery.totalTickets || MAX_PARTICIPANTS_PER_LOTTERY,
        MAX_PARTICIPANTS_PER_LOTTERY
      );
      if (lottery.ticketsSold + qty > cap) {
        res.status(409).json({
          detail: `Participant cap (${cap.toLocaleString('en-US')}) reached before approval.`,
        });
        return;
      }

      const takenCombos = getTakenCombinations(state, lottery.id);
      const takenNums = getTakenTicketNumbersServer(state, lottery.id);
      for (const item of order.ticketNumbers) {
        const ticketNum = parseTicketNumber001To2000Server(item);
        if (ticketNum ? takenNums.has(ticketNum) : takenCombos.has(item)) {
          res.status(409).json({
            detail: `Ticket ${formatBracket(item)} was already confirmed by another paid order.`,
          });
          return;
        }
      }

      if (!order.telebirrRef || order.telebirrRef.startsWith('TB-PEND-')) {
        order.telebirrRef = `TB-APR-${order.id.replace(/^ORD-/, '')}`;
      }
      if (!order.transactionRef) {
        order.transactionRef = order.telebirrRef;
      }
      order.paymentStatus = 'PAID';
      order.status = 'PAID';
      order.paidAt = formatNowDisplay();
      order.approvedAt = new Date().toISOString();

      lottery.ticketsSold = Math.min(cap, lottery.ticketsSold + qty);

      // Automatic SMS notifications are NOT sent on manual receipt approval.
      resolveOperatorNotificationsForOrder(state, order.id);
      const approvedTicketLabels = (order.ticketNumbers || [])
        .map((t) => {
          const parsedNum = parseTicketNumber001To2000Server(t);
          return parsedNum ? `#${parsedNum}` : formatBracket(t);
        })
        .join(', ');
      appendCustomerMessage(state, {
        type: 'ORDER_APPROVED',
        recipientPhone: order.phoneNumber,
        participantName: order.participantName || 'Buyer',
        lotteryId: order.lotteryId,
        carName: order.carName,
        orderId: order.id,
        ticketNumbers: order.ticketNumbers,
        totalPaidEtb: order.totalPaidEtb,
        title: `Payment Approved · ${order.carName}`,
        body: `Your payment (${order.paymentChannel || 'Telebirr'} · ${order.transactionRef || order.telebirrRef}) for ${order.totalPaidEtb.toLocaleString('en-US')} ETB was approved. Your ticket(s) ${approvedTicketLabels} are now confirmed in the Ticket Order List.`,
      });
      appendOperatorAuditLog(state, {
        action: 'ORDER_APPROVED',
        actorEmail: authCheck.email,
        actorRole: authCheck.isAdmin ? 'admin' : 'operator',
        lotteryId: lottery.id,
        orderId: order.id,
        summary: `Approved ${order.id} (${order.paymentChannel || 'Telebirr'} · ${order.transactionRef || order.telebirrRef}) for ${order.participantName} — ${order.totalPaidEtb.toLocaleString('en-US')} ETB.`,
        details: `Tickets: ${(order.ticketNumbers || []).map(formatBracket).join(', ')}`,
      });

      writeStore(state);
      res.json({
        ok: true,
        idempotent: false,
        alreadyPaid: false,
        order,
        smsReceipt: null,
        ticketsSold: lottery.ticketsSold,
      });
    });
  });

  app.post('/api/orders/:orderId/reject', async (req: Request, res: Response) => {
    const authCheck = await verifyStaffAuth(req);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ detail: authCheck.detail, ...(authCheck.code ? { code: authCheck.code } : {}) });
      return;
    }

    await withTxLock(async () => {
      const orderId = String(req.params.orderId || '').trim();
      const body = (req.body || {}) as Record<string, unknown>;
      const rejectionReason =
        String(body.rejectionReason || '').trim().slice(0, 500) ||
        'Payment not received or incomplete — please pay the full amount including service fee and resubmit.';

      const state = ensureStore();
      cleanupExpiredPendingOrders(state);
      const order = state.orders.find((o) => o.id === orderId);
      if (!order) {
        res.status(404).json({ detail: 'Order not found.' });
        return;
      }
      const ownerLottery = state.lotteries.find((l) => l.id === order.lotteryId);
      const ownerEmail = String(order.operatorEmail || ownerLottery?.operatorEmail || '')
        .trim()
        .toLowerCase();
      if (!authCheck.isAdmin && ownerEmail !== authCheck.email) {
        res.status(403).json({ detail: 'Forbidden: you are not assigned to reject orders for this lottery.' });
        return;
      }
      if (String(order.status || '').toUpperCase() === 'CANCELLED') {
        res.status(409).json({ detail: 'Cancelled orders cannot be rejected.' });
        return;
      }
      if (isPaidOrder(order)) {
        res.status(409).json({ detail: 'Confirmed/paid orders cannot be rejected.' });
        return;
      }

      order.paymentStatus = 'FAILED';
      order.status = 'FAILED';
      order.rejectionReason = rejectionReason;

      // Automatic SMS notifications are NOT sent on manual receipt decline.
      resolveOperatorNotificationsForOrder(state, order.id);
      const declinedTicketLabels = (order.ticketNumbers || [])
        .map((t) => {
          const parsedNum = parseTicketNumber001To2000Server(t);
          return parsedNum ? `#${parsedNum}` : formatBracket(t);
        })
        .join(', ');
      appendCustomerMessage(state, {
        type: 'ORDER_DECLINED',
        recipientPhone: order.phoneNumber,
        participantName: order.participantName || 'Buyer',
        lotteryId: order.lotteryId,
        carName: order.carName,
        orderId: order.id,
        ticketNumbers: order.ticketNumbers,
        totalPaidEtb: order.totalPaidEtb,
        title: `Order Declined · ${order.carName}`,
        reason: rejectionReason,
        body: `Your order ${order.id} for ${declinedTicketLabels} was declined and not added to the Ticket Order List. Reason: ${rejectionReason}`,
      });
      appendOperatorAuditLog(state, {
        action: 'ORDER_REJECTED',
        actorEmail: authCheck.email,
        actorRole: authCheck.isAdmin ? 'admin' : 'operator',
        lotteryId: order.lotteryId,
        orderId: order.id,
        summary: `Declined ${order.id} (${order.participantName}) — Reason: ${rejectionReason}`,
        details: `Released tickets: ${(order.ticketNumbers || []).map(formatBracket).join(', ')}`,
      });

      writeStore(state);
      res.json({ ok: true, order });
    });
  });

  app.post('/api/admin/orders/:orderId/cancel', async (req: Request, res: Response) => {
    const authCheck = await verifyStaffAuth(req);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ detail: authCheck.detail });
      return;
    }
    if (!authCheck.isAdmin) {
      res.status(403).json({ detail: 'Super Admin privileges required.' });
      return;
    }

    await withTxLock(async () => {
      const state = ensureStore();
      const orderId = String(req.params.orderId || '').trim();
      const order = state.orders.find((row) => row.id === orderId);
      if (!order) {
        res.json({ ok: true, backendOrderMissing: true });
        return;
      }
      if (String(order.status || '').toUpperCase() === 'CANCELLED') {
        res.json({ ok: true, alreadyCancelled: true, order });
        return;
      }

      const wasPaid = isPaidOrder(order);
      if (!wasPaid && !isPendingOrder(order)) {
        res.status(409).json({ detail: 'Only pending or paid orders can be cancelled.' });
        return;
      }

      const lottery = state.lotteries.find((row) => row.id === order.lotteryId);
      if (!lottery) {
        res.status(404).json({ detail: 'Lottery not found for order.' });
        return;
      }
      if (lottery.status === 'drawn' || order.status === 'Winner') {
        res.status(409).json({ detail: 'Orders from a completed draw or a winning ticket cannot be cancelled.' });
        return;
      }

      const previousStatus = order.status;
      const ticketCount = (order.ticketNumbers || []).length;
      order.status = 'CANCELLED';
      order.paymentStatus = wasPaid ? 'PAID' : 'CANCELLED';
      order.cancelledFromStatus = previousStatus;
      order.cancellationReason = 'Cancelled by administrator; no refund was initiated.';
      order.cancelledAt = new Date().toISOString();
      order.backendCancellationSynced = true;
      if (wasPaid) {
        lottery.ticketsSold = Math.max(0, Number(lottery.ticketsSold || 0) - ticketCount);
      }
      resolveOperatorNotificationsForOrder(state, order.id);
      appendOperatorAuditLog(state, {
        action: 'ORDER_CANCELLED',
        actorEmail: authCheck.email,
        actorRole: 'admin',
        lotteryId: lottery.id,
        orderId: order.id,
        summary: `Cancelled ${order.id}; ${wasPaid ? 'payment retained and tickets released' : 'pending ticket hold released'}.`,
        details: `Tickets: ${(order.ticketNumbers || []).map(formatBracket).join(', ')}. No refund was initiated.`,
      });
      writeStore(state);
      res.json({
        ok: true,
        order,
        ticketsSold: lottery.ticketsSold,
        paymentRetained: wasPaid,
      });
    });
  });

  app.post('/api/operator/offline-bookings', async (req: Request, res: Response) => {
    const authCheck = await verifyStaffAuth(req);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ detail: authCheck.detail, ...(authCheck.code ? { code: authCheck.code } : {}) });
      return;
    }

    await withTxLock(async () => {
      const body = (req.body || {}) as Record<string, unknown>;
      const lotteryId = String(body.lotteryId || '').trim();
      const participantName = String(body.participantName || '').trim().slice(0, 120);
      const rawPhone = String(body.phoneNumber || '').trim();
      const rawTickets = parseJsonStringArrayField(body.ticketNumbers);
      const agentCode = String(body.agentCode || '')
        .trim()
        .replace(/[^A-Za-z0-9_\-]/g, '')
        .slice(0, 64);
      const rawCashRef = normalizeTransactionRef(body.transactionRef || body.cashReceiptRef || '');

      const state = ensureStore();
      cleanupExpiredPendingOrders(state);

      const lottery = state.lotteries.find((l) => l.id === lotteryId);
      if (!lottery || lottery.status !== 'active') {
        res.status(404).json({ detail: 'Active lottery not found.' });
        return;
      }
      if (!authCheck.isAdmin && (lottery.operatorEmail || '').trim().toLowerCase() !== authCheck.email) {
        res.status(403).json({ detail: 'Forbidden: you are not assigned to book tickets for this lottery.' });
        return;
      }
      if (participantName.length < 2) {
        res.status(400).json({ detail: 'Buyer full name is required (at least 2 characters).' });
        return;
      }
      const cleanPhone = normalizeEthioPhone(rawPhone);
      const compactPhone = cleanPhone.replace(/\s+/g, '');
      if (!/^\+251[79]\d{8}$/.test(compactPhone)) {
        res.status(400).json({ detail: 'Enter a valid Ethiopian mobile number (+251 9XX XXX XXX).' });
        return;
      }
      if (rawTickets.length < 1 || rawTickets.length > 10) {
        res.status(400).json({ detail: 'Select between 1 and 10 ticket numbers (0001–2000).' });
        return;
      }
      if (rawCashRef && isDuplicateActiveTransactionRef(state, rawCashRef)) {
        res.status(409).json({
          detail: `Reference "${rawCashRef}" is already used by another active or confirmed order.`,
        });
        return;
      }

      const cap = Math.min(lottery.totalTickets || MAX_PARTICIPANTS_PER_LOTTERY, MAX_PARTICIPANTS_PER_LOTTERY);
      const gridTotal = Math.min(cap, TICKET_GRID_MAX);
      const soldTicketNums = computeGridSoldTicketNumbersServer(state, lottery);
      const pendingTicketNums = getPendingTicketNumbersServer(state, lottery.id);

      const seen = new Set<string>();
      const canonicalTickets: string[] = [];
      for (const rawEntry of rawTickets) {
        const ticketNum = parseTicketNumber001To2000Server(rawEntry);
        if (!ticketNum || Number(ticketNum) > gridTotal) {
          res.status(400).json({
            detail: `Select valid ticket numbers between 0001 and ${formatTicketNumber3Server(gridTotal)}.`,
          });
          return;
        }
        if (seen.has(ticketNum)) {
          res.status(400).json({ detail: `Duplicate ticket number: #${ticketNum}.` });
          return;
        }
        if (soldTicketNums.has(ticketNum)) {
          res.status(400).json({ detail: `Ticket #${ticketNum} is already sold.` });
          return;
        }
        if (pendingTicketNums.has(ticketNum)) {
          res.status(400).json({ detail: `Ticket #${ticketNum} is currently pending payment.` });
          return;
        }
        seen.add(ticketNum);
        canonicalTickets.push(ticketNum);
      }

      const qty = canonicalTickets.length;
      if ((lottery.ticketsSold || 0) + qty > cap) {
        res.status(409).json({
          detail: `Participant cap (${cap.toLocaleString('en-US')}) exceeded.`,
        });
        return;
      }

      upsertRegisteredParticipant(state, cleanPhone, compactPhone, participantName);

      const perTicketFee = getLotteryServiceFeeEtb(lottery);
      const serviceFee = qty * perTicketFee;
      const totalPaid = qty * lottery.ticketPriceEtb + serviceFee;
      const orderNum = Math.floor(10000 + Math.random() * 89999);
      const orderId = `ORD-CASH-${orderNum}`;
      const cashRef = rawCashRef || `CASH-${orderNum}`;
      const ticketIds = canonicalTickets.map((_, idx) => `TKT-${orderNum}-${idx + 1}`);
      const nowIso = new Date().toISOString();
      const nowDisplay = formatNowDisplay();

      const record: OrderRow = {
        id: orderId,
        lotteryId: lottery.id,
        operatorEmail: lottery.operatorEmail || authCheck.email,
        participantName,
        carName: lottery.name,
        drawDateDisplay: lottery.drawDateDisplay,
        ticketNumbers: canonicalTickets,
        ticketIds,
        ticketIndexNumbers: canonicalTickets,
        ticketPriceEtb: lottery.ticketPriceEtb,
        serviceFeeEtb: serviceFee,
        totalPaidEtb: totalPaid,
        phoneNumber: cleanPhone,
        maskedPhone: maskPhone(cleanPhone),
        prepayId: cashRef,
        telebirrRef: cashRef,
        transactionRef: cashRef,
        paymentChannel: 'Cash / In-Person',
        ...(agentCode ? { agentCode } : {}),
        purchasedAtMs: Date.now(),
        checkoutUrl: `/telebirr/checkout/${orderId}`,
        sandboxMode: false,
        purchasedAt: nowDisplay,
        paidAt: nowDisplay,
        approvedAt: nowIso,
        paymentStatus: 'PAID',
        status: 'PAID',
      };

      lottery.ticketsSold = Math.min(cap, (lottery.ticketsSold || 0) + qty);
      state.orders.unshift(record);

      appendOperatorAuditLog(state, {
        action: 'OFFLINE_CASH_BOOKING',
        actorEmail: authCheck.email,
        actorRole: authCheck.isAdmin ? 'admin' : 'operator',
        lotteryId: lottery.id,
        orderId: record.id,
        summary: `Booked offline Cash / In-Person order ${record.id} for ${participantName} (${qty} ticket(s) · ${totalPaid.toLocaleString('en-US')} ETB).`,
        details: `Tickets: ${canonicalTickets.map(formatBracket).join(', ')}${agentCode ? ` · Agent: ${agentCode}` : ''}`,
      });

      writeStore(state);
      res.status(201).json({ ok: true, order: record, ticketsSold: lottery.ticketsSold });
    });
  });

  app.get('/api/operator/audit-logs', async (req: Request, res: Response) => {
    const authCheck = await verifyStaffAuth(req);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ detail: authCheck.detail, ...(authCheck.code ? { code: authCheck.code } : {}) });
      return;
    }
    const state = ensureStore();
    if (cleanupExpiredPendingOrders(state)) {
      writeStore(state);
    }
    const logs = authCheck.isAdmin
      ? state.operatorAuditLogs || []
      : (state.operatorAuditLogs || []).filter((log) => {
          if (log.actorEmail.toLowerCase() === authCheck.email) return true;
          const lot = state.lotteries.find((l) => l.id === log.lotteryId);
          return lot?.operatorEmail?.toLowerCase() === authCheck.email;
        });
    res.json({ logs: logs.slice(0, 200) });
  });

  app.get('/api/operator/financials', async (req: Request, res: Response) => {
    const authCheck = await verifyStaffAuth(req);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ detail: authCheck.detail, ...(authCheck.code ? { code: authCheck.code } : {}) });
      return;
    }
    const state = ensureStore();
    if (cleanupExpiredPendingOrders(state)) {
      writeStore(state);
    }
    const summaries = buildFinancialSummaries(
      state,
      authCheck.isAdmin ? undefined : authCheck.email
    );
    res.json({ summaries });
  });

  app.get('/api/operator/lotteries/:lotteryId/export.csv', async (req: Request, res: Response) => {
    const authCheck = await verifyStaffAuth(req);
    if (!authCheck.ok) {
      res.status(authCheck.status).json({ detail: authCheck.detail, ...(authCheck.code ? { code: authCheck.code } : {}) });
      return;
    }
    const lotteryId = String(req.params.lotteryId || '').trim();
    const state = ensureStore();
    if (cleanupExpiredPendingOrders(state)) {
      writeStore(state);
    }
    const lottery = state.lotteries.find((l) => l.id === lotteryId);
    if (!lottery) {
      res.status(404).json({ detail: 'Lottery not found.' });
      return;
    }
    if (!authCheck.isAdmin && (lottery.operatorEmail || '').trim().toLowerCase() !== authCheck.email) {
      res.status(403).json({ detail: 'Forbidden: you are not assigned to export this lottery.' });
      return;
    }

    const header = [
      'Order ID',
      'Ticket Number',
      'Ticket ID',
      'Buyer Name',
      'Phone Number',
      'Payment Channel',
      'Transaction Ref',
      'Agent Referral Code',
      'Base Amount (ETB)',
      'Service Fee (ETB)',
      'Total Amount (ETB)',
      'Status',
      'Rejection Reason',
      'Submitted At',
      'Approved At',
    ];
    const lines: string[] = [header.map(escapeCsvCell).join(',')];

    const matchingOrders = (state.orders || []).filter((o) => o.lotteryId === lottery.id);
    for (const order of matchingOrders) {
      const nums = order.ticketNumbers || [];
      const qty = Math.max(1, nums.length);
      const perTicketBase = Number(order.ticketPriceEtb || lottery.ticketPriceEtb);
      const perTicketFee = Math.round(Number(order.serviceFeeEtb || 0) / qty);
      const perTicketTotal = perTicketBase + perTicketFee;
      for (let i = 0; i < nums.length; i++) {
        const ticketNum = parseTicketNumber001To2000Server(nums[i]) || nums[i];
        const ticketId = order.ticketIds?.[i] || `${order.id}-${i + 1}`;
        const row = [
          order.id,
          ticketNum,
          ticketId,
          order.participantName || '',
          order.phoneNumber || '',
          order.paymentChannel || 'Telebirr',
          order.transactionRef || order.telebirrRef || '',
          order.agentCode || '',
          perTicketBase,
          perTicketFee,
          perTicketTotal,
          order.status,
          order.rejectionReason || '',
          order.purchasedAt || '',
          order.approvedAt || order.paidAt || '',
        ];
        lines.push(row.map(escapeCsvCell).join(','));
      }
    }

    const safeFilename = lottery.id.replace(/[^a-zA-Z0-9_\-]/g, '-');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="tsegaye-car-lottery-${safeFilename}-participants.csv"`
    );
    res.send('\uFEFF' + lines.join('\r\n'));
  });

  app.get('/api/orders/:orderId', (req: Request, res: Response) => {
    const state = ensureStore();
    const order = state.orders.find((o) => o.id === req.params.orderId);
    if (!order) {
      res.status(404).json({ detail: 'Order not found.' });
      return;
    }
    const smsReceipt = state.smsReceipts.find((s) => s.orderId === order.id) || null;
    res.json({ order, smsReceipt });
  });

  app.get('/api/sms-receipts', (_req: Request, res: Response) => {
    const state = ensureStore();
    res.json({ receipts: state.smsReceipts });
  });

  app.post('/api/payments/telebirr/notify', async (req: Request, res: Response) => {
    await withTxLock(async () => {
      const body = (req.body || {}) as Record<string, unknown>;
      const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;

      if (!verifyTelebirrSignature(req, rawBody, body)) {
        res.status(401).json({ detail: 'Invalid Telebirr webhook signature.' });
        return;
      }

      const orderId = String(body.merch_order_id || body.orderId || '').trim();
      if (!orderId) {
        res.status(400).json({ detail: 'merch_order_id or orderId is required.' });
        return;
      }

      const state = ensureStore();
      const order = state.orders.find((o) => o.id === orderId);
      if (!order) {
        res.status(404).json({ detail: 'Order not found.' });
        return;
      }

      const tradeStatus = String(body.trade_status || body.status || 'Completed')
        .trim()
        .toUpperCase();

      if (String(order.status || '').toUpperCase() === 'CANCELLED') {
        if (tradeStatus !== 'FAILED' && tradeStatus !== 'CANCELLED' && tradeStatus !== 'EXPIRED') {
          const paymentWasAlreadyCollected = order.paymentStatus === 'PAID';
          order.telebirrRef = String(
            body.trans_id ||
              body.payment_order_id ||
              body.telebirrRef ||
              order.telebirrRef ||
              ''
          ).trim();
          order.paymentStatus = 'PAID';
          order.paidAt = order.paidAt || formatNowDisplay();
          if (!paymentWasAlreadyCollected) {
            appendOperatorAuditLog(state, {
              action: 'CANCELLED_ORDER_PAYMENT_COLLECTED',
              actorEmail: 'telebirr-webhook',
              actorRole: 'system',
              lotteryId: order.lotteryId,
              orderId: order.id,
              summary: `Payment was collected for cancelled order ${order.id}; tickets were not reissued.`,
              details: `Payment reference: ${order.telebirrRef || 'not provided'}. No refund was initiated.`,
            });
          }
        }
        writeStore(state);
        res.json({
          ok: true,
          idempotent: true,
          alreadyCancelled: true,
          paymentCollected: order.paymentStatus === 'PAID',
          order,
          smsReceipt: null,
        });
        return;
      }

      if (tradeStatus === 'FAILED' || tradeStatus === 'CANCELLED' || tradeStatus === 'EXPIRED') {
        if (!isPaidOrder(order)) {
          order.status = 'FAILED';
          order.paymentStatus = 'FAILED';
          writeStore(state);
        }
        res.json({ ok: true, idempotent: false, alreadyPaid: false, order, smsReceipt: null });
        return;
      }

      const existingSms = state.smsReceipts.find((s) => s.orderId === orderId) || null;

      // Idempotent webhook handling: return 200 without double-counting cap or duplicate SMS
      if (isPaidOrder(order)) {
        res.json({
          ok: true,
          idempotent: true,
          alreadyPaid: true,
          order,
          smsReceipt: existingSms,
        });
        return;
      }

      const lottery = state.lotteries.find((l) => l.id === order.lotteryId);
      if (!lottery) {
        res.status(404).json({ detail: 'Lottery not found for order.' });
        return;
      }

      const qty = order.ticketNumbers.length;
      const cap = Math.min(lottery.totalTickets || MAX_PARTICIPANTS_PER_LOTTERY, MAX_PARTICIPANTS_PER_LOTTERY);
      if (lottery.ticketsSold + qty > cap) {
        res.status(409).json({
          detail: `Participant cap (${cap.toLocaleString('en-US')}) reached before payment completed.`,
        });
        return;
      }

      const takenCombos = getTakenCombinations(state, lottery.id);
      const takenNums = getTakenTicketNumbersServer(state, lottery.id);
      for (const item of order.ticketNumbers) {
        const ticketNum = parseTicketNumber001To2000Server(item);
        if (ticketNum ? takenNums.has(ticketNum) : takenCombos.has(item)) {
          res.status(409).json({
            detail: `Ticket ${formatBracket(item)} was claimed by another paid order.`,
          });
          return;
        }
      }

      const finalRef = String(
        body.trans_id ||
          body.payment_order_id ||
          body.telebirrRef ||
          `TB-${Math.floor(100000000 + Math.random() * 899999999)}`
      ).trim();

      order.telebirrRef = finalRef;
      order.paymentStatus = 'PAID';
      order.status = 'PAID';
      order.paidAt = formatNowDisplay();

      lottery.ticketsSold = Math.min(cap, lottery.ticketsSold + qty);

      const smsReceipt = existingSms || (await dispatchEthioSmsReceipt(order));
      if (!existingSms) {
        state.smsReceipts.unshift(smsReceipt);
      }

      writeStore(state);

      res.json({
        ok: true,
        idempotent: false,
        alreadyPaid: false,
        order,
        smsReceipt,
        ticketsSold: lottery.ticketsSold,
      });
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Tsegaye Car Lottery server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
