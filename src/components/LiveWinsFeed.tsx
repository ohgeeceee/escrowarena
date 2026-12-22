"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { CrownIcon, GameGlyph, ShieldCheckIcon, TrophyIcon } from "@/components/arena/icons";
import { getGameDef } from "@/lib/games";
import { formatUsd } from "@/lib/money";

export type LiveWinEntry = {
  id: string;
  tableId: string;
  bestOf: number;
  hostScore: number;
  opponentScore: number;
  potCents: string;
  rakeCents: string;
  payoutCents: string;
  winnerId: string | null;
  settledAt: string | null;
  endReason: string | null;
  winner: {
    id: string;
    displayName: string;
  } | null;
  table: {
    id: string;
    gameType: string;
    format: string;
    wagerCents: string;
  };
};

type WinsPayload = {
  recent: LiveWinEntry[];
  highRollers: LiveWinEntry[];
};

type FeedTab = "recent" | "highRollers";

const POLL_INTERVAL_MS = 15_000;

function formatRelativeTime(iso: string | null, nowMs: number): string {
  if (!iso) return "just now";
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "just now";
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 15) return "just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

export default function LiveWinsFeed({ className = "" }: { className?: string }) {
  const [tab, setTab] = useState<FeedTab>("recent");
  const [data, setData] = useState<WinsPayload>({ recent: [], highRollers: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const fetchWins = useCallback(async () => {
    try {
      const res = await fetch("/api/activity/wins", { cache: "no-store" });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const payload = (await res.json()) as WinsPayload;
      setData({
        recent: Array.isArray(payload.recent) ? payload.recent : [],
        highRollers: Array.isArray(payload.highRollers) ? payload.highRollers : [],
      });
      setNowMs(Date.now());
      setError(null);
    } catch {
      setError("Unable to refresh live wins feed.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchWins();
    const timer = window.setInterval(() => {
      void fetchWins();
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [fetchWins]);

  const items = tab === "recent" ? data.recent : data.highRollers;

  return (
    <section
      aria-label="Live wins and high rollers"
      className={`glass-panel rounded-2xl p-4 sm:p-5 ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-emerald-400/30 bg-emerald-500/10 text-emerald-300">
            {tab === "recent" ? (
              <TrophyIcon className="h-4 w-4" />
            ) : (
              <CrownIcon className="h-4 w-4 text-amber-300" />
            )}
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display text-sm font-bold text-zinc-100">
                Live Wins &amp; High Rollers
              </h2>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-emerald-300">
                <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-emerald-400" />
                Live
              </span>
            </div>
            <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-zinc-500">
              Settled payouts · provably fair verified
            </p>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Wins feed view"
          className="flex items-center rounded-xl border border-white/10 bg-black/40 p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "recent"}
            onClick={() => setTab("recent")}
            className={`cursor-pointer rounded-[9px] px-3 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/50 ${
              tab === "recent"
                ? "bg-emerald-500/20 text-emerald-200 shadow-[inset_0_0_0_1px_rgba(16,185,129,0.35)]"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Recent Wins
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "highRollers"}
            onClick={() => setTab("highRollers")}
            className={`cursor-pointer rounded-[9px] px-3 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/50 ${
              tab === "highRollers"
                ? "bg-amber-400/20 text-amber-200 shadow-[inset_0_0_0_1px_rgba(245,158,11,0.4)]"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            High Rollers
          </button>
        </div>
      </div>

      <div className="mt-4">
        {loading ? (
          <div className="space-y-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="h-12 animate-pulse rounded-xl border border-white/[0.05] bg-white/[0.02]"
              />
            ))}
          </div>
        ) : error && items.length === 0 ? (
          <p className="rounded-xl border border-rose-500/20 bg-rose-500/5 px-3 py-3 text-xs text-rose-200">
            {error}
          </p>
        ) : items.length === 0 ? (
          <p className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-6 text-center font-mono text-xs text-zinc-500">
            No settled matches yet — be the first on the board.
          </p>
        ) : (
          <ul className="divide-y divide-white/[0.05] rounded-xl border border-white/[0.06] bg-black/25">
            {items.map((item, idx) => {
              const game = getGameDef(item.table.gameType);
              const winnerName = item.winner?.displayName ?? "Player";
              const isTopHighRoller = tab === "highRollers" && idx < 3;
              return (
                <li key={`${tab}-${item.id}`}>
                  <Link
                    href={`/verify/${item.table.id}`}
                    className="group flex items-center justify-between gap-3 px-3.5 py-2.5 transition hover:bg-white/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/50"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                          isTopHighRoller
                            ? "border-amber-400/35 bg-amber-400/10 text-amber-300"
                            : "border-white/10 bg-white/[0.03] text-emerald-300"
                        }`}
                      >
                        <GameGlyph game={item.table.gameType} className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-display text-sm font-semibold text-zinc-100 group-hover:text-white">
                            {winnerName}
                          </span>
                          <span className="shrink-0 rounded border border-white/10 bg-white/[0.04] px-1.5 py-px font-mono text-[9px] uppercase tracking-[0.1em] text-zinc-400">
                            {game.shortName}
                          </span>
                          <span className="hidden shrink-0 font-mono text-[9px] uppercase tracking-[0.1em] text-zinc-500 sm:inline">
                            {item.table.format}
                          </span>
                        </div>
                        <p className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px] text-zinc-500">
                          <ShieldCheckIcon className="h-3 w-3 text-emerald-400/80" />
                          <span>{formatRelativeTime(item.settledAt, nowMs)}</span>
                          <span>·</span>
                          <span className="text-zinc-400 group-hover:text-emerald-300">
                            Verify fairness
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      <p
                        className={`font-mono text-sm font-bold tabular-nums ${
                          isTopHighRoller ? "text-amber-300" : "text-emerald-300"
                        }`}
                      >
                        +{formatUsd(item.payoutCents)}
                      </p>
                      <p className="font-mono text-[10px] tabular-nums text-zinc-500">
                        {formatUsd(item.table.wagerCents)} stake
                      </p>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
