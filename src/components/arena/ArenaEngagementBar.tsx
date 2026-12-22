"use client";

import { AnimatePresence, motion } from "framer-motion";

export type RoundHistoryEntry = {
  id: string;
  roundNumber: number;
  outcome: "W" | "L" | "D" | "V";
  label: string;
  multiplier?: string;
};

export default function ArenaEngagementBar({
  history,
  localStreak,
  potLocked,
  progressRatio,
  progressTone = "emerald",
}: {
  history: RoundHistoryEntry[];
  localStreak: number;
  potLocked: boolean;
  progressRatio?: number | null;
  progressTone?: "emerald" | "amber" | "crimson" | "zinc";
}) {
  const barColor =
    progressTone === "crimson"
      ? "#ef4444"
      : progressTone === "amber"
        ? "#f59e0b"
        : progressTone === "zinc"
          ? "#71717a"
          : "#10b981";

  return (
    <div className="relative z-20 flex h-9 shrink-0 items-center justify-between gap-2 border-b border-white/[0.06] bg-black/30 px-3 sm:px-5">
      {/* 3px animated countdown progress bar tucked along the top edge */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-white/[0.04]">
        <div
          className="h-full transition-[width,background-color] duration-200 ease-linear"
          style={{
            width: progressRatio != null ? `${Math.max(0, Math.min(1, progressRatio)) * 100}%` : "0%",
            backgroundColor: barColor,
            boxShadow: progressRatio != null ? `0 0 10px ${barColor}` : "none",
          }}
        />
      </div>

      {/* Horizontal non-wrapping outcome strip with left-edge fade mask */}
      <div className="arena-history-mask flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto whitespace-nowrap pl-2">
        <span className="shrink-0 font-mono text-[9px] font-semibold uppercase tracking-[0.16em] text-zinc-500">
          Recent
        </span>
        {history.length === 0 ? (
          <span className="font-mono text-[10px] text-zinc-600">No rounds settled yet</span>
        ) : (
          <div className="flex flex-nowrap items-center gap-1">
            <AnimatePresence initial={false}>
              {history.map((item) => {
                const badgeClass =
                  item.outcome === "W"
                    ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-200"
                    : item.outcome === "L"
                      ? "border-rose-400/35 bg-rose-500/10 text-rose-300"
                      : item.outcome === "D"
                        ? "border-yellow-300/35 bg-yellow-400/10 text-yellow-200"
                        : "border-amber-400/30 bg-amber-500/10 text-amber-200";
                return (
                  <motion.span
                    key={item.id}
                    initial={{ opacity: 0, scale: 0.8, x: -6 }}
                    animate={{ opacity: 1, scale: 1, x: 0 }}
                    exit={{ opacity: 0, scale: 0.8 }}
                    transition={{ duration: 0.18 }}
                    title={`Round ${item.roundNumber}: ${item.label}`}
                    className={`mono-tabular inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[9px] font-bold tracking-[0.08em] ${badgeClass}`}
                  >
                    <span>{item.outcome}</span>
                    <span className="opacity-75">{item.label}</span>
                    {item.multiplier ? (
                      <span className="text-emerald-300">{item.multiplier}</span>
                    ) : null}
                  </motion.span>
                );
              })}
            </AnimatePresence>
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <AnimatePresence>
          {localStreak >= 2 ? (
            <motion.span
              key={`streak-${localStreak}`}
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.85 }}
              className="mono-tabular inline-flex items-center gap-1 rounded-full border border-amber-400/45 bg-amber-400/15 px-2 py-0.5 font-mono text-[9px] font-bold uppercase tracking-[0.12em] text-amber-200 shadow-[0_0_18px_-4px_rgba(245,158,11,0.75)]"
            >
              <span aria-hidden="true">🔥</span>
              {localStreak}
            </motion.span>
          ) : null}
        </AnimatePresence>

        <AnimatePresence>
          {potLocked ? (
            <motion.span
              key="pot-locked"
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.85 }}
              className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/45 bg-emerald-500/15 px-2 py-0.5 font-mono text-[9px] font-bold uppercase tracking-[0.12em] text-emerald-200 shadow-[0_0_16px_-4px_rgba(16,185,129,0.7)]"
            >
              <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-emerald-400" />
              Pot Locked
            </motion.span>
          ) : null}
        </AnimatePresence>
      </div>
    </div>
  );
}
