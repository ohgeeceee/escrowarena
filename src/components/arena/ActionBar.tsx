"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, type ReactNode } from "react";
import { playSfx } from "@/lib/arena/audio";
import { SpinnerIcon } from "./icons";

export type ActionBarAction = {
  label: string;
  onClick: () => void;
  busy?: boolean;
  disabled?: boolean;
  tone?: "primary" | "amber" | "ghost" | "danger";
};

export type ActionBarProps = {
  /** Milliseconds left on the active deadline, or null when no clock is running. */
  timeRemaining: number | null;
  /** Full window length in ms used for the ring/bar fill (default 30s). */
  timeTotal?: number;
  timerLabel?: string | null;
  /** Small mono line above the hint, e.g. "ROUND 2 · COMMIT PHASE". */
  statusLabel?: string | null;
  statusTone?: "emerald" | "amber" | "crimson" | "zinc";
  hint?: string | null;
  actions?: ActionBarAction[];
  meta?: ReactNode;
};

const RADIUS = 30;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const TONE: Record<NonNullable<ActionBarAction["tone"]>, string> = {
  primary:
    "border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 text-emerald-950 shadow-[0_12px_34px_-12px_rgba(16,185,129,0.75),inset_0_1px_0_rgba(255,255,255,0.4)] hover:from-emerald-300 hover:to-emerald-500",
  amber:
    "border-amber-300/60 bg-gradient-to-b from-amber-300 to-amber-500 text-amber-950 shadow-[0_12px_34px_-12px_rgba(245,158,11,0.75),inset_0_1px_0_rgba(255,255,255,0.4)] hover:from-amber-200 hover:to-amber-400",
  ghost:
    "border-white/12 bg-white/[0.04] text-zinc-200 hover:border-white/25 hover:bg-white/[0.08] hover:text-white",
  danger:
    "border-rose-400/50 bg-rose-500/10 text-rose-200 hover:border-rose-300/70 hover:bg-rose-500/20",
};

const STATUS_TEXT: Record<NonNullable<ActionBarProps["statusTone"]>, string> = {
  emerald: "text-emerald-300",
  amber: "text-amber-300",
  crimson: "text-rose-300",
  zinc: "text-zinc-400",
};

export default function ActionBar({
  timeRemaining,
  timeTotal = 30_000,
  timerLabel,
  statusLabel,
  statusTone = "emerald",
  hint,
  actions = [],
  meta,
}: ActionBarProps) {
  const hasTimer = timeRemaining !== null;
  const remaining = hasTimer ? Math.max(0, timeRemaining) : 0;
  const ratio = hasTimer ? Math.max(0, Math.min(1, remaining / Math.max(1, timeTotal))) : 0;
  const seconds = hasTimer ? Math.ceil(remaining / 1000) : null;
  const urgent = hasTimer && remaining > 0 && remaining <= 5_000;
  const expired = hasTimer && remaining <= 0;

  const tone = !hasTimer
    ? { ring: "#52525b", text: "text-zinc-500", glow: "transparent" }
    : expired
      ? { ring: "#ef4444", text: "text-rose-300", glow: "rgba(239,68,68,0.35)" }
      : ratio > 0.5
        ? { ring: "#10b981", text: "text-emerald-300", glow: "rgba(16,185,129,0.35)" }
        : ratio > 0.2
          ? { ring: "#f59e0b", text: "text-amber-300", glow: "rgba(245,158,11,0.35)" }
          : { ring: "#ef4444", text: "text-rose-300", glow: "rgba(239,68,68,0.4)" };

  // Countdown ticks: one ping per elapsed second during the final five seconds.
  const lastTickSecond = useRef<number | null>(null);
  useEffect(() => {
    if (seconds === null || remaining <= 0) {
      if (seconds !== null && remaining <= 0) lastTickSecond.current = 0;
      if (seconds === null) lastTickSecond.current = null;
      return;
    }
    if (seconds > 5) {
      lastTickSecond.current = null;
      return;
    }
    if (lastTickSecond.current === seconds) return;
    lastTickSecond.current = seconds;
    playSfx("tick");
  }, [seconds, remaining]);

  return (
    <div className="glass-panel arena-touch relative overflow-hidden rounded-2xl px-3 py-2.5 sm:px-5 sm:py-3.5">
      {/* progress hairline across the top edge */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-white/[0.04]">
        <div
          className="h-full transition-[width,background-color] duration-200 ease-linear"
          style={{
            width: `${hasTimer ? ratio * 100 : 0}%`,
            backgroundColor: tone.ring,
            boxShadow: hasTimer ? `0 0 12px ${tone.ring}` : "none",
          }}
        />
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-5">
        {/* ── radial timer + fixed-height status/hint (mobile) ───────────── */}
        <div className="flex shrink-0 items-center gap-3">
          <div
            className={`relative h-12 w-12 shrink-0 sm:h-[68px] sm:w-[68px] ${urgent ? "animate-pulse" : ""}`}
            style={{ filter: hasTimer ? `drop-shadow(0 0 10px ${tone.glow})` : undefined }}
          >
            <svg viewBox="0 0 72 72" className="h-full w-full -rotate-90" aria-hidden="true">
              <circle cx="36" cy="36" r={RADIUS} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="5" />
              <circle
                cx="36"
                cy="36"
                r={RADIUS}
                fill="none"
                stroke={tone.ring}
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray={CIRCUMFERENCE}
                strokeDashoffset={CIRCUMFERENCE * (1 - (hasTimer ? ratio : 0))}
                style={{ transition: "stroke-dashoffset 220ms linear, stroke 300ms ease" }}
              />
              {/* inner tick marks */}
              {[0, 90, 180, 270].map((deg) => (
                <line
                  key={deg}
                  x1="36"
                  y1="6.5"
                  x2="36"
                  y2="10"
                  stroke="rgba(255,255,255,0.22)"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  transform={`rotate(${deg} 36 36)`}
                />
              ))}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className={`mono-tabular text-base font-semibold leading-none sm:text-xl ${tone.text}`}>
                {seconds === null ? "∞" : expired ? "0" : seconds}
              </span>
              <span className="mt-0.5 font-mono text-[6px] font-semibold uppercase tracking-[0.18em] text-zinc-500 sm:text-[7px]">
                {seconds === null ? "open" : "sec"}
              </span>
            </div>
          </div>

          <div className="min-w-0 flex-1 sm:hidden">
            <p className={`h-4 truncate font-mono text-[10px] font-semibold uppercase tracking-[0.16em] ${STATUS_TEXT[statusTone]}`}>
              {statusLabel ?? "\u00a0"}
            </p>
            <p className="mt-0.5 h-5 truncate text-xs text-zinc-300" title={hint ?? undefined}>
              {hint ?? "\u00a0"}
            </p>
          </div>
        </div>

        {/* ── status + hint (desktop) ──────────────────────────────────── */}
        <div className="hidden min-w-0 flex-1 sm:block">
          <div className="flex items-center gap-2">
            {statusLabel ? (
              <span className={`font-mono text-[10px] font-semibold uppercase tracking-[0.18em] ${STATUS_TEXT[statusTone]}`}>
                {statusLabel}
              </span>
            ) : null}
            {timerLabel ? (
              <>
                <span className="h-1 w-1 rounded-full bg-zinc-700" />
                <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-zinc-500">
                  {timerLabel}
                </span>
              </>
            ) : null}
          </div>
          <AnimatePresence mode="wait" initial={false}>
            <motion.p
              key={hint ?? "empty"}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
              className="mt-1 truncate text-sm text-zinc-300"
              title={hint ?? undefined}
            >
              {hint ?? "\u00a0"}
            </motion.p>
          </AnimatePresence>
        </div>

        {/* ── actions ──────────────────────────────────────────────────── */}
        <div className="flex w-full shrink-0 flex-wrap items-center gap-2 sm:w-auto">
          {meta}
          {actions.map((action, idx) => {
            const toneClass = TONE[action.tone ?? "ghost"];
            const isPrimary = idx === 0 && (action.tone === "primary" || action.tone === "amber");
            return (
              <motion.button
                key={action.label}
                type="button"
                onClick={() => {
                  if (action.disabled || action.busy) return;
                  playSfx("click");
                  action.onClick();
                }}
                disabled={action.disabled || action.busy}
                whileHover={action.disabled || action.busy ? undefined : { y: -1 }}
                whileTap={action.disabled || action.busy ? undefined : { scale: 0.97 }}
                transition={{ type: "spring", stiffness: 420, damping: 24 }}
                className={`touch-target inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border px-4 font-display text-sm font-bold tracking-[0.04em] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300/60 disabled:cursor-not-allowed disabled:opacity-45 ${
                  isPrimary ? "min-h-[52px] w-full sm:h-11 sm:min-h-[44px] sm:w-auto" : "min-h-[44px] flex-1 sm:flex-none"
                } ${toneClass}`}
              >
                {action.busy ? <SpinnerIcon className="h-4 w-4 animate-spin" /> : null}
                {action.label}
              </motion.button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
