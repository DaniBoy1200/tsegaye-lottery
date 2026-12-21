import {
  ACTIVE_LOTTERIES,
  CarLottery,
  MAX_PICK_DIGIT,
  MIN_PICK_DIGIT,
  PrizeRecord,
  PurchasedTicketRecord,
  RecentWinner,
  SEEDED_PARTICIPANT_ORDERS,
  collectGridOccupiedSet,
  collectPendingCombinationSet,
  collectTakenCombinationSet,
  formatCombinationBracket,
  formatCombinationCanonical,
  isPaidOrder,
  maskPhoneNumber,
  normalizePhoneKey,
  parseCombination,
  parseTicketNumber001To2000,
  sampleDistinctFourDigits,
  ticketNumberToDistinctDigits,
} from '../data/lotteries';

export interface RegisteredPoolTicket {
  orderId: string;
  lotteryId: string;
  ticketId: string;
  combination: string;
  digits: [number, number, number, number];
  participantName: string;
  phoneNumber: string;
  maskedPhone: string;
}

export interface ThreeRoundDrawSequence {
  lotteryId: string;
  round1Sequence: [number, number, number, number];
  round1Canonical: string;
  round2Sequence: [number, number, number, number];
  round2Canonical: string;
  round3Sequence: [number, number, number, number];
  round3Canonical: string;
  matchedEntry: RegisteredPoolTicket;
  round1StatusText?: string;
  round2StatusText?: string;
}

export function generateRandomDigits(): [number, number, number, number] {
  return sampleDistinctFourDigits();
}

export function drawUnregisteredCombination(
  takenCombos: Set<string>,
  exclude?: Set<string>
): [number, number, number, number] {
  for (let attempt = 0; attempt < 2000; attempt++) {
    const candidate = generateRandomDigits();
    const key = formatCombinationCanonical(candidate);
    if (!takenCombos.has(key) && (!exclude || !exclude.has(key))) {
      return candidate;
    }
  }
  for (let d1 = MIN_PICK_DIGIT; d1 <= MAX_PICK_DIGIT; d1++) {
    for (let d2 = MIN_PICK_DIGIT; d2 <= MAX_PICK_DIGIT; d2++) {
      if (d2 === d1) continue;
      for (let d3 = MIN_PICK_DIGIT; d3 <= MAX_PICK_DIGIT; d3++) {
        if (d3 === d1 || d3 === d2) continue;
        for (let d4 = MIN_PICK_DIGIT; d4 <= MAX_PICK_DIGIT; d4++) {
          if (d4 === d1 || d4 === d2 || d4 === d3) continue;
          const key = `${d1}-${d2}-${d3}-${d4}`;
          if (!takenCombos.has(key) && (!exclude || !exclude.has(key))) {
            return [d1, d2, d3, d4];
          }
        }
      }
    }
  }
  return [0, 1, 2, 3];
}

export function getWonExclusionSets(
  orders: PurchasedTicketRecord[],
  prizes: PrizeRecord[] = [],
  winners: RecentWinner[] = []
): { wonTicketIds: Set<string>; wonPhoneKeys: Set<string> } {
  const wonTicketIds = new Set<string>();
  const wonPhoneKeys = new Set<string>();

  for (const prize of prizes) {
    if (prize.winningTicketId) wonTicketIds.add(prize.winningTicketId);
    const pKey = normalizePhoneKey(prize.phoneNumber);
    if (pKey) wonPhoneKeys.add(pKey);
  }

  for (const winner of winners) {
    if (winner.winningTicketId) wonTicketIds.add(winner.winningTicketId);
  }

  // Also map any won ticketId back to its order phone number
  if (wonTicketIds.size > 0) {
    for (const order of [...orders, ...SEEDED_PARTICIPANT_ORDERS]) {
      const tIds = order.ticketIds || [];
      const hasWonTicket = tIds.some((tid) => wonTicketIds.has(tid));
      if (hasWonTicket) {
        const key = normalizePhoneKey(order.phoneNumber);
        if (key) wonPhoneKeys.add(key);
      }
    }
  }

  return { wonTicketIds, wonPhoneKeys };
}

export function getRegisteredPoolTickets(
  orders: PurchasedTicketRecord[],
  lotteryId?: string
): RegisteredPoolTicket[] {
  const merged = [...orders, ...SEEDED_PARTICIPANT_ORDERS];
  const entries: RegisteredPoolTicket[] = [];
  const seenCombos = new Set<string>();

  for (const order of merged) {
    if (!isPaidOrder(order)) continue;
    if (lotteryId && order.lotteryId !== lotteryId) continue;

    const combos = order.ticketNumbers || [];
    for (let i = 0; i < combos.length; i++) {
      let parsed = parseCombination(combos[i]);
      if (!parsed) {
        const ticketNum = parseTicketNumber001To2000(combos[i]);
        if (ticketNum) {
          parsed = ticketNumberToDistinctDigits(ticketNum);
        }
      }
      if (!parsed) continue;
      const canonical = formatCombinationCanonical(parsed);
      const dedupeKey = `${order.lotteryId}:${canonical}`;
      if (seenCombos.has(dedupeKey)) continue;
      seenCombos.add(dedupeKey);

      const ticketId =
        order.ticketIds?.[i] ||
        `TKT-${String(order.id || '90000').replace(/^ORD-/, '')}-${i + 1}`;
      const participantName = (order.participantName || '').trim() || 'Abebe Kebede';
      const phoneNumber = order.phoneNumber || '+251 911 482 910';
      const maskedPhone = order.maskedPhone || maskPhoneNumber(phoneNumber);

      entries.push({
        orderId: order.id,
        lotteryId: order.lotteryId,
        ticketId,
        combination: canonical,
        digits: parsed,
        participantName,
        phoneNumber,
        maskedPhone,
      });
    }
  }

  return entries;
}

export function getEligiblePoolTickets(
  orders: PurchasedTicketRecord[],
  lotteryId?: string,
  prizes: PrizeRecord[] = [],
  winners: RecentWinner[] = []
): RegisteredPoolTicket[] {
  const pool = getRegisteredPoolTickets(orders, lotteryId);
  const { wonTicketIds, wonPhoneKeys } = getWonExclusionSets(orders, prizes, winners);
  return pool.filter((entry) => {
    if (wonTicketIds.has(entry.ticketId)) return false;
    const pKey = normalizePhoneKey(entry.phoneNumber);
    if (pKey && wonPhoneKeys.has(pKey)) return false;
    return true;
  });
}

export function generateThreeRoundDraw(
  _orders: PurchasedTicketRecord[],
  lotteryId: string,
  _prizes: PrizeRecord[] = [],
  _winners: RecentWinner[] = [],
  _lotteryOverride?: CarLottery
): ThreeRoundDrawSequence {
  throw new Error(`Client-side winner selection is disabled for ${lotteryId}; use the official server draw.`);
}

