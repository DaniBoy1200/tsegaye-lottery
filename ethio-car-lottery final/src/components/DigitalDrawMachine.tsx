import React, { useEffect, useRef, useState } from 'react';
import { AuditRecord, PrizeRecord, RecentWinner } from '../data/lotteries';

export interface LockedDrawParticipant {
  ticketId: string;
  ticketNumber: string;
  combination: string;
  participantName: string;
  maskedPhone: string;
  country: string;
  location: string;
}

export interface LockedDrawPool {
  lockId: string;
  lotteryId: string;
  vehicle: string;
  lockedAt: string;
  lockedParticipantCount: number;
  participants: LockedDrawParticipant[];
}

export interface LiveDrawResult {
  drawId: string;
  lotteryId: string;
  vehicle: string;
  drawDate: string;
  drawTimestamp: string;
  winningCombination: string;
  winningTicketId: string;
  country: string;
  participantName: string;
  phoneNumber: string;
  maskedPhone: string;
  location: string;
  winnerCity: string;
  winnerImage: string;
  lockedParticipantCount: number;
  actorEmail: string;
  verificationHash?: string;
  round3Sequence?: [number, number, number, number];
  drawAttempts: DrawAttemptResult[];
  prizeWinners: PrizeWinnerResult[];
  roundResults: DrawAttemptResult[];
  winnerRecord?: RecentWinner;
  winnerRecords?: RecentWinner[];
  auditRecord?: AuditRecord;
  auditRecords?: AuditRecord[];
  prizeRecord?: PrizeRecord;
  prizeRecords?: PrizeRecord[];
}

export interface DrawAttemptResult {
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
}

export interface PrizeWinnerResult {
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

function formatWinnerPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  const local = digits.startsWith('251') ? digits.slice(3) : digits.startsWith('0') ? digits.slice(1) : digits;
  return local.length >= 4 ? `+251 ${local[0]}** *** ${local.slice(-3)}` : '+251 9** *** ***';
}

interface DigitalDrawMachineProps {
  lotteryId: string;
  vehicle: string;
  image?: string;
  onLock: (lotteryId: string) => Promise<LockedDrawPool>;
  winnerCity: string;
  observer: string;
  onDraw: (lockId: string) => Promise<LiveDrawResult>;
  onBackup: (lockId: string) => Promise<LiveDrawResult>;
  onSendSms: (lockId: string, ticketId: string) => Promise<void>;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function downloadParticipants(pool: LockedDrawPool) {
  const rows = [
    ['Ticket ID', 'Participant', 'Phone', 'Country / Region', 'Ticket Number'],
    ...pool.participants.map((person) => [
      person.ticketId,
      person.participantName,
      person.maskedPhone,
      person.country || '',
      person.ticketNumber || person.combination,
    ]),
  ];
  const csv = rows
    .map((row) => row.map((field) => `"${field.replace(/"/g, '""')}"`).join(','))
    .join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `locked-participants-${pool.lotteryId}.csv`;
  anchor.click();
  URL.revokeObjectURL(url);
}

export const DigitalDrawMachine: React.FC<DigitalDrawMachineProps> = ({
  lotteryId,
  vehicle,
  onLock,
  onDraw,
  onBackup,
  onSendSms,
}) => {
  const [pool, setPool] = useState<LockedDrawPool | null>(null);
  const [result, setResult] = useState<LiveDrawResult | null>(null);
  const [digits, setDigits] = useState<[number, number, number, number]>([0, 0, 0, 0]);
  const [lockedReels, setLockedReels] = useState(0);
  const [rollingSound, setRollingSound] = useState(true);
  const [celebrationSound, setCelebrationSound] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showWinner, setShowWinner] = useState(false);
  const [backupUsed, setBackupUsed] = useState(false);
  const [smsSent, setSmsSent] = useState(false);
  const [drawStatus, setDrawStatus] = useState('');
  const audioContextRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    setPool(null);
    setResult(null);
    setDigits([0, 0, 0, 0]);
    setLockedReels(0);
    setShowWinner(false);
    setBackupUsed(false);
    setSmsSent(false);
    setDrawStatus('');
    setError('');
  }, [lotteryId]);

  useEffect(
    () => () => {
      void audioContextRef.current?.close();
    },
    []
  );

  const lockPool = async () => {
    setBusy(true);
    setError('');
    try {
      const locked = await onLock(lotteryId);
      if (!locked.lockId || !Array.isArray(locked.participants)) {
        throw new Error('The server returned an invalid locked participant list.');
      }
      setPool(locked);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to lock the ticket pool.');
    } finally {
      setBusy(false);
    }
  };

  const playSounds = async (): Promise<{
    context: AudioContext | null;
    oscillator: OscillatorNode | null;
  }> => {
    if (!rollingSound && !celebrationSound) return { context: null, oscillator: null };
    const context = new AudioContext();
    audioContextRef.current = context;
    if (context.state === 'suspended') await context.resume();
    if (!rollingSound) return { context, oscillator: null };
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = 'sawtooth';
    oscillator.frequency.value = 58;
    gain.gain.value = 0.025;
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    return { context, oscillator };
  };

  const playChime = (context: AudioContext | null) => {
    if (!context || !celebrationSound) return;
    [660, 880, 1100].forEach((frequency, index) => {
      const tone = context.createOscillator();
      const gain = context.createGain();
      const start = context.currentTime + index * 0.12;
      tone.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.12, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.3);
      tone.connect(gain);
      gain.connect(context.destination);
      tone.start(start);
      tone.stop(start + 0.32);
    });
  };

  const animateWinner = async (winner: LiveDrawResult) => {
    if (winner.prizeWinners?.length !== 3 || !winner.drawAttempts?.length) {
      throw new Error('The server returned an incomplete three-prize digit draw.');
    }
    setShowWinner(false);
    setLockedReels(0);
    const { context, oscillator } = await playSounds();
    const revealOrder = [3, 2, 1, 0];
    for (const prizeWinner of winner.prizeWinners) {
      const tierAttempts = winner.drawAttempts.filter(
        (attempt) => attempt.place === prizeWinner.place
      );
      const rejectedAttempts = tierAttempts.filter(
        (attempt) => attempt.outcomeStatus !== 'REGISTERED_MATCH'
      );
      for (let start = 0; start < rejectedAttempts.length; start += 25) {
        const rejected = rejectedAttempts[Math.min(start + 24, rejectedAttempts.length - 1)];
        setDigits(rejected.sequence);
        setLockedReels(0);
        setDrawStatus(
          (rejected.redrawReason === 'already_won'
            ? `Ticket already won · drawing again · #${rejected.ticketNumber}`
            : `ቁጥሩ አልተቆረጠም (Number not sold) — እንደገና እየተሽከረከረ ነው... · ` +
              `ይህ ቁጥር አልተቆረጠም — ሌላ ዕድል እንደ አዲስ ይወጣል · #${rejected.ticketNumber}`)
        );
        await wait(20);
      }

      setDigits([0, 0, 0, 0]);
      setLockedReels(0);
      setDrawStatus(`${prizeWinner.prizeTier} · ${prizeWinner.prizeTitle}`);
      for (let index = 0; index < revealOrder.length; index += 1) {
        const digitIndex = revealOrder[index];
        for (let tick = 0; tick < 4; tick += 1) {
          setDigits((current) => {
            const next = [...current] as [number, number, number, number];
            next[digitIndex] = Math.floor(Math.random() * 10);
            return next;
          });
          await wait(35);
        }
        setDigits((current) => {
          const next = [...current] as [number, number, number, number];
          next[digitIndex] = prizeWinner.sequence[digitIndex];
          return next;
        });
        setLockedReels(index + 1);
      }
      setDrawStatus(
        `${prizeWinner.prizeTier} / ${prizeWinner.prizeTierAm} · ${prizeWinner.prizeTitle} / ${prizeWinner.prizeTitleAm} · ` +
          `${prizeWinner.participantName} · #${prizeWinner.ticketNumber}`
      );
    }
    oscillator?.stop();
    playChime(context);
    if (context) {
      window.setTimeout(() => {
        void context.close();
        if (audioContextRef.current === context) audioContextRef.current = null;
      }, 600);
    }
    setDrawStatus(`Three distinct prize winners · ${winner.drawAttempts.length.toLocaleString()} recorded attempts`);
    setResult(winner);
    setShowWinner(true);
  };

  const animateBackupWinner = async (response: LiveDrawResult) => {
    const digitsOnly = response.winningCombination.replace(/\D/g, '');
    if (!/^\d{1,4}$/.test(digitsOnly)) {
      throw new Error('The server returned an invalid backup ticket number.');
    }
    const ticketNumber = digitsOnly.padStart(4, '0');
    const sequence = ticketNumber.split('').map(Number) as [number, number, number, number];
    const participant = pool?.participants.find(
      (item) => item.ticketId === response.winningTicketId
    );
    const participantName = response.participantName || participant?.participantName || 'Winner';
    const maskedPhone = response.maskedPhone || participant?.maskedPhone || '';
    const country = response.country || participant?.country || '';
    const backupResult: LiveDrawResult = {
      ...response,
      winningCombination: ticketNumber,
      participantName,
      maskedPhone,
      country,
      drawAttempts: [
        {
          attemptNumber: 1,
          place: 3,
          prizeTier: 'Backup winner',
          prizeTierAm: 'ተጠባባቂ አሸናፊ',
          sequence,
          ticketNumber,
          outcomeStatus: 'REGISTERED_MATCH',
          winningTicketId: response.winningTicketId,
          participantName,
          maskedPhone,
          country,
        },
      ],
      prizeWinners: [
        {
          place: 3,
          prizeTier: 'Backup winner',
          prizeTierAm: 'ተጠባቂ አሸናፊ',
          prizeTitle: 'Backup selection',
          prizeTitleAm: 'ተጠባቂ ምርጫ',
          prizeValueEtb: 0,
          ticketNumber,
          winningTicketId: response.winningTicketId,
          participantName,
          maskedPhone,
          country,
          sequence,
        },
      ],
      roundResults: [],
    };

    setShowWinner(false);
    setDigits([0, 0, 0, 0]);
    setLockedReels(0);
    const { context, oscillator } = await playSounds();
    for (const digitIndex of [3, 2, 1, 0]) {
      for (let tick = 0; tick < 4; tick += 1) {
        setDigits((current) => {
          const next = [...current] as [number, number, number, number];
          next[digitIndex] = Math.floor(Math.random() * 10);
          return next;
        });
        await wait(35);
      }
      setDigits((current) => {
        const next = [...current] as [number, number, number, number];
        next[digitIndex] = sequence[digitIndex];
        return next;
      });
      setLockedReels((current) => current + 1);
    }
    oscillator?.stop();
    playChime(context);
    if (context) {
      window.setTimeout(() => {
        void context.close();
        if (audioContextRef.current === context) audioContextRef.current = null;
      }, 600);
    }
    setDrawStatus(`Backup winner · ${participantName} · #${ticketNumber}`);
    setResult(backupResult);
    setShowWinner(true);
  };

  const spin = async () => {
    if (!pool || busy) return;
    setBusy(true);
    setError('');
    try {
      const winner = await onDraw(pool.lockId);
      await animateWinner(winner);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to execute the official draw.');
    } finally {
      setBusy(false);
    }
  };

  const chooseBackup = async () => {
    if (!pool || busy || backupUsed) return;
    setBusy(true);
    setError('');
    try {
      const backup = await onBackup(pool.lockId);
      await animateBackupWinner(backup);
      setBackupUsed(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to select a backup winner.');
    } finally {
      setBusy(false);
    }
  };

  const placeLabels = [
    'የሺህ ቤት (1000s)',
    'የመቶ ቤት (100s)',
    'የአስር ቤት (10s)',
    'የአንድ ቤት (1s)',
  ];
  const sendWinnerSms = async () => {
    if (!pool || !result || busy || smsSent) return;
    setBusy(true);
    setError('');
    try {
      await onSendSms(pool.lockId, result.winningTicketId);
      setSmsSent(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to send winner SMS.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-5 rounded-2xl border border-slate-200 bg-[#0B0E14] p-5 text-white shadow-xl dark:border-zinc-800 sm:p-7">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-amber-400">
            Digit-by-Digit Draw · Three Prize Tiers
          </p>
          <h3 className="mt-1 font-display text-2xl font-black">{vehicle}</h3>
        </div>
        <span className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-200">
          Confirmed paid tickets only
        </span>
      </header>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {digits.map((digit, index) => (
          <div
            key={index}
            className={`rounded-2xl border p-4 text-center shadow-[0_0_24px_rgba(16,185,129,0.12)] ${
              index >= 4 - lockedReels && lockedReels > 0
                ? 'border-amber-400 bg-amber-500/10 text-amber-300'
                : busy
                  ? 'border-emerald-400 bg-emerald-950/30 text-emerald-300'
                  : 'border-zinc-700 bg-[#090B0E] text-white'
            }`}
          >
            <span className="block text-[10px] uppercase tracking-widest text-zinc-500">
              {placeLabels[index]}
            </span>
            <span className="font-mono-tabular text-6xl font-black tabular-nums sm:text-7xl">
              {digit}
            </span>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-800 bg-[#090B0E] p-4">
        <div className="flex flex-wrap gap-5 text-sm">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={rollingSound}
              onChange={(event) => setRollingSound(event.target.checked)}
            />
            Rolling drum sound
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={celebrationSound}
              onChange={(event) => setCelebrationSound(event.target.checked)}
            />
            Celebration chime
          </label>
        </div>
        <span className="text-xs text-zinc-400">Reveal order: Units → Tens → Hundreds → Thousands</span>
      </div>
      {drawStatus && (
        <p role="status" aria-live="polite" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm font-semibold text-amber-200">
          {drawStatus}
        </p>
      )}

      {!pool ? (
        <button
          type="button"
          disabled={busy || !lotteryId}
          onClick={lockPool}
          className="w-full rounded-xl bg-emerald-600 px-5 py-4 text-base font-black text-white hover:bg-emerald-500 disabled:opacity-50"
        >
          Step 1: Lock Ticket Pool &amp; Show Participant Board
        </button>
      ) : (
        <div className="space-y-4 rounded-xl border border-emerald-500/40 bg-emerald-950/20 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="font-display text-xl font-black text-emerald-300">
                {pool.lockedParticipantCount.toLocaleString()} Confirmed Tickets
              </h4>
              <p className="mt-1 text-xs text-zinc-400">
                Locked {new Date(pool.lockedAt).toLocaleString()} · Locked pool is frozen for this draw.
              </p>
            </div>
            <button
              type="button"
              onClick={() => downloadParticipants(pool)}
              className="rounded-lg border border-zinc-600 px-3 py-2 text-xs font-semibold hover:border-emerald-400"
            >
              Export Locked List (CSV)
            </button>
          </div>
          <div className="max-h-64 overflow-auto rounded-lg border border-zinc-800">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-[#11151B] text-zinc-400">
                <tr>
                  <th className="p-2">Ticket ID</th>
                  <th className="p-2">Participant</th>
                  <th className="p-2">Phone</th>
                  <th className="p-2">Country / Region</th>
                  <th className="p-2">Ticket Number</th>
                </tr>
              </thead>
              <tbody>
                {pool.participants.map((person) => (
                  <tr key={person.ticketId} className="border-t border-zinc-800 text-zinc-200">
                    <td className="p-2 font-mono">{person.ticketId}</td>
                    <td className="p-2">{person.participantName}</td>
                    <td className="p-2">{person.maskedPhone}</td>
                    <td className="p-2">{person.country || '—'}</td>
                    <td className="p-2 font-mono">{person.ticketNumber || person.combination}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button
            type="button"
            disabled={busy || Boolean(result)}
            onClick={spin}
            className="w-full rounded-xl bg-amber-400 px-5 py-5 text-lg font-black uppercase tracking-wide text-zinc-950 shadow-[0_0_24px_rgba(251,191,36,0.25)] hover:bg-amber-300 disabled:opacity-50"
          >
            {busy ? 'Official Draw in Progress…' : 'Guest / Witness: Press to Spin'}
          </button>
        </div>
      )}

      {error && (
        <p role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-200">
          {error}
        </p>
      )}

      {result && (
        <div
          className={`${
            showWinner ? 'fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-[#070A0F] p-4 sm:p-8' : 'hidden'
          }`}
          role="dialog"
          aria-modal="true"
          aria-labelledby="official-winner-title"
        >
          <div className="w-full max-w-6xl space-y-6 rounded-3xl border-2 border-amber-400/70 bg-gradient-to-br from-amber-500/20 via-[#11151B] to-emerald-950/40 p-5 shadow-[0_0_80px_rgba(251,191,36,0.25)] sm:p-10">
            <header className="flex flex-wrap items-center justify-between gap-4 border-b border-amber-400/20 pb-4">
              <h2 id="official-winner-title" style={{ fontSize: 'clamp(1.5rem, 4vw, 3rem)' }} className="font-display font-black text-amber-300">
                OFFICIAL WINNER / ኦፊሴላዊ አሸናፊ
              </h2>
            </header>
            <div className="grid gap-4 md:grid-cols-3">
              {result.prizeWinners.map((prizeWinner) => (
                <article key={prizeWinner.place} className="space-y-3 rounded-xl border border-amber-400/40 bg-amber-500/10 p-4">
                  <p className="font-bold text-amber-200">{prizeWinner.prizeTierAm || prizeWinner.prizeTier}</p>
                  <div>
                    <p className="text-xs text-zinc-400">Full Name &amp; Father's Name</p>
                    <p className="mt-1 font-display text-lg font-bold text-white">{prizeWinner.participantName}</p>
                  </div>
                  <div>
                    <p className="text-xs text-zinc-400">Masked phone</p>
                    <p className="mt-1 font-mono text-sm text-zinc-200">{formatWinnerPhone(prizeWinner.maskedPhone)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-zinc-400">Country / Location</p>
                    <p className="mt-1 text-sm text-zinc-200">
                      {[prizeWinner.country, prizeWinner.location].filter(Boolean).join(' · ') || 'Not provided'}
                    </p>
                  </div>
                </article>
              ))}
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => void sendWinnerSms()}
                disabled={busy || smsSent}
                className="rounded-xl border border-zinc-600 px-5 py-3 font-bold text-white disabled:opacity-50"
              >
                {smsSent ? 'Winner SMS Sent' : 'Send Winner SMS'}
              </button>
              <button
                type="button"
                disabled={busy || backupUsed}
                onClick={() => void chooseBackup()}
                className="rounded-xl border border-amber-400/60 px-5 py-3 font-bold text-amber-200 disabled:opacity-50"
              >
                Draw Backup Winner
              </button>
            </div>
            {error && (
              <p role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-200">
                {error}
              </p>
            )}
            <footer className="border-t border-amber-400/20 pt-3 text-xs text-zinc-400">
              {result.drawAttempts.length.toLocaleString()} attempts logged
            </footer>
            <details className="rounded-lg border border-zinc-700 bg-black/20">
              <summary className="cursor-pointer p-3 text-sm font-semibold text-zinc-200">
                Complete roll history ({result.drawAttempts.length.toLocaleString()} attempts)
              </summary>
              <ol className="max-h-64 overflow-auto border-t border-zinc-700 p-3 font-mono text-xs text-zinc-300">
                {result.drawAttempts.map((attempt) => (
                  <li key={attempt.attemptNumber}>
                    #{attempt.attemptNumber} · {attempt.prizeTier} · {attempt.ticketNumber} ·{' '}
                    {attempt.outcomeStatus === 'REGISTERED_MATCH'
                      ? `WINNER · ${attempt.participantName || 'SOLD TICKET'}`
                      : attempt.redrawReason === 'already_won'
                        ? 'ALREADY WON · REDRAW'
                        : 'NOT SOLD · REDRAW'}
                  </li>
                ))}
              </ol>
            </details>
            <button
              type="button"
              onClick={() => setShowWinner(false)}
              className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-200"
            >
              Close Winner Card
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
