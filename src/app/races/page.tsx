"use client";

import { useCallback, useEffect, useState } from "react";
import SiteHeader from "@/components/SiteHeader";
import {
  BoltIcon,
  CrownIcon,
  SpinnerIcon,
  TrophyIcon,
} from "@/components/arena/icons";
import { formatUsd } from "@/lib/money";

type RaceWindow = "daily" | "weekly";

type RaceEntry = {
  rank: number;
  userId: string;
  displayName: string;
  wageredCents: string;
  matchesPlayed: number;
  estimatedPrizeCents: string;
};

type RaceLeaderboardPayload = {
  window: RaceWindow;
  endsAt: string;
  prizePoolCents: string;
  entries: RaceEntry[];
};

function formatCountdown(endsAtIso: string, nowMs: number): string {
  const diff = Math.max(0, new Date(endsAtIso).getTime() - nowMs);
  const totalSeconds = Math.floor(diff / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const hh = String(hours).padStart(2, "0");
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  return days > 0 ? `${days}d ${hh}h ${mm}m ${ss}s` : `${hh}h ${mm}m ${ss}s`;
}

function rankBadgeClass(rank: number): string {
  if (rank === 1) return "border-amber-400/50 bg-amber-400/15 text-amber-200";
  if (rank === 2) return "border-zinc-300/45 bg-zinc-200/10 text-zinc-100";
  if (rank === 3) return "border-amber-600/45 bg-amber-600/15 text-amber-300";
  return "border-white/[0.08] bg-white/[0.03] text-zinc-400";
}

export default function WagerRacesPage() {
  const [windowTab, setWindowTab] = useState<RaceWindow>("daily");
  const [data, setData] = useState<RaceLeaderboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const fetchLeaderboard = useCallback(async (win: RaceWindow) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/races?window=${win}`, { cache: "no-store" });
      if (!res.ok) {
        throw new Error("Failed to load wager race leaderboard");
      }
      const payload = (await res.json()) as RaceLeaderboardPayload;
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load leaderboard");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchLeaderboard(windowTab);
  }, [windowTab, fetchLeaderboard]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pb-16 pt-4 sm:px-6 sm:pt-5">
      <SiteHeader />

      <section className="relative overflow-hidden rounded-3xl border border-white/[0.08] bg-gradient-to-br from-zinc-950 via-zinc-950/95 to-amber-950/20 p-6 shadow-2xl sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/35 bg-amber-400/10 px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-amber-200">
              <TrophyIcon className="h-3.5 w-3.5" />
              Arena Wager Races
            </div>
            <h1 className="mt-3 font-display text-2xl font-bold tracking-tight text-zinc-100 sm:text-3xl">
              Daily &amp; Weekly Wager Leaderboards
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm text-zinc-400">
              Every settled match adds to your race volume. Top 15 gladiators split the prize pool at reset.
            </p>
          </div>

          <div className="flex items-center gap-2 rounded-2xl border border-white/[0.08] bg-black/40 p-1.5">
            {(["daily", "weekly"] as const).map((tab) => {
              const active = windowTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setWindowTab(tab)}
                  className={`rounded-xl px-4 py-2 font-mono text-xs font-bold uppercase tracking-[0.14em] transition ${
                    active
                      ? "bg-emerald-400 text-zinc-950 shadow-[0_0_20px_-4px_rgba(16,185,129,0.6)]"
                      : "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200"
                  }`}
                >
                  {tab === "daily" ? "Daily 24h" : "Weekly 7d"}
                </button>
              );
            })}
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-white/[0.07] bg-black/40 p-4">
            <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-400">
              Prize Pool ({windowTab === "daily" ? "Daily" : "Weekly"})
            </div>
            <div className="mt-1 font-mono text-2xl font-bold text-amber-300 tabular-nums">
              {data ? formatUsd(data.prizePoolCents) : windowTab === "daily" ? "$500.00" : "$2,500.00"}
            </div>
          </div>

          <div className="rounded-2xl border border-white/[0.07] bg-black/40 p-4">
            <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-400">
              Race Reset Countdown
            </div>
            <div className="mt-1 font-mono text-2xl font-bold text-emerald-300 tabular-nums">
              {data ? formatCountdown(data.endsAt, nowMs) : "—"}
            </div>
          </div>

          <div className="rounded-2xl border border-white/[0.07] bg-black/40 p-4">
            <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-400">
              Paid Positions
            </div>
            <div className="mt-1 flex items-center gap-2 font-mono text-2xl font-bold text-zinc-100 tabular-nums">
              <BoltIcon className="h-5 w-5 text-emerald-400" />
              Top 15
            </div>
          </div>
        </div>
      </section>

      {/* Leaderboard Table */}
      <section className="mt-6 overflow-hidden rounded-2xl border border-white/[0.08] bg-zinc-950/85 shadow-xl">
        <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-3.5">
          <div className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-[0.14em] text-zinc-200">
            <CrownIcon className="h-4 w-4 text-amber-300" />
            Top 15 Standings
          </div>
          <span className="font-mono text-[11px] text-zinc-500">
            Settled matches only
          </span>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-14 font-mono text-xs text-zinc-400">
            <SpinnerIcon className="h-4 w-4 animate-spin text-emerald-400" />
            Loading {windowTab} standings…
          </div>
        ) : error ? (
          <div className="p-6 font-mono text-xs text-rose-300">{error}</div>
        ) : !data || data.entries.length === 0 ? (
          <div className="py-14 text-center font-mono text-xs text-zinc-500">
            No settled wagers in this {windowTab} window yet. Be the first on the board!
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-white/[0.06] bg-black/30 font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-400">
                  <th className="px-5 py-3">Rank</th>
                  <th className="px-5 py-3">Player</th>
                  <th className="px-5 py-3 text-right">Matches</th>
                  <th className="px-5 py-3 text-right">Wagered</th>
                  <th className="px-5 py-3 text-right">Est. Prize</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05] text-sm">
                {data.entries.map((entry) => (
                  <tr
                    key={entry.userId}
                    className="transition hover:bg-white/[0.03]"
                  >
                    <td className="px-5 py-3.5">
                      <span
                        className={`inline-flex min-w-[2.25rem] items-center justify-center rounded-lg border px-2 py-0.5 font-mono text-xs font-bold tabular-nums ${rankBadgeClass(entry.rank)}`}
                      >
                        #{entry.rank}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 font-medium text-zinc-100">
                      {entry.displayName}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono text-xs text-zinc-400 tabular-nums">
                      {entry.matchesPlayed}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono font-semibold text-zinc-100 tabular-nums">
                      {formatUsd(entry.wageredCents)}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono font-bold text-emerald-300 tabular-nums">
                      {formatUsd(entry.estimatedPrizeCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
