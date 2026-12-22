"use client";

import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { playSfx } from "@/lib/arena/audio";
import { emitFx, FX_COLORS } from "@/lib/arena/fx";
import {
  roundsToWin,
  type ArenaMatchState,
  type ArenaPlayerInfo,
  type ArenaRevealedMoves,
  type ArenaRoundResult,
  type ArenaSide,
} from "@/lib/arena/types";
import { getGameDef } from "@/lib/games";
import { formatUsd } from "@/lib/money";
import { copyTextToClipboard } from "@/lib/share";
import ActionBar, { type ActionBarAction } from "./ActionBar";
import ArenaEngagementBar, { type RoundHistoryEntry } from "./ArenaEngagementBar";
import CoinFlipStage from "./CoinFlipStage";
import FxCanvas from "./FxCanvas";
import PartyDuelStage from "./PartyDuelStage";
import ProvablyFairDrawer, { type ProvablyFairDrawerProps } from "./ProvablyFairDrawer";
import RpsDuel from "./RpsDuel";
import { BoltIcon, BotIcon, BrandMark, CheckIcon, ShareIcon, ShieldCheckIcon, TrophyIcon } from "./icons";

export type ArenaContainerProps = {
  match: ArenaMatchState;
  host: ArenaPlayerInfo;
  opponent: ArenaPlayerInfo;
  /** Which seat the local browser controls. Spectators can pass "host". */
  localSide: ArenaSide;
  spectator?: boolean;
  localLocked: boolean;
  opponentLocked: boolean;
  localMove: string | null;
  revealedMoves?: ArenaRevealedMoves | null;
  roundResult: ArenaRoundResult | null;
  /** Milliseconds on the active deadline, or null when no clock is running. */
  timeRemaining: number | null;
  timeTotal?: number;
  timerLabel?: string | null;
  hint?: string | null;
  lockNotice?: string | null;
  disabled?: boolean;
  onCommitMove: (move: string) => void;
  onRevealComplete?: () => void;
  /** Contextual CTA shown in the action bar (e.g. "Reveal ROCK"). */
  primaryAction?: ActionBarAction | null;
  secondaryActions?: ActionBarAction[];
  demo: boolean;
  onDemoChange?: (next: boolean) => void;
  topControls?: ReactNode;
  fairness?: ProvablyFairDrawerProps | null;
  rematchAction?: { label: string; onClick: () => void; busy?: boolean; disabled?: boolean } | null;
  verifyHref?: string | null;
  referralCode?: string | null;
  exitAction?: { label: string; onClick: () => void } | null;
  /** Optional inline notice rendered between the stage and the action bar. */
  notice?: { tone: "error" | "warn" | "info"; text: string } | null;
  /** Optional strip rendered between the top bar and the arena frame (demo controls). */
  preArena?: ReactNode;
  title?: string;
  subtitle?: string | null;
  /** Extra sections rendered beneath the arena (live feed, history, etc.). */
  children?: ReactNode;
};

const FORFEIT_REASONS = new Set(["FORFEIT", "NO_COMMIT", "NO_REVEAL"]);
const GHOST_LINK =
  "inline-flex h-11 items-center justify-center rounded-xl border border-white/12 bg-white/[0.04] px-4 font-display text-sm font-bold text-zinc-200 transition hover:border-white/25 hover:bg-white/[0.08] hover:text-white";

function toBig(value: string | null | undefined): bigint {
  if (!value) return 0n;
  try {
    return BigInt(value);
  } catch {
    return 0n;
  }
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean).slice(0, 2);
  const text = parts.map((part) => part[0]?.toUpperCase() ?? "").join("");
  return text || "?";
}

/* ────────────────────────────────────────────────────────────────────────── */

function PlayerHud({
  player,
  side,
  score,
  pips,
  local,
  won,
  finished,
}: {
  player: ArenaPlayerInfo;
  side: ArenaSide;
  score: number;
  pips: number;
  local: boolean;
  won: boolean;
  finished: boolean;
}) {
  const right = side === "opponent";
  return (
    <div
      className={`relative flex min-w-0 items-center gap-2 rounded-2xl border px-2 py-2 transition-[border-color,background-color,box-shadow] duration-500 sm:gap-3 sm:px-3.5 sm:py-2.5 ${
        right ? "flex-row-reverse text-right" : "text-left"
      } ${
        won
          ? "border-emerald-400/70 bg-emerald-500/[0.10] shadow-[0_0_46px_-12px_rgba(16,185,129,0.75)]"
          : local
            ? "border-emerald-400/25 bg-emerald-500/[0.045]"
            : "border-white/[0.07] bg-white/[0.025]"
      }`}
    >
      <div
        className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border font-display text-sm font-bold sm:h-11 sm:w-11 ${
          player.isBot
            ? "border-amber-400/35 bg-amber-400/10 text-amber-200"
            : local
              ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-200"
              : "border-white/12 bg-white/[0.05] text-zinc-200"
        }`}
      >
        {player.isBot ? <BotIcon className="h-5 w-5" /> : <span>{initialsOf(player.name)}</span>}
        <span
          aria-hidden="true"
          className={`absolute -bottom-0.5 h-2 w-2 rounded-full border-2 border-[#0e0e11] ${
            local ? "bg-emerald-400" : "bg-zinc-500"
          } ${right ? "-left-0.5" : "-right-0.5"}`}
        />
      </div>

      <div className="min-w-0 flex-1">
        <div className={`flex items-center gap-1.5 ${right ? "flex-row-reverse" : ""}`}>
          <span className="truncate font-display text-sm font-semibold text-zinc-100 sm:text-base">
            {player.name}
          </span>
          {local ? (
            <span className="shrink-0 rounded border border-emerald-400/30 bg-emerald-500/15 px-1 py-px font-mono text-[8px] font-bold tracking-[0.12em] text-emerald-300">
              YOU
            </span>
          ) : player.tag ? (
            <span className="shrink-0 rounded border border-white/10 bg-white/[0.04] px-1 py-px font-mono text-[8px] font-bold tracking-[0.12em] text-zinc-400">
              {player.tag}
            </span>
          ) : null}
        </div>
        <div className={`mt-1.5 flex items-center gap-1 ${right ? "flex-row-reverse" : ""}`}>
          {Array.from({ length: Math.max(1, pips) }).map((_, index) => (
            <span
              key={index}
              className={`h-1.5 w-5 rounded-full transition-all duration-500 sm:w-7 ${
                index < score
                  ? "bg-emerald-400 shadow-[0_0_10px_rgba(16,185,129,0.9)]"
                  : finished
                    ? "bg-white/[0.06]"
                    : "bg-white/10"
              }`}
            />
          ))}
        </div>
      </div>

      <div className={`flex shrink-0 flex-col ${right ? "items-start" : "items-end"}`}>
        <span className="relative inline-flex h-8 items-center overflow-hidden sm:h-9">
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={score}
              initial={{ y: 18, opacity: 0, scale: 1.3 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: -18, opacity: 0 }}
              transition={{ type: "spring", stiffness: 420, damping: 24 }}
              className={`mono-tabular text-2xl font-bold leading-none sm:text-3xl ${
                won ? "text-emerald-300" : local ? "text-emerald-100" : "text-zinc-100"
              }`}
            >
              {score}
            </motion.span>
          </AnimatePresence>
        </span>
        <span className="mt-0.5 font-mono text-[8px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
          score
        </span>
      </div>
    </div>
  );
}

function ModeToggle({
  demo,
  onChange,
}: {
  demo: boolean;
  onChange?: (next: boolean) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Play mode"
      className="flex items-center rounded-xl border border-white/10 bg-black/35 p-0.5"
    >
      <button
        type="button"
        aria-pressed={!demo}
        title="Live P2P table backed by escrow, sockets and commit–reveal"
        onClick={() => {
          if (!demo) return;
          playSfx("click");
          onChange?.(false);
        }}
        className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[9px] px-2.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/50 sm:px-3 ${
          !demo
            ? "bg-emerald-500/20 text-emerald-200 shadow-[inset_0_0_0_1px_rgba(16,185,129,0.35)]"
            : "text-zinc-400 hover:text-zinc-200"
        }`}
      >
        <span className={`h-1.5 w-1.5 rounded-full ${!demo ? "bg-emerald-400" : "bg-zinc-600"}`} />
        Live
      </button>
      <button
        type="button"
        aria-pressed={demo}
        title="Local Play vs. Bot demo — no wallet, no backend, real sound and animation"
        onClick={() => {
          if (demo) return;
          playSfx("click");
          onChange?.(true);
        }}
        className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[9px] px-2.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/50 sm:px-3 ${
          demo
            ? "bg-amber-400/20 text-amber-200 shadow-[inset_0_0_0_1px_rgba(245,158,11,0.4)]"
            : "text-zinc-400 hover:text-zinc-200"
        }`}
      >
        <BoltIcon className={`h-3 w-3 ${demo ? "text-amber-300" : "text-zinc-600"}`} />
        Play vs. Bot
      </button>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────── */

export default function ArenaContainer({
  match,
  host,
  opponent,
  localSide,
  spectator = false,
  localLocked,
  opponentLocked,
  localMove,
  roundResult,
  timeRemaining,
  timeTotal = 30_000,
  timerLabel,
  hint,
  lockNotice,
  disabled = false,
  onCommitMove,
  onRevealComplete,
  primaryAction,
  secondaryActions,
  demo,
  onDemoChange,
  topControls,
  fairness,
  rematchAction,
  verifyHref,
  referralCode,
  exitAction,
  notice,
  preArena,
  title,
  subtitle,
  children,
}: ArenaContainerProps) {
  const [completedKey, setCompletedKey] = useState<string | null>(null);
  const [washKey, setWashKey] = useState(0);
  const [shakeKey, setShakeKey] = useState(0);
  const [roundHistory, setRoundHistory] = useState<RoundHistoryEntry[]>([]);
  const [localStreak, setLocalStreak] = useState(0);
  const [deltaCallout, setDeltaCallout] = useState<{ key: string; text: string; tone: "win" | "loss" | "draw" } | null>(null);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const recordedHistoryRef = useRef<Set<string>>(new Set());
  const shareTimerRef = useRef<number | null>(null);

  const gameDef = getGameDef(match.gameType);
  const gameLabel = gameDef.name;
  const target = roundsToWin(match.bestOf);
  const pips = Math.max(1, target);
  const finished = match.phase === "match-complete";
  const voided = finished && (match.endReason === "VOID" || match.winner === null);
  const localWon = finished && !voided && match.winner === localSide;

  const resultKey = roundResult
    ? `${roundResult.roundNumber}:${roundResult.hostMove ?? "-"}:${roundResult.opponentMove ?? "-"}:${roundResult.roundOutcome ?? roundResult.coin ?? "-"}:${roundResult.winner}:${roundResult.reason ?? ""}`
    : null;

  // While a fresh round result is being performed on stage, hide the point it
  // already added to the server/demo score so the pips bump on the reveal.
  const inflight = resultKey !== null && completedKey !== resultKey;
  const isForfeit = roundResult ? FORFEIT_REASONS.has(roundResult.reason ?? "") : false;
  const deltaHost = inflight && !isForfeit && roundResult?.winner === "host" ? 1 : 0;
  const deltaOpp = inflight && !isForfeit && roundResult?.winner === "opponent" ? 1 : 0;
  const shownHost = Math.max(0, match.hostScore - deltaHost);
  const shownOpp = Math.max(0, match.opponentScore - deltaOpp);

  useEffect(() => {
    if (resultKey === null) {
      setCompletedKey(null);
      setWashKey(0);
    }
  }, [resultKey]);

  const handleRevealComplete = useCallback(() => {
    if (resultKey) setCompletedKey(resultKey);
    onRevealComplete?.();
  }, [resultKey, onRevealComplete]);

  // Escalating wash, streak/history tracking, floating delta callout & subtle shake on round resolution.
  useEffect(() => {
    if (!completedKey || !roundResult) return;
    setWashKey((k) => k + 1);

    const wonRound = !spectator && roundResult.winnerSide === localSide;
    const lostRound = !spectator && roundResult.winnerSide !== null && roundResult.winnerSide !== localSide;

    if (wonRound || (!spectator && roundResult.winner === "draw")) {
      setShakeKey((k) => k + 1);
    }

    if (!recordedHistoryRef.current.has(completedKey)) {
      recordedHistoryRef.current.add(completedKey);
      const outcome: RoundHistoryEntry["outcome"] =
        roundResult.winner === "draw"
          ? "D"
          : roundResult.winner === "void"
            ? "V"
            : wonRound
              ? "W"
              : "L";

      const rawLabel =
        roundResult.coin ??
        roundResult.roundOutcome ??
        (localSide === "host" ? roundResult.hostMove : roundResult.opponentMove) ??
        "ROUND";
      const label = String(rawLabel).slice(0, 8);

      setRoundHistory((prev) => [
        ...prev.slice(-11),
        {
          id: completedKey,
          roundNumber: roundResult.roundNumber,
          outcome,
          label,
          multiplier: wonRound ? "+1.9x" : undefined,
        },
      ]);

      if (wonRound) {
        setLocalStreak((s) => s + 1);
      } else if (lostRound) {
        setLocalStreak(0);
      }
    }

    const calloutText =
      roundResult.winner === "draw"
        ? "DRAW"
        : roundResult.winner === "void"
          ? "VOID"
          : wonRound
            ? "WIN! +1.9x"
            : lostRound
              ? "LOST"
              : "SETTLED";
    const calloutTone =
      roundResult.winner === "draw" || roundResult.winner === "void"
        ? "draw"
        : wonRound
          ? "win"
          : "loss";

    setDeltaCallout({ key: completedKey, text: calloutText, tone: calloutTone });
    const t = window.setTimeout(() => {
      setDeltaCallout((curr) => (curr?.key === completedKey ? null : curr));
    }, 1500);
    return () => window.clearTimeout(t);
  }, [completedKey, roundResult, localSide, spectator]);

  const bothLocked = localLocked && opponentLocked;

  // Match-complete fanfare: one confetti volley + victory/defeat motif.
  const completeKey = finished
    ? `${match.winner ?? "void"}:${match.endReason ?? ""}:${match.hostScore}:${match.opponentScore}`
    : null;
  const fanfareRef = useRef<string | null>(null);
  useEffect(() => {
    if (!completeKey || fanfareRef.current === completeKey) return;
    fanfareRef.current = completeKey;
    if (voided) {
      playSfx("clash");
      return;
    }
    if (spectator) return;
    if (localWon) {
      const timer = window.setTimeout(() => {
        playSfx("victory");
        emitFx(
          { type: "confetti", count: 90, x: 50, y: 0 },
          { type: "confetti", count: 40, x: 16, y: 0 },
          { type: "confetti", count: 40, x: 84, y: 0 },
          { type: "ring", x: 50, y: 42, color: FX_COLORS.emeraldBright, maxRadius: 250, duration: 0.95, lineWidth: 2.4 },
        );
      }, 80);
      return () => window.clearTimeout(timer);
    }
    const timer = window.setTimeout(() => playSfx("defeat"), 140);
    return () => window.clearTimeout(timer);
  }, [completeKey, voided, localWon, spectator]);

  /* ── action bar copy ─────────────────────────────────────────────────── */
  let statusLabel: string;
  let statusTone: "emerald" | "amber" | "crimson" | "zinc" = "emerald";
  if (finished) {
    statusLabel = voided ? "Match void" : "Match complete";
    statusTone = voided ? "amber" : "emerald";
  } else if (inflight) {
    statusLabel = `Round ${match.roundNumber} · Showdown`;
    statusTone = "zinc";
  } else if (bothLocked) {
    statusLabel = `Round ${match.roundNumber} · Reveal phase`;
    statusTone = "amber";
  } else if (localLocked) {
    statusLabel = `Round ${match.roundNumber} · Move sealed`;
    statusTone = "amber";
  } else {
    statusLabel = `Round ${match.roundNumber} · Commit phase`;
    statusTone = "emerald";
  }

  let defaultHint: string;
  if (finished) {
    defaultHint = voided
      ? "Both stakes are refunded to the players' wallets."
      : spectator
        ? `${match.winner === "host" ? host.name : opponent.name} takes the pot.`
        : localWon
          ? "Pot paid out to your wallet."
          : "Opponent took the pot this time.";
  } else if (inflight) {
    defaultHint =
      match.gameType === "COINFLIP" ? "The coin is in the air…" : "Revealing both moves…";
  } else if (bothLocked) {
    defaultHint = "Both hashes are locked in — reveals are simultaneous.";
  } else if (localLocked) {
    defaultHint = `Locked. Waiting for ${opponent.name} to seal their move…`;
  } else {
    defaultHint = `Lock in your ${gameDef.actionNoun} before the clock runs out — only the hash leaves your browser.`;
  }
  const hintText = hint ?? defaultHint;

  const timerValue = finished || inflight ? null : timeRemaining;
  const resolvedTimerLabel = finished
    ? "Final"
    : inflight
      ? null
      : (timerLabel ?? (bothLocked ? "Reveal window" : "Commit window"));

  const actions: ActionBarAction[] = [];
  if (finished) {
    if (rematchAction) {
      actions.push({
        label: rematchAction.label,
        onClick: rematchAction.onClick,
        busy: rematchAction.busy,
        disabled: rematchAction.disabled,
        tone: "primary",
      });
    }
    if (exitAction) actions.push({ label: exitAction.label, onClick: exitAction.onClick, tone: "ghost" });
  } else if (primaryAction && !inflight) {
    actions.push(primaryAction);
  }
  if (secondaryActions?.length) actions.push(...secondaryActions);

  /* ── match-complete overlay copy ─────────────────────────────────────── */
  const potBig = toBig(match.potCents);
  const wagerBig = toBig(match.wagerCents);
  const rakeBig = match.rakeCents != null ? toBig(match.rakeCents) : null;
  const payoutBig =
    match.payoutCents != null
      ? toBig(match.payoutCents)
      : rakeBig != null
        ? potBig - rakeBig
        : potBig;

  const handleShareWin = useCallback(async () => {
    if (!verifyHref || typeof window === "undefined") return;
    const url = new URL(verifyHref, window.location.origin);
    const ref =
      referralCode?.trim() || new URLSearchParams(window.location.search).get("ref")?.trim();
    if (ref) {
      url.searchParams.set("ref", ref);
    }
    const shareUrl = url.toString();
    const shareTitle = `Escrow Arena — ${gameLabel} (Provably Fair)`;
    const shareText = voided
      ? `${gameLabel} match settled as void on Escrow Arena.`
      : `${localWon ? "Won" : "Verified"} ${formatUsd(payoutBig)} on ${gameLabel} (Provably Fair):`;

    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ title: shareTitle, text: shareText, url: shareUrl });
        setShareCopied(true);
        if (shareTimerRef.current) window.clearTimeout(shareTimerRef.current);
        shareTimerRef.current = window.setTimeout(() => setShareCopied(false), 2000);
        return;
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
      }
    }

    const copied = await copyTextToClipboard(shareUrl);
    if (copied) {
      setShareCopied(true);
      if (shareTimerRef.current) window.clearTimeout(shareTimerRef.current);
      shareTimerRef.current = window.setTimeout(() => setShareCopied(false), 2000);
    }
  }, [verifyHref, referralCode, gameLabel, voided, localWon, payoutBig]);

  useEffect(() => {
    return () => {
      if (shareTimerRef.current) window.clearTimeout(shareTimerRef.current);
    };
  }, []);

  const overlayTitle = voided
    ? "MATCH VOID"
    : spectator
      ? `${match.winner === "host" ? host.name : opponent.name} WINS`
      : localWon
        ? "VICTORY"
        : "DEFEAT";
  const overlaySubtitle = voided
    ? match.endReason === "MAX_ROUNDS"
      ? "Round cap reached — no majority, both stakes refunded"
      : "No contest — both stakes refunded"
    : match.endReason === "FORFEIT"
      ? "Match conceded on a missed deadline"
      : `Best of ${match.bestOf} · first to ${target} takes the pot`;

  const overlayTone = voided
    ? {
        border: "border-amber-400/40",
        bg: "bg-[linear-gradient(180deg,rgba(38,29,13,0.96),rgba(17,14,10,0.97))]",
        title: "text-amber-200",
        icon: "border-amber-400/40 bg-amber-400/10 text-amber-300",
      }
    : localWon || spectator
      ? {
          border: "border-emerald-400/45",
          bg: "bg-[linear-gradient(180deg,rgba(13,36,28,0.96),rgba(9,16,14,0.97))]",
          title: "text-emerald-200",
          icon: "border-emerald-400/45 bg-emerald-500/15 text-emerald-300",
        }
      : {
          border: "border-rose-500/40",
          bg: "bg-[linear-gradient(180deg,rgba(36,15,18,0.96),rgba(17,10,11,0.97))]",
          title: "text-rose-200",
          icon: "border-rose-500/40 bg-rose-500/10 text-rose-300",
        };

  const timerProgressRatio =
    timerValue !== null && timeTotal > 0 ? Math.max(0, Math.min(1, timerValue / timeTotal)) : null;

  return (
    <div className="arena-viewport mx-auto flex h-[100dvh] max-h-[100dvh] w-full max-w-[1280px] flex-col overflow-hidden px-2.5 pb-2 pt-2 md:h-auto md:max-h-none md:overflow-visible md:px-6 md:pb-10 md:pt-5">
      {/* ── Zone 1: Slim sticky top bar (~48-56px) ──────────────────────── */}
      <div className="mb-2 flex h-12 shrink-0 items-center justify-between gap-2 md:mb-3 md:h-auto">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <Link
            href="/"
            className="touch-target group flex items-center gap-2 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/50"
            title="Back to lobby"
          >
            <BrandMark className="h-8 w-8 transition-transform duration-300 group-hover:rotate-45 sm:h-9 sm:w-9" />
            <span className="font-display text-sm font-bold uppercase tracking-[0.14em] text-zinc-100">
              Wager<span className="text-emerald-400">Arena</span>
            </span>
          </Link>
          <span className="hidden h-6 w-px bg-white/10 md:block" />
          <div className="hidden min-w-0 md:block">
            <p className="truncate font-display text-sm font-semibold text-zinc-200">
              {title ?? gameLabel}
            </p>
            <p className="truncate font-mono text-[9px] uppercase tracking-[0.16em] text-zinc-500">
              {subtitle ?? `${gameLabel} · Best of ${match.bestOf}`}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-1.5 sm:gap-2">
          {preArena || fairness || children ? (
            <button
              type="button"
              onClick={() => {
                playSfx("click");
                setMobileSheetOpen(true);
              }}
              className="touch-target inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-2.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-200 transition hover:border-white/25 hover:text-white md:hidden"
            >
              Setup &amp; Info
            </button>
          ) : null}
          {topControls}
          <ModeToggle demo={demo} onChange={onDemoChange} />
        </div>
      </div>

      {/* ── Responsive workspace: Mobile 100dvh stack, Desktop split rail ─ */}
      <div className={preArena ? "flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[340px_minmax(0,1fr)] lg:items-start lg:gap-4" : "flex min-h-0 flex-1 flex-col"}>
        {preArena ? (
          <aside className="hidden md:block lg:sticky lg:top-4">
            {preArena}
          </aside>
        ) : null}

        <div className="flex min-h-0 flex-1 flex-col md:mx-auto md:w-full md:max-w-[680px] lg:max-w-none">
          {/* ── arena frame ─────────────────────────────────────────────── */}
          <div
            key={`frame-${shakeKey > 0 ? "s" : "0"}`}
            className={`glass-panel flex min-h-0 flex-1 flex-col overflow-hidden rounded-[20px] sm:rounded-[28px] md:flex-none ${
              shakeKey > 0 ? "arena-shake" : ""
            }`}
          >
            {/* HUD */}
            <div className="relative z-20 grid shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-stretch gap-1.5 border-b border-white/[0.06] px-2 pb-2 pt-2 sm:gap-3 sm:px-5 sm:pb-4 sm:pt-4">
              <PlayerHud
                player={host}
                side="host"
                score={shownHost}
                pips={pips}
                local={!spectator && localSide === "host"}
                won={finished && !voided && match.winner === "host"}
                finished={finished}
              />

              {/* escrow pot */}
              <div className="amber-pulse relative flex min-w-[86px] flex-col items-center justify-center rounded-2xl border border-amber-400/35 bg-[linear-gradient(180deg,rgba(245,158,11,0.16),rgba(245,158,11,0.035))] px-2 sm:min-w-[196px] sm:px-5">
                <div className="flex items-center gap-1">
                  <BoltIcon className="h-3 w-3 text-amber-300" />
                  <span className="font-mono text-[8px] font-semibold uppercase tracking-[0.16em] text-amber-300/90 sm:text-[10px]">
                    Pot
                  </span>
                  <BoltIcon className="hidden h-3 w-3 text-amber-300 sm:block" />
                </div>
                <div className="mono-tabular mt-0.5 text-base font-bold leading-tight text-amber-100 sm:text-4xl">
                  {formatUsd(match.potCents)}
                </div>
                <div className="hidden font-mono text-[9px] uppercase tracking-[0.14em] text-amber-200/60 sm:block">
                  {formatUsd(match.wagerCents)} each · first to {target}
                </div>
                <div className="mono-tabular font-mono text-[8px] uppercase tracking-[0.1em] text-amber-200/60 sm:hidden">
                  {formatUsd(match.wagerCents)} ea
                </div>
              </div>

              <PlayerHud
                player={opponent}
                side="opponent"
                score={shownOpp}
                pips={pips}
                local={!spectator && localSide === "opponent"}
                won={finished && !voided && match.winner === "opponent"}
                finished={finished}
              />
            </div>

            {/* Zone 2: History & tension strip + 3px progress bar */}
            <ArenaEngagementBar
              history={roundHistory}
              localStreak={localStreak}
              potLocked={bothLocked && !finished}
              progressRatio={timerProgressRatio}
              progressTone={statusTone}
            />

            {/* demo ribbon (desktop/tablet only so mobile stays 100dvh zero-scroll) */}
            <AnimatePresence>
              {demo && !finished ? (
                <motion.div
                  key="demo-ribbon"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  className="hidden overflow-hidden border-b border-amber-400/10 bg-amber-400/[0.05] md:block"
                >
                  <p className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 px-3 py-1.5 text-center font-mono text-[9px] font-semibold uppercase tracking-[0.16em] text-amber-200/80">
                    <span className="inline-flex items-center gap-1 text-amber-300">
                      <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-amber-400" />
                      Local demo
                    </span>
                    <span className="text-amber-200/40">·</span>
                    <span>No real funds · simulated escrow &amp; seeds</span>
                  </p>
                </motion.div>
              ) : null}
            </AnimatePresence>

            {/* Zone 3: Hero Arena Stage (flex-1 on mobile, 480px on md+) */}
            <div className="relative min-h-0 flex-1 select-none md:h-[480px] md:flex-none">
          {/* dynamic floor glow shift matching outcome */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-32 transition-opacity duration-500"
            style={{
              opacity: completedKey && roundResult ? 0.9 : 0.35,
              background:
                completedKey && roundResult?.winnerSide === localSide
                  ? "radial-gradient(ellipse 75% 90% at 50% 100%, rgba(16,185,129,0.22), transparent 72%)"
                  : completedKey && roundResult?.winnerSide && roundResult.winnerSide !== localSide
                    ? "radial-gradient(ellipse 75% 90% at 50% 100%, rgba(239,68,68,0.18), transparent 72%)"
                    : "radial-gradient(ellipse 75% 90% at 50% 100%, rgba(245,158,11,0.1), transparent 72%)",
            }}
          />

          {/* animated delta callout */}
          <AnimatePresence>
            {deltaCallout && !finished ? (
              <motion.div
                key={deltaCallout.key}
                initial={{ opacity: 0, y: 12, scale: 0.85 }}
                animate={{ opacity: 1, y: -6, scale: 1 }}
                exit={{ opacity: 0, y: -24, scale: 0.95 }}
                transition={{ type: "spring", stiffness: 360, damping: 22 }}
                className="pointer-events-none absolute left-1/2 top-4 z-40 -translate-x-1/2"
              >
                <span
                  className={`mono-tabular inline-flex items-center rounded-full border px-3.5 py-1 font-mono text-xs font-extrabold tracking-[0.18em] shadow-lg backdrop-blur-md ${
                    deltaCallout.tone === "win"
                      ? "border-emerald-300/60 bg-emerald-500/25 text-emerald-100 shadow-[0_0_28px_rgba(16,185,129,0.55)]"
                      : deltaCallout.tone === "loss"
                        ? "border-rose-400/50 bg-rose-500/20 text-rose-200"
                        : "border-amber-300/55 bg-amber-400/20 text-amber-100"
                  }`}
                >
                  {deltaCallout.text}
                </span>
              </motion.div>
            ) : null}
          </AnimatePresence>
          {/* round-resolution wash */}
          <AnimatePresence>
            {washKey > 0 && !finished ? (
              <motion.div
                key={`wash-${washKey}`}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-30"
                style={{
                  background:
                    roundResult?.winner === "host" || roundResult?.winner === "opponent"
                      ? "radial-gradient(ellipse at 50% 46%, rgba(16,185,129,0.16), transparent 62%)"
                      : roundResult?.winner === "draw"
                        ? "radial-gradient(ellipse at 50% 46%, rgba(253,224,71,0.15), transparent 62%)"
                        : "radial-gradient(ellipse at 50% 46%, rgba(245,158,11,0.12), transparent 62%)",
                }}
                initial={{ opacity: 0 }}
                animate={{ opacity: [0, 1, 0] }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.9, ease: "easeOut" }}
              />
            ) : null}
          </AnimatePresence>

          {match.gameType === "COINFLIP" ? (
            <CoinFlipStage
              localSide={localSide}
              localLocked={localLocked}
              opponentLocked={opponentLocked}
              localMove={localMove}
              roundResult={roundResult}
              phase={match.phase}
              onLock={(call) => onCommitMove(call)}
              onRevealComplete={handleRevealComplete}
              disabled={disabled || finished || spectator}
            />
          ) : match.gameType === "RPS" ? (
            <RpsDuel
              localSide={localSide}
              localLocked={localLocked}
              opponentLocked={opponentLocked}
              localMove={localMove}
              roundResult={roundResult}
              phase={match.phase}
              disabled={disabled || finished || spectator}
              lockNotice={lockNotice}
              spectator={spectator}
              onLock={(move) => onCommitMove(move)}
              onRevealComplete={handleRevealComplete}
            />
          ) : (
            <PartyDuelStage
              gameType={match.gameType}
              localSide={localSide}
              localLocked={localLocked}
              opponentLocked={opponentLocked}
              localMove={localMove}
              roundResult={roundResult}
              phase={match.phase}
              disabled={disabled || finished || spectator}
              lockNotice={lockNotice}
              spectator={spectator}
              onLock={(move) => onCommitMove(move)}
              onRevealComplete={handleRevealComplete}
            />
          )}

          <FxCanvas />

          {/* match complete overlay */}
          <AnimatePresence>
            {finished ? (
              <motion.div
                key="match-over"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.3 }}
                className="absolute inset-0 z-50 flex items-center justify-center bg-[radial-gradient(ellipse_at_center,rgba(10,10,11,0.66),rgba(10,10,11,0.9))] px-4 backdrop-blur-[3px]"
              >
                <motion.div
                  initial={{ opacity: 0, y: 22, scale: 0.9 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ type: "spring", stiffness: 260, damping: 21, delay: 0.06 }}
                  className={`relative w-full max-w-md overflow-hidden rounded-3xl border px-5 py-6 text-center shadow-[0_44px_100px_-30px_rgba(0,0,0,0.95)] sm:px-7 ${overlayTone.border} ${overlayTone.bg}`}
                >
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-white/50 to-transparent"
                  />
                  <div
                    className={`mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border ${overlayTone.icon}`}
                  >
                    {voided ? (
                      <ShieldCheckIcon className="h-7 w-7" />
                    ) : localWon || spectator ? (
                      <TrophyIcon className="h-7 w-7" />
                    ) : (
                      <BoltIcon className="h-7 w-7 rotate-180" />
                    )}
                  </div>

                  <p className="hud-label mt-4">
                    {gameLabel} · Best of {match.bestOf} ·{" "}
                    {match.endReason === "FORFEIT" ? "Forfeit" : voided ? "Refunded" : "Final"}
                  </p>
                  <h2
                    className={`mt-1.5 font-display text-3xl font-bold tracking-[0.08em] sm:text-4xl ${overlayTone.title}`}
                  >
                    {overlayTitle}
                  </h2>
                  <p className="mx-auto mt-2 max-w-xs text-sm text-zinc-300">{overlaySubtitle}</p>

                  <div className="mt-4 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 font-mono text-xs text-zinc-400">
                    <span className="max-w-[40%] truncate text-zinc-300">{host.name}</span>
                    <span className="rounded-lg border border-white/10 bg-black/35 px-2.5 py-1 font-mono text-base font-bold tabular-nums text-white">
                      {match.hostScore} – {match.opponentScore}
                    </span>
                    <span className="max-w-[40%] truncate text-zinc-300">{opponent.name}</span>
                  </div>

                  <div className="glass-inset mx-auto mt-4 flex max-w-xs items-center justify-between gap-3 rounded-2xl px-4 py-2.5">
                    {voided ? (
                      <>
                        <span className="hud-label">Stake refunded</span>
                        <span className="mono-tabular text-lg font-bold text-amber-200">
                          +{formatUsd(wagerBig)}
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="hud-label">{localWon ? "You win" : spectator ? "Winner payout" : "Round lost"}</span>
                        <span
                          className={`mono-tabular text-lg font-bold ${
                            localWon || spectator ? "text-emerald-300" : "text-rose-300"
                          }`}
                        >
                          {localWon || spectator
                            ? `+${formatUsd(payoutBig)}`
                            : `−${formatUsd(wagerBig)}`}
                        </span>
                      </>
                    )}
                  </div>
                  <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-500">
                    Pot {formatUsd(potBig)}
                    {rakeBig != null && !voided ? ` · rake ${formatUsd(rakeBig)}` : ""}
                    {!voided ? ` · payout ${formatUsd(payoutBig)}` : ""}
                  </p>

                  {verifyHref ? (
                    <div className="mt-4 flex justify-center">
                      <button
                        type="button"
                        onClick={() => void handleShareWin()}
                        className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-4 font-display text-sm font-bold text-emerald-200 transition hover:border-emerald-300/70 hover:bg-emerald-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/50"
                      >
                        {shareCopied ? (
                          <>
                            <CheckIcon className="h-4 w-4 text-emerald-300" />
                            Copied!
                          </>
                        ) : (
                          <>
                            <ShareIcon className="h-4 w-4" />
                            Share Win
                          </>
                        )}
                      </button>
                    </div>
                  ) : null}
                </motion.div>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>

        {/* inline notice (API / action errors) */}
        {notice ? (
          <div
            role={notice.tone === "error" ? "alert" : "status"}
            className={`relative z-30 border-t px-4 py-2.5 text-xs leading-relaxed sm:px-5 ${
              notice.tone === "error"
                ? "border-rose-500/25 bg-rose-500/[0.09] text-rose-200"
                : notice.tone === "warn"
                  ? "border-amber-400/25 bg-amber-400/[0.07] text-amber-200"
                  : "border-white/[0.06] bg-white/[0.03] text-zinc-300"
            }`}
          >
            {notice.text}
          </div>
        ) : null}

        {/* Zone 4: Bottom thumb-zone control dock */}
        <div className="relative z-30 shrink-0 border-t border-white/[0.06] bg-[#0c0c0f]/90 p-2 sm:p-4">
          <ActionBar
            timeRemaining={timerValue}
            timeTotal={timeTotal}
            timerLabel={resolvedTimerLabel}
            statusLabel={statusLabel}
            statusTone={statusTone}
            hint={hintText}
            actions={actions}
            meta={
              finished && verifyHref ? (
                <Link href={verifyHref} className={GHOST_LINK}>
                  Fairness record
                </Link>
              ) : null
            }
          />
        </div>
      </div>

      {/* provably fair drawer & extra panels (desktop/tablet inline) */}
      <div className="hidden md:block">
        {fairness ? (
          <div className="mt-3">
            <ProvablyFairDrawer {...fairness} />
          </div>
        ) : null}
        {children}
      </div>
        </div>
      </div>

      {/* Mobile slide-up bottom sheet for Setup / Fairness / Feed */}
      <AnimatePresence>
        {mobileSheetOpen ? (
          <motion.div
            key="mobile-sheet-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-end bg-black/75 backdrop-blur-sm md:hidden"
            onClick={() => setMobileSheetOpen(false)}
          >
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", stiffness: 320, damping: 32 }}
              onClick={(e) => e.stopPropagation()}
              className="max-h-[82dvh] w-full overflow-y-auto rounded-t-3xl border-t border-white/15 bg-[#101116] px-4 pb-8 pt-4 shadow-2xl"
            >
              <div className="mb-3 flex items-center justify-between">
                <span className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-zinc-300">
                  Arena Setup &amp; Details
                </span>
                <button
                  type="button"
                  onClick={() => setMobileSheetOpen(false)}
                  className="touch-target rounded-xl border border-white/12 bg-white/[0.05] px-3 font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-zinc-200"
                >
                  Close
                </button>
              </div>
              {preArena}
              {fairness ? (
                <div className="mt-3">
                  <ProvablyFairDrawer {...fairness} />
                </div>
              ) : null}
              {children}
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
