"use client";

import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring } from "framer-motion";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { playSfx } from "@/lib/arena/audio";
import { emitFx, FX_COLORS } from "@/lib/arena/fx";
import {
  RPS_MOVES,
  isRpsMove,
  type ArenaPhase,
  type ArenaRoundResult,
  type ArenaSide,
  type RpsMove,
} from "@/lib/arena/types";
import { RpsVector, ShieldLockIcon } from "./icons";

type DuelStep = "idle" | "countdown" | "reveal" | "verdict";
type CardOutcome = "neutral" | "win" | "lose" | "draw" | "void";

export type RpsDuelProps = {
  localSide: ArenaSide;
  localLocked: boolean;
  opponentLocked: boolean;
  localMove: string | null;
  roundResult: ArenaRoundResult | null;
  phase: ArenaPhase;
  disabled?: boolean;
  /** Overrides the waiting line on the locked shield (live reveal prompts etc.). */
  lockNotice?: string | null;
  /** True for spectators (neither player) so verdicts stay side-neutral. */
  spectator?: boolean;
  onLock: (move: RpsMove) => void;
  onRevealComplete?: () => void;
};

type WeaponTheme = {
  index: string;
  blurb: string;
  card: string;
  glow: string;
  ring: string;
  text: string;
  chip: string;
  from: string;
};

const WEAPONS: Record<RpsMove, WeaponTheme> = {
  ROCK: {
    index: "01",
    blurb: "Crushes scissors",
    card: "border-amber-400/25 bg-gradient-to-b from-amber-400/[0.09] via-[#15130f] to-[#0d0c0a] hover:border-amber-300/70",
    glow: "radial-gradient(circle at 50% 38%, rgba(245,158,11,0.28), transparent 66%)",
    ring: "focus-visible:ring-amber-300/70",
    text: "text-amber-200",
    chip: "bg-amber-400/10 text-amber-200/90 border-amber-400/20",
    from: "rgba(245,158,11,0.20)",
  },
  PAPER: {
    index: "02",
    blurb: "Smothers rock",
    card: "border-emerald-400/25 bg-gradient-to-b from-emerald-400/[0.09] via-[#0f1513] to-[#0a0d0c] hover:border-emerald-300/70",
    glow: "radial-gradient(circle at 50% 38%, rgba(16,185,129,0.28), transparent 66%)",
    ring: "focus-visible:ring-emerald-300/70",
    text: "text-emerald-200",
    chip: "bg-emerald-400/10 text-emerald-200/90 border-emerald-400/20",
    from: "rgba(16,185,129,0.20)",
  },
  SCISSORS: {
    index: "03",
    blurb: "Cuts paper",
    card: "border-sky-400/25 bg-gradient-to-b from-sky-400/[0.09] via-[#0f1317] to-[#0a0c0e] hover:border-sky-300/70",
    glow: "radial-gradient(circle at 50% 38%, rgba(56,189,248,0.26), transparent 66%)",
    ring: "focus-visible:ring-sky-300/70",
    text: "text-sky-200",
    chip: "bg-sky-400/10 text-sky-200/90 border-sky-400/20",
    from: "rgba(56,189,248,0.20)",
  },
};

const WEAPON_BY_NAME: Record<string, { accent: string }> = {
  ROCK: { accent: "text-amber-300" },
  PAPER: { accent: "text-emerald-300" },
  SCISSORS: { accent: "text-sky-300" },
};

const REASON_TEXT: Record<string, string> = {
  NO_COMMIT: "No move sealed before the deadline",
  NO_COMMITS: "Neither player sealed a move",
  NO_REVEAL: "Opponent failed to reveal their move",
  NO_REVEALS: "Neither player revealed in time",
  TIMEOUT: "The clock ran out",
  MAX_ROUNDS: "Round cap reached — match voided",
  FORFEIT: "Round forfeited",
};

function describeClash(result: ArenaRoundResult): string {
  if (result.winner === "draw") return "Identical weapons — round replayed";
  if (result.winner === "void") return REASON_TEXT[result.reason ?? ""] ?? "No contest — round replayed";
  if (result.reason === "FORFEIT" || result.reason === "NO_COMMIT" || result.reason === "NO_REVEAL") {
    return REASON_TEXT[result.reason] ?? "Round forfeited";
  }
  const { hostMove, opponentMove } = result;
  if (!hostMove || !opponentMove) return "Round decided";
  const verb =
    (hostMove === "ROCK" && opponentMove === "SCISSORS") ||
    (hostMove === "PAPER" && opponentMove === "ROCK") ||
    (hostMove === "SCISSORS" && opponentMove === "PAPER")
      ? `${hostMove} crushes ${opponentMove}`
      : `${opponentMove} crushes ${hostMove}`;
  return verb;
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Weapon card (idle picker)                                                  */
/* ────────────────────────────────────────────────────────────────────────── */

function WeaponCard({
  move,
  disabled,
  onPick,
}: {
  move: RpsMove;
  disabled?: boolean;
  onPick: (move: RpsMove) => void;
}) {
  const theme = WEAPONS[move];
  const rx = useMotionValue(0);
  const ry = useMotionValue(0);
  const srx = useSpring(rx, { stiffness: 280, damping: 18, mass: 0.5 });
  const sry = useSpring(ry, { stiffness: 280, damping: 18, mass: 0.5 });

  function handleMove(event: ReactPointerEvent<HTMLButtonElement>) {
    if (disabled) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const px = (event.clientX - rect.left) / rect.width - 0.5;
    const py = (event.clientY - rect.top) / rect.height - 0.5;
    ry.set(px * 18);
    rx.set(-py * 14);
  }

  function reset() {
    rx.set(0);
    ry.set(0);
  }

  return (
    <div className="[perspective:900px]">
      <motion.button
        type="button"
        disabled={disabled}
        aria-label={`Lock ${move}`}
        onPointerMove={handleMove}
        onPointerLeave={reset}
        onPointerEnter={() => {
          if (!disabled) playSfx("hover");
        }}
        onClick={() => {
          if (disabled) return;
          onPick(move);
        }}
        style={{ rotateX: srx, rotateY: sry, transformStyle: "preserve-3d" }}
        whileHover={disabled ? undefined : { y: -6 }}
        whileTap={disabled ? undefined : { scale: 0.96 }}
        className={`group relative flex h-[164px] w-full flex-col items-center justify-between overflow-hidden rounded-2xl border px-2 pb-3 pt-2.5 outline-none transition-[border-color,box-shadow] duration-200 focus-visible:ring-2 sm:h-[196px] sm:px-3 sm:pb-4 sm:pt-3 ${theme.card} ${theme.ring} disabled:cursor-not-allowed disabled:opacity-40`}
      >
        {/* hover / focus glow */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-focus-visible:opacity-100"
          style={{ background: theme.glow }}
        />
        <span className="pointer-events-none absolute inset-x-5 top-0 h-px bg-gradient-to-r from-transparent via-white/50 to-transparent opacity-40 transition-opacity duration-300 group-hover:opacity-100" />

        <span className="relative flex w-full items-center justify-between">
          <span className="font-mono text-[10px] font-semibold tracking-[0.2em] text-zinc-500">
            {theme.index}
          </span>
          <span
            className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold tracking-[0.14em] ${theme.chip}`}
          >
            KEY {theme.index.slice(1)}
          </span>
        </span>

        <span
          className={`relative transition-transform duration-300 ease-out group-hover:scale-110 ${theme.text}`}
          style={{ transform: "translateZ(36px)" }}
        >
          <RpsVector move={move} className="h-[74px] w-[74px] drop-shadow-[0_0_14px_rgba(255,255,255,0.12)] sm:h-[92px] sm:w-[92px]" />
        </span>

        <span className="relative flex flex-col items-center gap-0.5">
          <span className="font-display text-lg font-bold tracking-[0.2em] text-white sm:text-xl">
            {move}
          </span>
          <span className="hidden font-mono text-[9px] uppercase tracking-[0.16em] text-zinc-500 sm:block">
            {theme.blurb}
          </span>
        </span>
      </motion.button>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Duel card (3D flip)                                                        */
/* ────────────────────────────────────────────────────────────────────────── */

const OUTCOME_CARD: Record<CardOutcome, string> = {
  neutral: "border-white/15 bg-gradient-to-b from-[#1c1c22] to-[#101013]",
  win: "border-emerald-400/80 bg-gradient-to-b from-emerald-500/[0.22] to-[#0b1713] shadow-[0_0_60px_-8px_rgba(16,185,129,0.65),inset_0_1px_0_rgba(255,255,255,0.18)]",
  lose: "border-white/10 bg-gradient-to-b from-[#18181b] to-[#0c0c0e] opacity-55 grayscale",
  draw: "border-yellow-300/80 bg-gradient-to-b from-yellow-300/[0.2] to-[#17150a] shadow-[0_0_60px_-8px_rgba(253,224,71,0.6),inset_0_1px_0_rgba(255,255,255,0.18)]",
  void: "border-amber-400/50 bg-gradient-to-b from-amber-500/[0.12] to-[#14110c] opacity-80",
};

const OUTCOME_LABEL: Record<CardOutcome, string> = {
  neutral: "",
  win: "ROUND WINNER",
  lose: "ELIMINATED",
  draw: "STALEMATE",
  void: "NO CONTEST",
};

function DuelCard({
  side,
  move,
  revealed,
  outcome,
  windup = false,
  floatDelay = 0,
}: {
  side: ArenaSide;
  move: string | null;
  revealed: boolean;
  outcome: CardOutcome;
  windup?: boolean;
  floatDelay?: number;
}) {
  const fromLeft = side === "host";
  const knownMove = move !== null && isRpsMove(move) ? move : null;
  const accent = move ? (WEAPON_BY_NAME[move]?.accent ?? "text-zinc-200") : "text-zinc-500";

  return (
    <motion.div
      className={`relative ${windup ? "rps-windup" : ""}`}
      initial={{ opacity: 0, x: fromLeft ? -72 : 72, scale: 0.86, rotate: fromLeft ? -6 : 6 }}
      animate={{
        opacity: 1,
        x: outcome === "win" ? (fromLeft ? 8 : -8) : outcome === "lose" ? (fromLeft ? -6 : 6) : 0,
        scale: outcome === "win" ? 1.08 : outcome === "lose" ? 0.91 : 1,
        rotate: 0,
      }}
      transition={{ type: "spring", stiffness: 230, damping: 20, delay: floatDelay }}
    >
      {/* winner beam */}
      <AnimatePresence>
        {outcome === "win" ? (
          <motion.span
            key="beam"
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-1/2 -z-10 h-[280px] w-[150px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(16,185,129,0.5),rgba(16,185,129,0.12)_45%,transparent_72%)] blur-xl"
            initial={{ opacity: 0, scaleY: 0.3 }}
            animate={{ opacity: [0, 1, 0.65], scaleY: [0.3, 1.1, 1] }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.55, ease: "easeOut" }}
          />
        ) : null}
        {outcome === "draw" ? (
          <motion.span
            key="beam-draw"
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-1/2 -z-10 h-[260px] w-[150px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(253,224,71,0.45),transparent_70%)] blur-xl"
            initial={{ opacity: 0 }}
            animate={{ opacity: [0, 1, 0.5] }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.5 }}
          />
        ) : null}
      </AnimatePresence>

      <div className="duel-scene h-[168px] w-[124px] sm:h-[204px] sm:w-[150px]">
        <motion.div
          className="duel-card-3d"
          initial={false}
          animate={{ rotateY: revealed ? 180 : 0 }}
          transition={{ type: "spring", stiffness: 170, damping: 19, mass: 0.9 }}
        >
          {/* back (face-down) */}
          <div className="duel-face border border-white/12 bg-[linear-gradient(145deg,#1b1b21_0%,#111114_48%,#191920_100%)] shadow-[0_24px_50px_-24px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(255,255,255,0.08)]">
            <span
              aria-hidden="true"
              className="absolute inset-0 opacity-[0.22]"
              style={{
                backgroundImage:
                  "repeating-linear-gradient(45deg, rgba(255,255,255,0.11) 0 1px, transparent 1px 9px), repeating-linear-gradient(-45deg, rgba(255,255,255,0.07) 0 1px, transparent 1px 9px)",
              }}
            />
            <span className="absolute inset-[7px] rounded-[0.8rem] border border-white/10" />
            <span className="absolute inset-[11px] rounded-[0.65rem] border border-amber-400/25" />
            <svg viewBox="0 0 40 40" className="relative h-14 w-14 sm:h-16 sm:w-16" fill="none" aria-hidden="true">
              <path d="M20 3.5 36.5 20 20 36.5 3.5 20 20 3.5Z" stroke="#F59E0B" strokeOpacity="0.85" strokeWidth="1.6" />
              <path d="M20 10.5 29.5 20 20 29.5 10.5 20 20 10.5Z" fill="#F59E0B" fillOpacity="0.18" stroke="#FDE68A" strokeOpacity="0.8" strokeWidth="1.3" />
              <circle cx="20" cy="20" r="2.4" fill="#FDE68A" />
            </svg>
            <span className="absolute bottom-3 font-mono text-[8px] font-semibold uppercase tracking-[0.32em] text-zinc-500">
              Sealed
            </span>
          </div>

          {/* front (revealed weapon) */}
          <div
            className={`duel-face duel-face-front border transition-[filter,opacity,background,border-color,box-shadow] duration-500 ${OUTCOME_CARD[outcome]}`}
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-white/[0.07] to-transparent"
            />
            {knownMove ? (
              <>
                <span className={`relative ${outcome === "win" ? "text-emerald-200" : outcome === "draw" ? "text-yellow-200" : accent}`}>
                  <RpsVector move={knownMove} className="h-[86px] w-[86px] sm:h-[104px] sm:w-[104px]" />
                </span>
                <span className="relative mt-1.5 font-display text-base font-bold tracking-[0.2em] text-white sm:text-lg">
                  {knownMove}
                </span>
              </>
            ) : (
              <>
                <span className="relative flex h-[86px] w-[86px] items-center justify-center sm:h-[104px] sm:w-[104px]">
                  <svg viewBox="0 0 64 64" className="h-14 w-14 text-amber-300/80" fill="none" aria-hidden="true">
                    <circle cx="32" cy="32" r="24" stroke="currentColor" strokeWidth="2.4" strokeDasharray="5 6" />
                    <path d="M21 21 43 43M43 21 21 43" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
                  </svg>
                </span>
                <span className="relative mt-1.5 font-display text-sm font-bold tracking-[0.16em] text-amber-200">
                  NO MOVE
                </span>
              </>
            )}
            <span
              className={`absolute bottom-2.5 font-mono text-[8px] font-bold uppercase tracking-[0.22em] sm:text-[9px] ${
                outcome === "win"
                  ? "text-emerald-300"
                  : outcome === "lose"
                    ? "text-zinc-400"
                    : outcome === "draw"
                      ? "text-yellow-300"
                      : outcome === "void"
                        ? "text-amber-300"
                        : "text-zinc-500"
              }`}
            >
              {OUTCOME_LABEL[outcome] || (side === "host" ? "Host reveal" : "Opponent reveal")}
            </span>
          </div>
        </motion.div>
      </div>
    </motion.div>
  );
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  Locked shield                                                              */
/* ────────────────────────────────────────────────────────────────────────── */

function LockedShield({
  move,
  opponentLocked,
  notice,
}: {
  move: string | null;
  opponentLocked: boolean;
  notice?: string | null;
}) {
  return (
    <motion.div
      key="shield"
      initial={{ opacity: 0, scale: 0.88, y: 14 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.94, y: -8 }}
      transition={{ type: "spring", stiffness: 300, damping: 22 }}
      className="relative flex w-full max-w-md flex-col items-center"
    >
      {/* pulsing seal rings */}
      <div className="relative flex h-[168px] w-[168px] items-center justify-center sm:h-[188px] sm:w-[188px]">
        <motion.span
          aria-hidden="true"
          className="absolute inset-0 rounded-full border border-emerald-400/35"
          animate={{ scale: [0.86, 1.12, 0.86], opacity: [0.7, 0.1, 0.7] }}
          transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
        />
        <motion.span
          aria-hidden="true"
          className="absolute inset-3 rounded-full border border-emerald-400/20"
          animate={{ scale: [1.02, 0.9, 1.02], opacity: [0.3, 0.8, 0.3] }}
          transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
        />
        <span
          aria-hidden="true"
          className="absolute inset-5 rounded-full bg-[radial-gradient(circle_at_50%_38%,rgba(16,185,129,0.34),rgba(16,185,129,0.05)_58%,transparent_74%)] blur-md"
        />
        <div className="clip-hex relative flex h-[118px] w-[118px] items-center justify-center border border-emerald-400/50 bg-[linear-gradient(160deg,rgba(16,185,129,0.22),rgba(10,10,11,0.9))] shadow-[0_0_50px_-6px_rgba(16,185,129,0.55),inset_0_1px_0_rgba(255,255,255,0.16)] sm:h-[132px] sm:w-[132px]">
          <span className="pointer-events-none absolute inset-0 overflow-hidden">
            <span className="shield-scan absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-transparent via-emerald-300/25 to-transparent" />
          </span>
          <ShieldLockIcon className="relative h-12 w-12 text-emerald-200 drop-shadow-[0_0_10px_rgba(16,185,129,0.8)] sm:h-14 sm:w-14" />
        </div>
      </div>

      <div className="glass-inset -mt-2 flex items-center gap-3 rounded-2xl px-5 py-2.5">
        <span className="hud-label">Sealed move</span>
        <span className="font-display text-xl font-bold tracking-[0.22em] text-emerald-200">
          {move ?? "—"}
        </span>
        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-400/30 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9px] font-bold tracking-[0.14em] text-emerald-300">
          <ShieldLockIcon className="h-3 w-3" />
          LOCKED
        </span>
      </div>

      <p className="mt-3 min-h-[1.25rem] text-center font-mono text-[10px] uppercase tracking-[0.18em] text-zinc-500">
        {notice ??
          (opponentLocked
            ? "Opponent sealed — both hashes locked"
            : "Waiting for opponent to seal their move")}
        {!opponentLocked && !notice ? (
          <span className="ml-1 inline-flex gap-0.5 align-middle">
            <span className="h-1 w-1 animate-pulse rounded-full bg-amber-400" />
            <span className="h-1 w-1 animate-pulse rounded-full bg-amber-400 [animation-delay:160ms]" />
            <span className="h-1 w-1 animate-pulse rounded-full bg-amber-400 [animation-delay:320ms]" />
          </span>
        ) : null}
      </p>
    </motion.div>
  );
}

/* ────────────────────────────────────────────────────────────────────────── */
/*  RpsDuel                                                                    */
/* ────────────────────────────────────────────────────────────────────────── */

export default function RpsDuel({
  localSide,
  localLocked,
  opponentLocked,
  localMove,
  roundResult,
  phase,
  disabled = false,
  lockNotice,
  spectator = false,
  onLock,
  onRevealComplete,
}: RpsDuelProps) {
  const reduceMotion = useReducedMotion();
  const reduceRef = useRef(false);
  reduceRef.current = !!reduceMotion;

  const localSideRef = useRef(localSide);
  localSideRef.current = localSide;
  const spectatorRef = useRef(spectator);
  spectatorRef.current = spectator;
  const revealRef = useRef(onRevealComplete);
  revealRef.current = onRevealComplete;
  const completedKeyRef = useRef<string | null>(null);

  const [step, setStep] = useState<DuelStep>("idle");
  const [beat, setBeat] = useState(3);

  const resultKey = roundResult
    ? `${roundResult.roundNumber}:${roundResult.hostMove ?? "-"}:${roundResult.opponentMove ?? "-"}:${roundResult.winner}:${roundResult.reason ?? ""}`
    : null;

  // Escape key isn't needed; hotkeys 1/2/3 lock the matching weapon while the picker is up.
  const pickerActive = step === "idle" && !localLocked && !resultKey && !disabled;
  const pickerRef = useRef(pickerActive);
  pickerRef.current = pickerActive;
  const onLockRef = useRef(onLock);
  onLockRef.current = onLock;

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!pickerRef.current) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) return;
      const map: Record<string, RpsMove> = { "1": "ROCK", "2": "PAPER", "3": "SCISSORS" };
      const move = map[event.key];
      if (!move) return;
      event.preventDefault();
      onLockRef.current(move);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!resultKey || !roundResult) {
      setStep("idle");
      setBeat(3);
      return;
    }
    // Effect re-runs only when the round result identity changes (or on a strict-mode remount).
    const speed = reduceRef.current ? 0.38 : 1;
    const at = (ms: number) => Math.round(ms * speed);
    const timers: number[] = [];
    const later = (fn: () => void, ms: number) => {
      timers.push(window.setTimeout(fn, ms));
    };

    const result = roundResult;
    const winner = result.winner;
    const neutral = winner === "draw" || winner === "void";
    const localWon = !spectatorRef.current && result.winnerSide === localSideRef.current;

    setBeat(3);
    setStep("countdown");
    playSfx("tick");

    later(() => {
      setBeat(2);
      playSfx("tick");
    }, at(400));
    later(() => {
      setBeat(1);
      playSfx("tick");
    }, at(800));

    later(() => {
      setStep("reveal");
      playSfx("whoosh");
      playSfx(neutral ? "clash" : "impact");
      const colors =
        winner === "draw"
          ? [FX_COLORS.electric, FX_COLORS.amberBright, FX_COLORS.white]
          : winner === "void"
            ? [FX_COLORS.amber, FX_COLORS.amberBright, FX_COLORS.white]
            : [FX_COLORS.emerald, FX_COLORS.emeraldBright, FX_COLORS.white];
      emitFx(
        {
          type: "burst",
          x: 50,
          y: 44,
          count: neutral ? 36 : 56,
          colors,
          speed: 440,
          gravity: 760,
          life: 1.0,
        },
        {
          type: "ring",
          x: 50,
          y: 44,
          color: colors[0],
          maxRadius: 190,
          duration: 0.72,
          lineWidth: 2.6,
          flatten: 0.62,
        },
      );
    }, at(1200));

    later(() => {
      setStep("verdict");
      if (!neutral) {
        playSfx(localWon ? "victory" : "defeat");
        const loserIsHost = result.winnerSide === "opponent";
        later(() => playSfx("shatter"), 40);
        emitFx({
          type: "burst",
          x: loserIsHost ? 24 : 76,
          y: 46,
          count: 42,
          colors: [FX_COLORS.steel, FX_COLORS.silver, "#52525b", "#ffffff"],
          shape: "shard",
          speed: 390,
          gravity: 960,
          life: 1.15,
          angle: loserIsHost ? 180 : 0,
          spread: 170,
        });
        emitFx({
          type: "ring",
          x: loserIsHost ? 76 : 24,
          y: 46,
          color: FX_COLORS.emeraldBright,
          maxRadius: 118,
          duration: 0.8,
          lineWidth: 2.2,
        });
      }
    }, at(1680));

    later(() => {
      if (completedKeyRef.current === resultKey) return;
      completedKeyRef.current = resultKey;
      revealRef.current?.();
    }, at(3080));

    return () => {
      for (const timer of timers) window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resultKey]);

  const duelActive = step !== "idle" && roundResult !== null;

  const outcomeOf = (side: ArenaSide): CardOutcome => {
    if (!roundResult || step !== "verdict") return "neutral";
    if (roundResult.winner === "draw") return "draw";
    if (roundResult.winner === "void") return "void";
    return roundResult.winnerSide === side ? "win" : "lose";
  };

  const verdict = (() => {
    if (!roundResult || step !== "verdict") return null;
    const w = roundResult.winner;
    if (w === "draw") {
      return { title: "DRAW", sub: describeClash(roundResult), tone: "text-yellow-200", border: "border-yellow-300/45 bg-yellow-300/[0.08]" };
    }
    if (w === "void") {
      return { title: "VOID", sub: describeClash(roundResult), tone: "text-amber-200", border: "border-amber-400/40 bg-amber-400/[0.08]" };
    }
    const localWon = !spectator && roundResult.winnerSide === localSide;
    const title = spectator
      ? roundResult.winnerSide === "host"
        ? "HOST TAKES ROUND"
        : "OPPONENT TAKES ROUND"
      : localWon
        ? "ROUND WON"
        : "ROUND LOST";
    return {
      title,
      sub: describeClash(roundResult),
      tone: localWon || spectator ? "text-emerald-200" : "text-rose-200",
      border:
        localWon || spectator
          ? "border-emerald-400/45 bg-emerald-400/[0.08]"
          : "border-rose-400/40 bg-rose-500/[0.08]",
    };
  })();

  const header =
    step === "idle"
      ? localLocked
        ? "Move sealed"
        : "Choose your weapon"
      : step === "countdown"
        ? "Both sealed — stand by"
        : step === "reveal"
          ? "Reveal"
          : "";

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden px-4 pb-3 pt-1 sm:px-8">
      {/* ambient stage light */}
      <div className="pointer-events-none absolute left-1/2 top-[42%] h-[340px] w-[520px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(ellipse,rgba(16,185,129,0.075),transparent_66%)] blur-2xl" />
      <div className="pointer-events-none absolute -left-10 top-1/3 h-44 w-44 rounded-full bg-amber-500/[0.05] blur-3xl" />
      <div className="pointer-events-none absolute -right-10 top-1/3 h-44 w-44 rounded-full bg-sky-500/[0.05] blur-3xl" />

      {/* ── header / verdict banner ─────────────────────────────────────── */}
      <div className="relative z-20 flex min-h-[64px] shrink-0 items-center justify-center">
        <AnimatePresence mode="wait" initial={false}>
          {duelActive && verdict ? (
            <motion.div
              key="verdict"
              initial={{ opacity: 0, y: 12, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.96 }}
              transition={{ type: "spring", stiffness: 320, damping: 22 }}
              className={`flex flex-col items-center rounded-2xl border px-5 py-2 text-center backdrop-blur-md ${verdict.border}`}
            >
              <span className={`font-display text-2xl font-bold leading-none tracking-[0.18em] sm:text-3xl ${verdict.tone}`}>
                {verdict.title}
              </span>
              <span className="mt-1 font-mono text-[10px] uppercase tracking-[0.16em] text-zinc-400">
                {verdict.sub}
              </span>
            </motion.div>
          ) : (
            <motion.p
              key={header}
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              transition={{ duration: 0.2 }}
              className="text-center"
            >
              <span className="block font-display text-lg font-semibold tracking-[0.06em] text-zinc-100 sm:text-xl">
                {header}
              </span>
              {step === "idle" && !localLocked ? (
                <span className="mt-0.5 block font-mono text-[10px] uppercase tracking-[0.18em] text-zinc-500">
                  Pick a card or press 1 · 2 · 3 — only its hash leaves this browser
                </span>
              ) : null}
            </motion.p>
          )}
        </AnimatePresence>
      </div>

      {/* ── main zone ───────────────────────────────────────────────────── */}
      <div className="relative z-10 flex min-h-0 flex-1 items-center justify-center">
        <AnimatePresence mode="wait" initial={false}>
          {duelActive && roundResult ? (
            <motion.div
              key="duel"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="flex w-full items-center justify-center gap-3 sm:gap-10"
            >
              <DuelCard
                side="host"
                move={roundResult.hostMove}
                revealed={step === "reveal" || step === "verdict"}
                outcome={outcomeOf("host")}
                windup={step === "countdown"}
              />

              {/* centre: countdown beat, then clash mark */}
              <div className="flex w-14 shrink-0 items-center justify-center sm:w-24">
                <AnimatePresence mode="wait" initial={false}>
                  {step === "countdown" ? (
                    <motion.span
                      key={`beat-${beat}`}
                      initial={{ opacity: 0, scale: 1.9, filter: "blur(8px)" }}
                      animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
                      exit={{ opacity: 0, scale: 0.5, filter: "blur(6px)" }}
                      transition={{ duration: 0.24, ease: "easeOut" }}
                      className="font-display text-6xl font-bold tabular-nums text-white drop-shadow-[0_0_24px_rgba(16,185,129,0.65)] sm:text-8xl"
                    >
                      {beat}
                    </motion.span>
                  ) : (
                    <motion.span
                      key="clash"
                      initial={{ opacity: 0, scale: 0.4, rotate: -30 }}
                      animate={{ opacity: 1, scale: 1, rotate: 0 }}
                      exit={{ opacity: 0, scale: 0.6 }}
                      transition={{ type: "spring", stiffness: 420, damping: 16 }}
                      className={`font-display text-2xl font-black italic tracking-tighter sm:text-4xl ${
                        roundResult.winner === "draw"
                          ? "text-yellow-300 drop-shadow-[0_0_18px_rgba(253,224,71,0.8)]"
                          : roundResult.winner === "void"
                            ? "text-amber-300"
                            : "text-emerald-300 drop-shadow-[0_0_18px_rgba(16,185,129,0.8)]"
                      }`}
                    >
                      VS
                    </motion.span>
                  )}
                </AnimatePresence>
              </div>

              <DuelCard
                side="opponent"
                move={roundResult.opponentMove}
                revealed={step === "reveal" || step === "verdict"}
                outcome={outcomeOf("opponent")}
                windup={step === "countdown"}
                floatDelay={0.04}
              />
            </motion.div>
          ) : localLocked ? (
            <LockedShield key="locked" move={localMove} opponentLocked={opponentLocked} notice={lockNotice} />
          ) : (
            <motion.div
              key="picker"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10, scale: 0.97 }}
              transition={{ duration: 0.22, ease: "easeOut" }}
              className="grid w-full max-w-2xl grid-cols-3 gap-2.5 sm:gap-4"
            >
              {RPS_MOVES.map((move) => (
                <WeaponCard key={move} move={move} disabled={disabled || phase === "match-complete"} onPick={onLock} />
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* clash flash */}
      <AnimatePresence>
        {step === "verdict" && roundResult && (roundResult.winner === "draw" || roundResult.winner === "void") ? (
          <motion.div
            key={`flash-${resultKey}`}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-30"
            style={{
              background:
                roundResult.winner === "draw"
                  ? "radial-gradient(circle at 50% 46%, rgba(253,224,71,0.55), rgba(245,158,11,0.16) 38%, transparent 68%)"
                  : "radial-gradient(circle at 50% 46%, rgba(245,158,11,0.36), transparent 64%)",
            }}
            initial={{ opacity: 0 }}
            animate={{ opacity: [0, 1, 0.35, 0] }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.7, times: [0, 0.12, 0.4, 1], ease: "easeOut" }}
          />
        ) : null}
      </AnimatePresence>

      {/* footer hint */}
      <p className="relative z-10 mt-1 min-h-[16px] shrink-0 text-center font-mono text-[10px] uppercase tracking-[0.16em] text-zinc-600">
        {step === "countdown"
          ? "Moves are locked — revealing simultaneously"
          : step === "reveal"
            ? "Cards flipping…"
            : step === "verdict"
              ? roundResult?.matchOver
                ? "Match complete — settling pot"
                : "Next round inbound"
              : localLocked
                ? "Your move stays hidden until the simultaneous reveal"
                : "Standard rules · equal moves draw · first to the target wins the pot"}
      </p>
    </div>
  );
}
