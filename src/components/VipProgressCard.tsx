"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BoltIcon,
  CheckIcon,
  CrownIcon,
  SpinnerIcon,
} from "@/components/arena/icons";
import { formatUsd } from "@/lib/money";
import {
  MIN_VIP_CLAIM_CENTS,
  VIP_TIERS,
  formatRakebackBps,
  type VipTierKey,
} from "@/lib/vip";

type SerializedVipTier = {
  key: VipTierKey;
  name: string;
  minWageredCents: string;
  rakebackBps: number;
  badgeClass: string;
  accentClass: string;
  barClass: string;
};

type SerializedVipClaim = {
  id: string;
  tier: string;
  wageredBasisCents: string;
  claimedCents: string;
  createdAt: string;
};

export type VipStatusPayload = {
  tier: SerializedVipTier;
  nextTier: SerializedVipTier | null;
  progressPct: number;
  rakebackBps: number;
  totalWageredCents: string;
  totalEarnedCents: string;
  totalClaimedCents: string;
  claimableCents: string;
  recentClaims: SerializedVipClaim[];
};

export default function VipProgressCard({
  initialData,
  onClaimed,
}: {
  initialData?: VipStatusPayload | null;
  onClaimed?: () => void;
}) {
  const router = useRouter();
  const [status, setStatus] = useState<VipStatusPayload | null>(initialData ?? null);
  const [loading, setLoading] = useState(!initialData);
  const [claiming, setClaiming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/vip/me", { cache: "no-store" });
      if (res.status === 401) {
        setStatus(null);
        setLoading(false);
        return;
      }
      if (!res.ok) {
        throw new Error("Failed to load VIP status");
      }
      const data = (await res.json()) as VipStatusPayload;
      setStatus(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load VIP status");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!initialData) {
      void loadStatus();
    }
  }, [initialData, loadStatus]);

  async function handleClaim() {
    setClaiming(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/vip/claim", { method: "POST" });
      const data = (await res.json()) as {
        claimedCents?: string;
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(data.error?.message ?? "Claim failed");
      }
      const claimedStr = data.claimedCents ? formatUsd(data.claimedCents) : "$0.00";
      setNotice(`Claimed ${claimedStr} instant rakeback to your wallet.`);
      await loadStatus();
      onClaimed?.();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not claim rakeback");
    } finally {
      setClaiming(false);
    }
  }

  if (loading) {
    return (
      <section className="rounded-2xl border border-white/[0.08] bg-zinc-950/80 p-5 shadow-2xl">
        <div className="flex items-center gap-2 font-mono text-xs text-zinc-400">
          <SpinnerIcon className="h-4 w-4 animate-spin text-emerald-400" />
          Loading VIP Rank &amp; Rakeback…
        </div>
      </section>
    );
  }

  if (!status) {
    return null;
  }

  const claimableBig = BigInt(status.claimableCents);
  const canClaim = claimableBig >= MIN_VIP_CLAIM_CENTS && !claiming;
  const wageredBig = BigInt(status.totalWageredCents);
  const nextThresholdBig = status.nextTier ? BigInt(status.nextTier.minWageredCents) : null;
  const remainingToNext =
    nextThresholdBig !== null && nextThresholdBig > wageredBig
      ? nextThresholdBig - wageredBig
      : 0n;

  return (
    <section className="relative overflow-hidden rounded-2xl border border-white/[0.09] bg-gradient-to-br from-zinc-950 via-zinc-950/95 to-emerald-950/25 p-5 shadow-[0_24px_60px_-30px_rgba(16,185,129,0.35)] sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.14em] ${status.tier.badgeClass}`}
            >
              <CrownIcon className="h-3 w-3" />
              {status.tier.key} VIP
            </span>
            <span className="rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-emerald-300 tabular-nums">
              {formatRakebackBps(status.rakebackBps)} Rakeback
            </span>
          </div>
          <h2 className="mt-2.5 font-display text-lg font-bold tracking-tight text-zinc-100">
            VIP Rank Ladder &amp; Instant Rakeback
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Earn automatic rakeback on every settled wager. Claim directly to your available balance.
          </p>
        </div>

        <div className="flex flex-col items-end gap-1.5">
          <div className="text-right">
            <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-400">
              Claimable Rakeback
            </div>
            <div className="font-mono text-2xl font-bold text-emerald-300 tabular-nums">
              {formatUsd(status.claimableCents)}
            </div>
          </div>
          <button
            type="button"
            onClick={handleClaim}
            disabled={!canClaim}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-400 px-4 py-2 font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-zinc-950 transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-500"
          >
            {claiming ? (
              <>
                <SpinnerIcon className="h-3.5 w-3.5 animate-spin" />
                Claiming…
              </>
            ) : (
              <>
                <BoltIcon className="h-3.5 w-3.5" />
                Claim Rakeback
              </>
            )}
          </button>
          {claimableBig < MIN_VIP_CLAIM_CENTS && (
            <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
              Min claim: {formatUsd(MIN_VIP_CLAIM_CENTS)}
            </span>
          )}
        </div>
      </div>

      {/* Progress toward next tier */}
      <div className="mt-5 rounded-xl border border-white/[0.06] bg-black/40 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-mono text-[11px] text-zinc-300 tabular-nums">
            Wagered: <strong className="text-white">{formatUsd(status.totalWageredCents)}</strong>
          </span>
          {status.nextTier ? (
            <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
              {formatUsd(remainingToNext)} to{" "}
              <span className={status.nextTier.accentClass}>{status.nextTier.name}</span> (
              {formatRakebackBps(status.nextTier.rakebackBps)})
            </span>
          ) : (
            <span className="font-mono text-[11px] font-semibold text-emerald-300">
              Max Tier Reached (Obsidian)
            </span>
          )}
        </div>

        <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-zinc-900 ring-1 ring-white/[0.06]">
          <div
            className={`h-full rounded-full bg-gradient-to-r ${status.tier.barClass} transition-all duration-500`}
            style={{ width: `${Math.min(100, Math.max(2, status.progressPct))}%` }}
          />
        </div>

        <div className="mt-2.5 grid grid-cols-5 gap-1.5">
          {VIP_TIERS.map((t) => {
            const unlocked = wageredBig >= t.minWageredCents;
            const active = t.key === status.tier.key;
            return (
              <div
                key={t.key}
                className={`rounded-lg border px-2 py-1.5 text-center transition ${
                  active
                    ? "border-emerald-400/40 bg-emerald-500/10"
                    : unlocked
                      ? "border-white/[0.08] bg-white/[0.03]"
                      : "border-white/[0.04] bg-black/20 opacity-60"
                }`}
              >
                <div className="font-mono text-[9px] font-bold uppercase tracking-[0.1em] text-zinc-200">
                  {t.key}
                </div>
                <div className="font-mono text-[10px] text-amber-300 tabular-nums">
                  {formatRakebackBps(t.rakebackBps)}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Stats + feedback */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-zinc-400 tabular-nums">
        <span>Total Earned: {formatUsd(status.totalEarnedCents)}</span>
        <span>Total Claimed: {formatUsd(status.totalClaimedCents)}</span>
      </div>

      {error && (
        <div className="mt-3 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 font-mono text-xs text-rose-200">
          {error}
        </div>
      )}
      {notice && (
        <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-400/35 bg-emerald-500/10 px-3 py-2 font-mono text-xs text-emerald-200">
          <CheckIcon className="h-3.5 w-3.5 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
    </section>
  );
}
