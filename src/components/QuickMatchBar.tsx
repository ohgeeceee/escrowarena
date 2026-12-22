"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { BoltIcon, GameGlyph, PlayIcon, SpinnerIcon } from "@/components/arena/icons";
import { GAME_CATALOG } from "@/lib/games";
import type { GameType, MatchFormat } from "@/types/domain";

const QUICK_STAKES = [
  { label: "$1", cents: "100" },
  { label: "$5", cents: "500" },
  { label: "$25", cents: "2500" },
  { label: "$100", cents: "10000" },
] as const;

export default function QuickMatchBar({ className = "" }: { className?: string }) {
  const router = useRouter();
  const [gameType, setGameType] = useState<GameType>("RPS");
  const [format, setFormat] = useState<MatchFormat>("BO1");
  const [wagerCents, setWagerCents] = useState<string>("500");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handlePlayNow() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/tables/quick-match", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ gameType, format, wagerCents }),
      });
      const payload = (await res.json().catch(() => null)) as
        | { table?: { id: string }; action?: "joined" | "created"; error?: { message?: string } }
        | null;

      if (!res.ok || !payload?.table?.id) {
        setError(payload?.error?.message ?? "Unable to start quick match.");
        return;
      }

      router.push(`/tables/${payload.table.id}`);
    } catch {
      setError("Network error while finding a match.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-label="1-Tap Quick Match"
      className={`glass-panel rounded-2xl border border-emerald-400/20 p-4 sm:p-5 ${className}`}
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-400/35 bg-emerald-500/15 text-emerald-300">
            <BoltIcon className="h-5 w-5" />
          </span>
          <div>
            <h2 className="font-display text-base font-bold text-white">1-Tap Quick Match</h2>
            <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-zinc-400">
              Auto-joins an open seat or opens a new table
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Game selector */}
          <label className="relative flex items-center">
            <span className="sr-only">Game</span>
            <span className="pointer-events-none absolute left-3 text-emerald-300">
              <GameGlyph game={gameType} className="h-4 w-4" />
            </span>
            <select
              aria-label="Select game"
              value={gameType}
              onChange={(e) => setGameType(e.target.value as GameType)}
              disabled={busy}
              className="h-10 cursor-pointer appearance-none rounded-xl border border-white/12 bg-black/50 pl-9 pr-8 font-display text-xs font-semibold text-zinc-100 transition hover:border-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/50 disabled:opacity-60"
            >
              {GAME_CATALOG.map((g) => (
                <option key={g.id} value={g.id} className="bg-[#141417] text-zinc-100">
                  {g.shortName}
                </option>
              ))}
            </select>
          </label>

          {/* Bo1 / Bo3 toggle */}
          <div
            role="group"
            aria-label="Match format"
            className="flex h-10 items-center rounded-xl border border-white/12 bg-black/50 p-0.5"
          >
            {(["BO1", "BO3"] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                aria-pressed={format === fmt}
                disabled={busy}
                onClick={() => setFormat(fmt)}
                className={`h-full cursor-pointer rounded-[9px] px-3 font-mono text-[11px] font-semibold uppercase tracking-[0.1em] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/50 ${
                  format === fmt
                    ? "bg-emerald-500/20 text-emerald-200 shadow-[inset_0_0_0_1px_rgba(16,185,129,0.35)]"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {fmt === "BO1" ? "Bo1" : "Bo3"}
              </button>
            ))}
          </div>

          {/* Quick stake chips */}
          <div
            role="group"
            aria-label="Quick stake"
            className="flex h-10 items-center gap-1 rounded-xl border border-white/12 bg-black/50 p-1"
          >
            {QUICK_STAKES.map((stake) => {
              const active = wagerCents === stake.cents;
              return (
                <button
                  key={stake.cents}
                  type="button"
                  aria-pressed={active}
                  disabled={busy}
                  onClick={() => setWagerCents(stake.cents)}
                  className={`h-8 cursor-pointer rounded-lg px-2.5 font-mono text-xs font-bold tabular-nums transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/50 ${
                    active
                      ? "bg-amber-400/20 text-amber-200 shadow-[inset_0_0_0_1px_rgba(245,158,11,0.4)]"
                      : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200"
                  }`}
                >
                  {stake.label}
                </button>
              );
            })}
          </div>

          {/* Play Now CTA */}
          <button
            type="button"
            disabled={busy}
            onClick={() => void handlePlayNow()}
            className="inline-flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 font-display text-sm font-bold text-zinc-950 shadow-[0_0_24px_-4px_rgba(16,185,129,0.65)] transition hover:bg-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy ? (
              <>
                <SpinnerIcon className="h-4 w-4 animate-spin" />
                Matching…
              </>
            ) : (
              <>
                <PlayIcon className="h-4 w-4" />
                Play Now
              </>
            )}
          </button>
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
        >
          {error}
        </p>
      ) : null}
    </section>
  );
}
