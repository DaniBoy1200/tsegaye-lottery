export interface DigitDrawEntry {
  ticketId: string;
  ticketNumber: string;
  combination?: string;
  participantName?: string;
  maskedPhone?: string;
  country?: string;
  location?: string;
}

export interface DigitDrawPrizeTier {
  place: 1 | 2 | 3;
  rank: string;
  rankAm: string;
  title: string;
  titleAm: string;
  valueEtb: number | null;
}

export interface DigitDrawAttempt {
  attemptNumber: number;
  place: DigitDrawPrizeTier['place'];
  prizeTier: string;
  prizeTierAm: string;
  sequence: [number, number, number, number];
  ticketNumber: string;
  outcomeStatus: 'UNREGISTERED_REDRAW' | 'REGISTERED_MATCH';
  redrawReason: 'not_sold' | 'already_won' | '';
  timestampIso: string;
  winningTicketId?: string;
  participantName?: string;
  maskedPhone?: string;
  country?: string;
  location?: string;
}

export interface DigitDrawWinner<TEntry extends DigitDrawEntry = DigitDrawEntry> {
  place: DigitDrawPrizeTier['place'];
  rank: string;
  rankAm: string;
  title: string;
  titleAm: string;
  valueEtb: number | null;
  ticketNumber: string;
  sequence: [number, number, number, number];
  entry: TEntry;
  attemptNumber: number;
}

export interface DigitByDigitDraw<TEntry extends DigitDrawEntry = DigitDrawEntry> {
  attempts: DigitDrawAttempt[];
  winners: DigitDrawWinner<TEntry>[];
}

export const DIGIT_DRAW_PRIZE_TIERS: readonly DigitDrawPrizeTier[] = [
  {
    place: 1,
    rank: '1st Place',
    rankAm: '1ኛ ደረጃ',
    title: 'Main Car Prize',
    titleAm: 'ዋናው የመኪና ሽልማት',
    valueEtb: null,
  },
  {
    place: 2,
    rank: '2nd Place',
    rankAm: '2ኛ ደረጃ',
    title: '100,000 ETB',
    titleAm: '100,000 ብር',
    valueEtb: 100000,
  },
  {
    place: 3,
    rank: '3rd Place',
    rankAm: '3ኛ ደረጃ',
    title: '50,000 ETB',
    titleAm: '50,000 ብር',
    valueEtb: 50000,
  },
];

export const MAX_DIGIT_DRAW_ATTEMPTS = 100000;
const MAX_TICKET_NUMBER = 2000;

export function generateTicketNumberDigits(
  randomBelow: (exclusiveMax: number) => number = (max) => Math.floor(Math.random() * max)
): [number, number, number, number] {
  const number = randomBelow(MAX_TICKET_NUMBER) + 1;
  if (!Number.isInteger(number) || number < 1 || number > MAX_TICKET_NUMBER) {
    throw new RangeError('Random ticket draw must be between 0001 and 2000.');
  }
  return [
    Math.floor(number / 1000),
    Math.floor(number / 100) % 10,
    Math.floor(number / 10) % 10,
    number % 10,
  ];
}

function parseTicketNumber(raw: string): string | null {
  if (!/^\d{1,4}$/.test(raw)) return null;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 2000) return null;
  return String(value).padStart(4, '0');
}

export function drawDigitByDigitWinners<TEntry extends DigitDrawEntry>(
  entries: TEntry[],
  randomBelow: (exclusiveMax: number) => number = (max) => Math.floor(Math.random() * max)
): DigitByDigitDraw<TEntry> {
  const soldByNumber = new Map<string, TEntry>();
  for (const entry of entries) {
    const ticketNumber = parseTicketNumber(entry.ticketNumber || entry.combination || '');
    if (ticketNumber && entry.ticketId) {
      if (!soldByNumber.has(ticketNumber)) soldByNumber.set(ticketNumber, entry);
    }
  }
  if (soldByNumber.size < DIGIT_DRAW_PRIZE_TIERS.length) {
    throw new Error('At least three distinct confirmed tickets from 0001 to 2000 are required for all prize tiers.');
  }

  const attempts: DigitDrawAttempt[] = [];
  const winners: DigitDrawWinner<TEntry>[] = [];
  const usedTicketIds = new Set<string>();

  for (const tier of DIGIT_DRAW_PRIZE_TIERS) {
    while (attempts.length < MAX_DIGIT_DRAW_ATTEMPTS) {
      const sequence = generateTicketNumberDigits(randomBelow);
      const ticketNumber = sequence.join('');
      const entry = soldByNumber.get(ticketNumber);
      const isRepeat = Boolean(entry && usedTicketIds.has(entry.ticketId));
      const isWinner = Boolean(entry && !isRepeat);
      const attempt: DigitDrawAttempt = {
        attemptNumber: attempts.length + 1,
        place: tier.place,
        prizeTier: tier.rank,
        prizeTierAm: tier.rankAm,
        sequence,
        ticketNumber,
        outcomeStatus: isWinner ? 'REGISTERED_MATCH' : 'UNREGISTERED_REDRAW',
        redrawReason: isRepeat ? 'already_won' : entry ? '' : 'not_sold',
        timestampIso: new Date().toISOString(),
      };
      if (isWinner && entry) {
        usedTicketIds.add(entry.ticketId);
        winners.push({
          ...tier,
          ticketNumber,
          sequence,
          entry,
          attemptNumber: attempt.attemptNumber,
        });
        attempt.winningTicketId = entry.ticketId;
        attempt.participantName = entry.participantName || '';
        attempt.maskedPhone = entry.maskedPhone || '';
        attempt.country = entry.country || '';
        attempt.location = entry.location || '';
      }
      attempts.push(attempt);
      if (isWinner) break;
    }
    if (winners.length !== tier.place) {
      throw new Error('The digit draw exceeded its safety limit before all prize winners were selected.');
    }
  }

  return { attempts, winners };
}
