import React, { useEffect, useState, useRef } from 'react';
import { Award, CheckCircle2, Dices, ShieldCheck } from 'lucide-react';
import {
  OfficialLiveDrawState,
  PrizeRecord,
  PurchasedTicketRecord,
  RecentWinner,
} from '../data/lotteries';
import { Language, TRANSLATIONS } from '../i18n/translations';
import { BallDrawingMachine3D, MachinePhase } from './BallDrawingMachine3D';

export interface LiveMatchedWinner {
  participantName: string;
  winningCombo: string;
  winningTicketId: string;
  maskedPhone: string;
  country?: string;
  location?: string;
  prizeTier?: string;
  prizeTitle?: string;
  vehicle: string;
  drawId: string;
  drawDate: string;
}

interface LiveDrawStageProps {
  lang: Language;
  orders: PurchasedTicketRecord[];
  prizes?: PrizeRecord[];
  winners?: RecentWinner[];
  selectedLotteryId?: string;
  buttonLabel?: string;
  readOnly?: boolean;
  officialDraw?: OfficialLiveDrawState | null;
  onTriggerOfficialDraw?: (lotteryId: string) => Promise<OfficialLiveDrawState | void>;
  onWinnerRevealed?: (winner: LiveMatchedWinner) => void;
}

const BALL_SWATCH_CLASSES = [
  'bg-emerald-500',
  'bg-amber-500',
  'bg-red-500',
  'bg-blue-500',
  'bg-violet-500',
  'bg-pink-500',
  'bg-cyan-500',
  'bg-lime-500',
  'bg-orange-500',
  'bg-yellow-500',
] as const;

type ReelMode = 'idle' | 'spinning' | 'locked' | 'gold';
type BannerTone = 'idle' | 'live' | 'redraw' | 'official';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function formatDigitsBracket(digits: ReadonlyArray<number>): string {
  return `[${digits[0]} - ${digits[1]} - ${digits[2]} - ${digits[3]}]`;
}

function formatWinnerPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  const local = digits.startsWith('251') ? digits.slice(3) : digits.startsWith('0') ? digits.slice(1) : digits;
  return local.length >= 4 ? `+251 ${local[0]}** *** ${local.slice(-3)}` : '+251 9** *** ***';
}

export const LiveDrawStage: React.FC<LiveDrawStageProps> = ({
  lang,
  orders,
  selectedLotteryId,
  buttonLabel,
  readOnly = false,
  officialDraw,
  onTriggerOfficialDraw,
  onWinnerRevealed,
}) => {
  const t = TRANSLATIONS[lang].liveDraw;

  const [polledDraw, setPolledDraw] = useState<OfficialLiveDrawState | null | undefined>(
    officialDraw
  );

  const [reelValues, setReelValues] = useState<[string, string, string, string]>([
    '--',
    '--',
    '--',
    '--',
  ]);
  const [reelModes, setReelModes] = useState<[ReelMode, ReelMode, ReelMode, ReelMode]>([
    'idle',
    'idle',
    'idle',
    'idle',
  ]);
  const [machinePhase, setMachinePhase] = useState<MachinePhase>('idle');
  const [roundNumber, setRoundNumber] = useState<0 | 1 | 2 | 3>(0);
  const [activeSlot, setActiveSlot] = useState<number>(-1);
  const [spinningDigit, setSpinningDigit] = useState<number | null>(null);
  const [lockedDigits, setLockedDigits] = useState<(number | null)[]>([
    null,
    null,
    null,
    null,
  ]);
  const [verifiedBadge, setVerifiedBadge] = useState(false);

  const [bannerState, setBannerState] = useState<{
    tone: BannerTone;
    badge: string;
    label: string;
    hint: string;
  }>({
    tone: 'idle',
    badge: '0–9 × 4',
    label: t.idlePrompt,
    hint: t.idleSub,
  });
  const [statusAlert, setStatusAlert] = useState<{
    tone: 'redraw' | 'official' | 'error';
    message: string;
  } | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [winnerReveal, setWinnerReveal] = useState<LiveMatchedWinner | null>(null);

  const runTokenRef = useRef(0);

  useEffect(() => {
    setPolledDraw(officialDraw);
  }, [officialDraw]);

  useEffect(() => {
    if (!readOnly) return;
    let cancelled = false;
    const loadShowcase = async () => {
      try {
        const res = await fetch('/api/live-draw/showcase');
        if (!res.ok) return;
        const data = (await res.json()) as OfficialLiveDrawState;
        if (!cancelled) {
          setPolledDraw(data);
        }
      } catch {
        // Keep current spectator state on transient network failure
      }
    };
    loadShowcase();
    const timer = window.setInterval(loadShowcase, 10000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [readOnly]);

  useEffect(() => {
    return () => {
      runTokenRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (!isRunning && !winnerReveal) {
      setBannerState({
        tone: 'idle',
        badge: '0–9 × 4',
        label: t.idlePrompt,
        hint: t.idleSub,
      });
    }
  }, [lang, isRunning, winnerReveal, t.idlePrompt, t.idleSub]);

  const setSingleReel = (idx: number, val: string, mode: ReelMode) => {
    setReelValues((prev) => {
      const next = [...prev] as [string, string, string, string];
      next[idx] = val;
      return next;
    });
    setReelModes((prev) => {
      const next = [...prev] as [ReelMode, ReelMode, ReelMode, ReelMode];
      next[idx] = mode;
      return next;
    });
  };

  const resetAllReels = () => {
    setReelValues(['--', '--', '--', '--']);
    setReelModes(['idle', 'idle', 'idle', 'idle']);
    setLockedDigits([null, null, null, null]);
    setSpinningDigit(null);
    setActiveSlot(-1);
  };

  const spinSingleReel = async (
    idx: number,
    targetDigit: number,
    token: number
  ): Promise<boolean> => {
    setMachinePhase('spinning');
    setActiveSlot(idx);
    setReelModes((prev) => {
      const next = [...prev] as [ReelMode, ReelMode, ReelMode, ReelMode];
      next[idx] = 'spinning';
      return next;
    });

    const spinMs = 2200;
    const tickMs = 65;
    let elapsed = 0;
    let counter = Math.floor(Math.random() * 10);

    while (elapsed < spinMs) {
      if (runTokenRef.current !== token) return false;
      counter = (counter + 1) % 10;
      setSpinningDigit(counter);
      setReelValues((prev) => {
        const next = [...prev] as [string, string, string, string];
        next[idx] = String(counter);
        return next;
      });
      await sleep(tickMs);
      elapsed += tickMs;
    }

    if (runTokenRef.current !== token) return false;
    setSpinningDigit(targetDigit);
    setSingleReel(idx, String(targetDigit), 'locked');
    setLockedDigits((prev) => {
      const next = [...prev];
      next[idx] = targetDigit;
      return next;
    });
    return true;
  };

  const runSingleRound = async (
    roundIdx: 1 | 2 | 3,
    digits: [number, number, number, number],
    badge: string,
    label: string,
    tone: BannerTone,
    token: number
  ): Promise<boolean> => {
    resetAllReels();
    setRoundNumber(roundIdx);
    setMachinePhase('spinning');
    setStatusAlert(null);
    setBannerState({ tone, badge, label, hint: t.spinning });

    for (let i = 0; i < 4; i++) {
      if (runTokenRef.current !== token) return false;
      const ok = await spinSingleReel(i, digits[i], token);
      if (!ok) return false;

      if (i < 3) {
        setMachinePhase('paused');
        setBannerState({
          tone,
          badge,
          label,
          hint: t.suspensePause,
        });
        await sleep(1200);
      }
    }

    setActiveSlot(-1);
    return runTokenRef.current === token;
  };

  const handleStartLiveDraw = async () => {
    if (readOnly || isRunning) return;
    const token = ++runTokenRef.current;

    const targetLotteryId = selectedLotteryId || orders[0]?.lotteryId || 'land-cruiser-2024';
    let officialOutcome: OfficialLiveDrawState | void = undefined;
    if (onTriggerOfficialDraw) {
      try {
        setIsRunning(true);
        setStatusAlert(null);
        officialOutcome = await onTriggerOfficialDraw(targetLotteryId);
      } catch (err) {
        setIsRunning(false);
        setStatusAlert({
          tone: 'error',
          message: err instanceof Error ? err.message : t.repeatWinnerErr,
        });
        return;
      }
    }
    if (
      !officialOutcome ||
      !Array.isArray(officialOutcome.round3Sequence)
    ) {
      setIsRunning(false);
      setStatusAlert({
        tone: 'error',
        message: 'An official server-verified draw result is required.',
      });
      return;
    }

    const r3 = officialOutcome.round3Sequence;
    const drawId = officialOutcome.drawId;
    const drawDate = officialOutcome.drawDate;
    const participantName = officialOutcome.participantName;
    const winningTicketId = officialOutcome.winningTicketId;
    const maskedPhone = officialOutcome.maskedPhone;
    const vehicleName = officialOutcome.vehicle;
    const winningCombo = officialOutcome.drawType === 'DIGIT_BY_DIGIT'
      ? `#${officialOutcome.prizeWinners?.[0]?.ticketNumber || officialOutcome.winningCombination}`
      : formatDigitsBracket(r3);
    const isVerified = true;

    setIsRunning(true);
    setVerifiedBadge(false);
    setWinnerReveal(null);
    setStatusAlert(null);

    // Animate the server-verified winner sequence; the server owns all redraw decisions.
    const ok3 = await runSingleRound(
      3,
      r3,
      t.liveRoundBadge,
      t.round3Label,
      'live',
      token
    );
    if (!ok3) return;

    const revealed: LiveMatchedWinner = {
      participantName,
      winningCombo,
      winningTicketId,
      maskedPhone,
      country: officialOutcome?.country || '',
      location: officialOutcome?.location || officialOutcome?.prizeWinners?.[0]?.location || '',
      prizeTier: officialOutcome?.prizeWinners?.[0]?.prizeTierAm || '',
      prizeTitle: officialOutcome?.prizeWinners?.[0]?.prizeTitleAm || '',
      vehicle: vehicleName,
      drawId,
      drawDate,
    };

    // Highlight all 4 reels and 3D cradle in gold and announce verified match
    setMachinePhase('matched');
    setReelModes(['gold', 'gold', 'gold', 'gold']);
    setVerifiedBadge(isVerified);
    setBannerState({
      tone: 'official',
      badge: t.officialBadge,
      label: t.round3Label,
      hint: `${participantName} · ${maskedPhone}`,
    });
    setStatusAlert({
      tone: 'official',
      message: `${t.matchedHeadline} — ${participantName}`,
    });
    setWinnerReveal(revealed);
    setIsRunning(false);
    onWinnerRevealed?.(revealed);
  };

  const activeSpectatorDraw = polledDraw !== undefined ? polledDraw : officialDraw;
  const hasSpectatorDraw = Boolean(
    readOnly &&
      activeSpectatorDraw &&
      activeSpectatorDraw.officialDrawAvailable !== false &&
      Array.isArray(activeSpectatorDraw.round3Sequence) &&
      activeSpectatorDraw.round3Sequence.length === 4
  );

  const displayReelValues: [string, string, string, string] = readOnly
    ? hasSpectatorDraw
      ? [
          String(activeSpectatorDraw!.round3Sequence[0]),
          String(activeSpectatorDraw!.round3Sequence[1]),
          String(activeSpectatorDraw!.round3Sequence[2]),
          String(activeSpectatorDraw!.round3Sequence[3]),
        ]
      : ['--', '--', '--', '--']
    : reelValues;

  const displayReelModes: [ReelMode, ReelMode, ReelMode, ReelMode] = readOnly
    ? hasSpectatorDraw
      ? ['gold', 'gold', 'gold', 'gold']
      : ['idle', 'idle', 'idle', 'idle']
    : reelModes;
  const placeLabels = [
    'የሺህ ቤት (1000s)',
    'የመቶ ቤት (100s)',
    'የአስር ቤት (10s)',
    'የአንድ ቤት (1s)',
  ];

  const displayMachinePhase: MachinePhase = readOnly
    ? hasSpectatorDraw
      ? 'matched'
      : 'idle'
    : machinePhase;

  const displayRoundNumber: 0 | 1 | 2 | 3 = readOnly
    ? hasSpectatorDraw
      ? 3
      : 0
    : roundNumber;

  const displayActiveSlot = readOnly ? -1 : activeSlot;
  const displaySpinningDigit = readOnly ? null : spinningDigit;
  const displayLockedDigits: (number | null)[] = readOnly
    ? hasSpectatorDraw
      ? [...activeSpectatorDraw!.round3Sequence]
      : [null, null, null, null]
    : lockedDigits;
  const displayVerifiedBadge = readOnly ? hasSpectatorDraw : verifiedBadge;

  const displayBannerState: {
    tone: BannerTone;
    badge: string;
    label: string;
    hint: string;
  } = readOnly
    ? hasSpectatorDraw
      ? {
          tone: 'official',
          badge: activeSpectatorDraw!.drawType === 'DIGIT_BY_DIGIT'
            ? 'DIGIT-BY-DIGIT · 3 PRIZES'
            : t.officialResultBadge,
          label: activeSpectatorDraw!.prizeWinners?.[0]?.prizeTierAm || t.round3Label,
          hint: `${activeSpectatorDraw!.participantName} · ${activeSpectatorDraw!.maskedPhone}`,
        }
      : {
          tone: 'idle',
          badge: '0–9 × 4',
          label: t.waitingOperatorTitle,
          hint: t.waitingOperatorDesc,
        }
    : bannerState;

  const displayStatusAlert: {
    tone: 'redraw' | 'official' | 'error';
    message: string;
  } | null = readOnly
    ? hasSpectatorDraw
      ? {
          tone: 'official',
        message: `${t.matchedHeadline} — ${activeSpectatorDraw!.participantName}`,
        }
      : null
    : statusAlert;

  const displayWinnerReveal: LiveMatchedWinner | null = readOnly
    ? hasSpectatorDraw
      ? {
          participantName: activeSpectatorDraw!.participantName,
          winningCombo:
            activeSpectatorDraw!.drawType === 'DIGIT_BY_DIGIT'
              ? `#${activeSpectatorDraw!.prizeWinners?.[0]?.ticketNumber || activeSpectatorDraw!.winningCombination}`
              : formatDigitsBracket(activeSpectatorDraw!.round3Sequence),
          winningTicketId: activeSpectatorDraw!.winningTicketId,
          maskedPhone: activeSpectatorDraw!.maskedPhone,
          country: activeSpectatorDraw!.prizeWinners?.[0]?.country || activeSpectatorDraw!.country || '',
          location: activeSpectatorDraw!.prizeWinners?.[0]?.location || activeSpectatorDraw!.location || '',
          prizeTier: activeSpectatorDraw!.prizeWinners?.[0]?.prizeTierAm || '',
          prizeTitle: activeSpectatorDraw!.prizeWinners?.[0]?.prizeTitleAm || '',
          vehicle: activeSpectatorDraw!.vehicle,
          drawId: activeSpectatorDraw!.drawId,
          drawDate: activeSpectatorDraw!.drawDate,
        }
      : null
    : winnerReveal;

  const bannerClasses =
    displayBannerState.tone === 'official'
      ? 'rounded-xl border border-amber-400/70 bg-gradient-to-r from-amber-500/20 via-[#11151B] to-emerald-950/30 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors duration-300'
      : displayBannerState.tone === 'redraw'
      ? 'rounded-xl border border-amber-500/60 bg-amber-950/25 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors duration-300'
      : displayBannerState.tone === 'live'
      ? 'rounded-xl border border-emerald-500/40 bg-[#11151B] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors duration-300'
      : 'rounded-xl border border-zinc-800 bg-[#11151B] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors duration-300';

  const badgeClasses =
    displayBannerState.tone === 'official'
      ? 'inline-flex items-center rounded-md border border-amber-400/60 bg-amber-500/20 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-amber-300 shrink-0'
      : displayBannerState.tone === 'redraw'
      ? 'inline-flex items-center rounded-md border border-amber-500/50 bg-amber-500/15 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-amber-300 shrink-0'
      : displayBannerState.tone === 'live'
      ? 'inline-flex items-center rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-emerald-300 shrink-0'
      : 'inline-flex items-center rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-300 shrink-0';

  const labelClasses =
    displayBannerState.tone === 'official' || displayBannerState.tone === 'redraw'
      ? 'font-display text-base sm:text-lg font-extrabold text-amber-300'
      : 'font-display text-base sm:text-lg font-bold text-white';

  const getReelClasses = (mode: ReelMode) => {
    const base =
      'rounded-2xl border p-5 flex flex-col items-center justify-center text-center transition-all duration-300 min-h-[144px] ';
    if (mode === 'gold') {
      return {
        box:
          base +
          'border-amber-400 bg-gradient-to-b from-amber-400/25 via-amber-500/15 to-amber-600/20 ring-2 ring-amber-400/50 shadow-[0_0_30px_rgba(251,191,36,0.35)]',
        val: 'font-mono-tabular text-4xl sm:text-5xl font-extrabold tracking-tight text-amber-300 transition-colors duration-300',
        st: 'mt-2.5 text-[11px] font-bold uppercase tracking-wider text-amber-300',
        statusText: t.officialBadge,
      };
    }
    if (mode === 'spinning') {
      return {
        box:
          base +
          'border-emerald-500 bg-emerald-950/30 shadow-[0_0_20px_rgba(16,185,129,0.2)]',
        val: 'font-mono-tabular text-4xl sm:text-5xl font-extrabold tracking-tight text-emerald-300 transition-colors duration-150',
        st: 'mt-2.5 text-[11px] font-semibold text-emerald-400',
        statusText: t.spinning,
      };
    }
    if (mode === 'locked') {
      return {
        box: base + 'border-emerald-600/80 bg-[#11151B]',
        val: 'font-mono-tabular text-4xl sm:text-5xl font-extrabold tracking-tight text-white transition-colors duration-300',
        st: 'mt-2.5 text-[11px] font-semibold text-emerald-400',
        statusText: t.locked,
      };
    }
    return {
      box: base + 'border-zinc-800 bg-[#090B0E]',
      val: 'font-mono-tabular text-4xl sm:text-5xl font-extrabold tracking-tight text-zinc-200 transition-colors duration-300',
      st: 'mt-2.5 text-[11px] font-medium text-zinc-500',
      statusText: t.waiting,
    };
  };

  return (
    <div
      id="live-draw-stage"
      data-stage-mode={readOnly ? 'customer' : 'portal'}
      className="rounded-2xl border border-slate-200 dark:border-zinc-800 bg-[#0B0E14] text-white overflow-hidden shadow-xl"
    >
      <div className="h-[3px] w-full bg-gradient-to-r from-emerald-600 via-amber-500 to-red-600" />

      <div className="p-6 sm:p-8 space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-amber-400 mb-1.5">
              {t.kicker}
            </p>
            <h3 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
              {t.title}
            </h3>
            <p className="mt-1 text-xs sm:text-sm text-zinc-400 max-w-2xl">
              {t.subtitle}
            </p>
          </div>

          {readOnly ? (
            <div className="inline-flex items-center gap-2 self-start md:self-auto rounded-lg border border-zinc-700 bg-[#11151B] px-4 py-2.5 text-xs font-semibold text-zinc-200 whitespace-nowrap shrink-0">
              <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
              <span>{t.spectatorBadge}</span>
            </div>
          ) : (
            <button
              type="button"
              disabled={isRunning}
              onClick={handleStartLiveDraw}
              className="inline-flex items-center justify-center gap-2 self-start md:self-auto rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 px-5 py-3 text-sm font-semibold text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Dices className="h-4 w-4" aria-hidden="true" />
              <span>
                {isRunning
                  ? t.runningLabel
                  : buttonLabel || t.startOfficialBtn}
              </span>
            </button>
          )}
        </div>

        <BallDrawingMachine3D
          phase={displayMachinePhase}
          roundNumber={displayRoundNumber}
          activeSlot={displayActiveSlot}
          spinningDigit={displaySpinningDigit}
          lockedDigits={displayLockedDigits}
          isMatched={displayMachinePhase === 'matched'}
          label={t.machine3dLabel}
          resetLabel={t.resetCameraBtn}
          roundBadge={displayRoundNumber > 0 ? `R${displayRoundNumber}/3` : undefined}
        />

        <div className={bannerClasses}>
          <div className="flex items-center gap-3">
            <span className={badgeClasses}>{displayBannerState.badge}</span>
            <span className={labelClasses}>{displayBannerState.label}</span>
          </div>
          <span className="text-xs text-zinc-400 font-mono-tabular">
            {displayBannerState.hint}
          </span>
        </div>

        {displayStatusAlert && (
          <div
            role="status"
            aria-live="polite"
            className={
              displayStatusAlert.tone === 'error'
                ? 'rounded-xl border border-red-500/60 bg-red-500/15 px-4 py-3 text-sm font-semibold text-red-200 flex items-center gap-2.5'
                : displayStatusAlert.tone === 'official'
                ? 'rounded-xl border border-amber-400/60 bg-amber-500/15 px-4 py-3 text-sm font-bold text-amber-200 flex items-center gap-2.5'
                : 'rounded-xl border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-sm font-semibold text-amber-200 flex items-center gap-2.5'
            }
          >
            <span>{displayStatusAlert.message}</span>
          </div>
        )}

        {/* 10-Ball Machine Pool Strip (0–9) */}
        <div className="rounded-xl border border-zinc-800 bg-[#090B0E] p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-zinc-400">
            <span className="uppercase tracking-wider font-semibold text-zinc-300">
              {t.poolStripLabel}
            </span>
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-zinc-600" />
                {t.ballInDrum}
              </span>
              <span className="inline-flex items-center gap-1.5 text-emerald-300">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                {t.ballDrawing}
              </span>
              <span className="inline-flex items-center gap-1.5 text-amber-300">
                <span className="h-2 w-2 rounded-full bg-amber-400" />
                {t.ballDrawn}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-5 sm:grid-cols-10 gap-2">
            {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((ballDigit) => {
              const isDrawn = displayLockedDigits.includes(ballDigit);
              const isDrawing =
                !isDrawn && displayMachinePhase === 'spinning' && displaySpinningDigit === ballDigit;
              const isGold = isDrawn && displayMachinePhase === 'matched';

              const chipCls = isGold
                ? 'border-amber-400 bg-amber-500/20 text-amber-200 shadow-[0_0_12px_rgba(251,191,36,0.3)]'
                : isDrawn
                ? 'border-emerald-500/80 bg-emerald-500/20 text-emerald-200'
                : isDrawing
                ? 'border-emerald-400 bg-emerald-950/60 text-white ring-1 ring-emerald-400/60'
                : 'border-zinc-800 bg-[#11151B] text-zinc-400';

              const stateText = isDrawn
                ? t.ballDrawn
                : isDrawing
                ? t.ballDrawing
                : t.ballInDrum;

              return (
                <div
                  key={ballDigit}
                  className={`rounded-lg border px-2 py-2 flex flex-col items-center justify-center text-center transition-all duration-150 ${chipCls}`}
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`h-2.5 w-2.5 rounded-full ${BALL_SWATCH_CLASSES[ballDigit]}`}
                    />
                    <span className="font-mono-tabular text-sm font-bold">{ballDigit}</span>
                  </div>
                  <span className="mt-1 text-[10px] leading-tight truncate max-w-full opacity-90">
                    {stateText}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((idx) => {
            const styles = getReelClasses(displayReelModes[idx]);
            return (
              <div key={idx} className={styles.box}>
                <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 mb-2">
                  {placeLabels[idx]}
                </span>
                <div className={styles.val} style={{ fontSize: 'clamp(2.5rem, 9vw, 7rem)', lineHeight: 1 }}>
                  {displayReelValues[idx]}
                </div>
                <span className={styles.st}>{styles.statusText}</span>
              </div>
            );
          })}
        </div>

        {displayWinnerReveal && (
          <div className="rounded-xl border border-amber-400/60 bg-gradient-to-br from-amber-500/15 via-[#11151B] to-emerald-950/30 p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-400/20 pb-3.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <Award className="h-5 w-5 text-amber-400 shrink-0" aria-hidden="true" />
                <h4 className="font-display text-lg font-bold text-amber-300">
                  {t.winnerHeader}
                </h4>
                {displayVerifiedBadge && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.verifiedMatchBadge}</span>
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
              <div>
                <span className="block text-xs text-zinc-400">
                  Full Name &amp; Father's Name
                </span>
                <span style={{ fontSize: 'clamp(1.25rem, 3.2vw, 2.5rem)', overflowWrap: 'anywhere' }} className="mt-1 inline-block font-display font-bold text-white">
                  {displayWinnerReveal.participantName}
                </span>
              </div>
              <div>
                <span className="block text-xs text-zinc-400">
                  {t.maskedPhoneLabel}
                </span>
                <span className="mt-1 inline-block font-mono-tabular text-base font-semibold text-white">
                  {formatWinnerPhone(displayWinnerReveal.maskedPhone)}
                </span>
              </div>
              <div>
                <span className="block text-xs text-zinc-400">
                  Country / Location
                </span>
                <span className="mt-1 inline-block font-mono-tabular text-base font-semibold text-white">
                  {[displayWinnerReveal.country, displayWinnerReveal.location].filter(Boolean).join(' · ') || '—'}
                </span>
              </div>
              <div>
                <span className="block text-xs text-zinc-400">Prize Rank / Tier</span>
                <span className="mt-1 inline-block font-display text-base font-semibold text-white">
                  {displayWinnerReveal.prizeTier || '—'}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
