import {
  AuditRecord,
  CarLottery,
  DrawRoundResultRecord,
  PrizeRecord,
  PurchasedTicketRecord,
  RecentWinner,
  formatCombinationBracket,
  formatCombinationCanonical,
  normalizePhoneKey,
  parseCombination,
} from '../data/lotteries';
import {
  RegisteredPoolTicket,
  ThreeRoundDrawSequence,
  getEligiblePoolTickets,
} from './lotteryEngine';

export interface WinnerVerificationResult {
  verified: boolean;
  combination: string;
  displayCombination: string;
  digits: [number, number, number, number] | null;
  matchedEntry: RegisteredPoolTicket | null;
}

export interface ConfirmedDrawOutcome {
  drawId: string;
  verificationHash: string;
  drawDate: string;
  winningCombination: string;
  winningCombinationDisplay: string;
  winningTicketId: string;
  participantName: string;
  maskedPhone: string;
  vehicle: string;
  winnerRecord: RecentWinner;
  auditRecord: AuditRecord;
  prizeRecord: PrizeRecord;
  roundResults: DrawRoundResultRecord[];
}

export function verifyDrawnCombination(
  orders: PurchasedTicketRecord[],
  lotteryId: string,
  combinationOrDigits: string | ReadonlyArray<number | string>,
  prizes: PrizeRecord[] = [],
  winners: RecentWinner[] = []
): WinnerVerificationResult {
  const parsed = parseCombination(combinationOrDigits);
  if (!parsed) {
    return {
      verified: false,
      combination: '',
      displayCombination: '',
      digits: null,
      matchedEntry: null,
    };
  }
  const canonical = formatCombinationCanonical(parsed);
  const pool = getEligiblePoolTickets(orders, lotteryId, prizes, winners);
  const matched = pool.find((entry) => entry.combination === canonical) ?? null;

  return {
    verified: matched !== null,
    combination: canonical,
    displayCombination: formatCombinationBracket(canonical),
    digits: parsed,
    matchedEntry: matched,
  };
}

export function confirmDrawWinner(params: {
  lottery: CarLottery;
  drawSequence: ThreeRoundDrawSequence;
  orders: PurchasedTicketRecord[];
  prizes?: PrizeRecord[];
  winners?: RecentWinner[];
  observerName?: string;
  winnerCity?: string;
  winnerNameOverride?: string;
}): ConfirmedDrawOutcome {
  const {
    lottery,
    drawSequence,
    orders,
    prizes = [],
    winners = [],
    observerName = 'Addis Notary & Audit LLP',
    winnerCity = 'Addis Ababa',
    winnerNameOverride = '',
  } = params;

  const verification = verifyDrawnCombination(
    orders,
    lottery.id,
    drawSequence.round3Sequence,
    prizes,
    winners
  );
  const entry = verification.matchedEntry;
  if (!verification.verified || !entry) {
    throw new Error(
      'Drawn combination could not be verified against eligible non-repeat-winner tickets.'
    );
  }
  if (drawSequence.matchedEntry && drawSequence.matchedEntry.ticketId !== entry.ticketId) {
    throw new Error('Drawn entry does not match the confirmed ticket number.');
  }

  const now = new Date();
  const drawId = `ECL-${now.getFullYear()}-${String(Date.now()).slice(-4)}`;
  const verificationHash = `0x${Array.from({ length: 12 }, () =>
    Math.floor(Math.random() * 16).toString(16)
  ).join('')}`;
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

  const cleanName = (winnerNameOverride.trim() || entry.participantName).slice(0, 60);
  const initials =
    cleanName
      .split(/\s+/)
      .map((p) => p[0]?.toUpperCase() || '')
      .join('')
      .slice(0, 2) || 'EW';

  const winningCombination = entry.combination;
  const winningCombinationDisplay = formatCombinationBracket(winningCombination);

  const winnerRecord: RecentWinner = {
    id: `win-${Date.now()}`,
    maskedName: cleanName,
    participantName: cleanName,
    initials,
    city: winnerCity.trim() || 'Addis Ababa',
    carWon: lottery.name,
    ticketNumber: winningCombination,
    winningTicketId: entry.ticketId,
    maskedPhone: entry.maskedPhone,
    drawDate: todayDisplay,
    prizeValueEtb: lottery.marketValueEtb,
    auditRef: drawId,
  };

  const auditRecord: AuditRecord = {
    drawId,
    vehicle: lottery.name,
    drawDate: todayDisplay,
    totalPool: Math.max(1, lottery.ticketsSold || lottery.totalTickets),
    winningTicket: winningCombination,
    winningTicketId: entry.ticketId,
    maskedPhone: entry.maskedPhone,
    verificationHash,
    observer: observerName.trim() || 'Addis Notary & Audit LLP',
  };

  const prizeRecord: PrizeRecord = {
    prizeId: `PRZ-${drawId.replace(/^ECL-/, '')}`,
    drawId,
    lotteryId: lottery.id,
    vehicle: lottery.name,
    prizeValueEtb: lottery.marketValueEtb,
    winningTicketId: entry.ticketId,
    winningCombination,
    participantName: cleanName,
    phoneNumber: normalizePhoneKey(entry.phoneNumber) || entry.phoneNumber,
    maskedPhone: entry.maskedPhone,
    awardedAt: timestampDisplay,
    claimStatus: 'Assigned',
  };

  const r1Combo = formatCombinationCanonical(drawSequence.round1Sequence);
  const r2Combo = formatCombinationCanonical(drawSequence.round2Sequence);
  const roundResults: DrawRoundResultRecord[] = [
    {
      id: `${drawId}-R3`,
      drawId,
      lotteryId: lottery.id,
      vehicle: lottery.name,
      roundNumber: 3,
      sequence: drawSequence.round3Sequence,
      combination: winningCombination,
      displayCombination: winningCombinationDisplay,
      outcomeStatus: 'REGISTERED_MATCH',
      winningTicketId: entry.ticketId,
      participantName: cleanName,
      maskedPhone: entry.maskedPhone,
      timestampIso,
      timestampDisplay,
    },
    {
      id: `${drawId}-R2`,
      drawId,
      lotteryId: lottery.id,
      vehicle: lottery.name,
      roundNumber: 2,
      sequence: drawSequence.round2Sequence,
      combination: r2Combo,
      displayCombination: formatCombinationBracket(r2Combo),
      outcomeStatus: 'UNREGISTERED_REDRAW',
      timestampIso,
      timestampDisplay,
    },
    {
      id: `${drawId}-R1`,
      drawId,
      lotteryId: lottery.id,
      vehicle: lottery.name,
      roundNumber: 1,
      sequence: drawSequence.round1Sequence,
      combination: r1Combo,
      displayCombination: formatCombinationBracket(r1Combo),
      outcomeStatus: 'UNREGISTERED_REDRAW',
      timestampIso,
      timestampDisplay,
    },
  ];

  return {
    drawId,
    verificationHash,
    drawDate: todayDisplay,
    winningCombination,
    winningCombinationDisplay,
    winningTicketId: entry.ticketId,
    participantName: cleanName,
    maskedPhone: entry.maskedPhone,
    vehicle: lottery.name,
    winnerRecord,
    auditRecord,
    prizeRecord,
    roundResults,
  };
}

