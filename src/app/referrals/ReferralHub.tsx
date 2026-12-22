"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowRightIcon,
  BoltIcon,
  CheckIcon,
  CopyIcon,
  CrownIcon,
  GiftIcon,
  ShareIcon,
  ShieldCheckIcon,
  SparklesIcon,
  SpinnerIcon,
  TrophyIcon,
  UsersIcon,
} from "@/components/arena/icons";
import type {
  ApiReferralHubPayload,
  ApiReferralLeaderboardEntry,
} from "@/lib/client-types";
import { formatUsd } from "@/lib/money";
import {
  DEPOSIT_MATCH_CAP_CENTS,
  MIN_QUALIFYING_DEPOSIT_CENTS,
  REFERRAL_MILESTONES,
  SYNDICATE_TIERS,
  WELCOME_BONUS_CENTS,
  formatBpsPercent,
  getSyndicateTier,
} from "@/lib/referrals";

function formatDate(iso: string) {
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function tierBadgeStyle(tierKey: string): string {
  switch (tierKey) {
    case "DIAMOND":
      return "border-emerald-400/50 bg-emerald-500/15 text-emerald-200";
    case "GOLD":
      return "border-yellow-400/45 bg-yellow-400/15 text-yellow-200";
    case "SILVER":
      return "border-zinc-300/40 bg-zinc-200/10 text-zinc-100";
    default:
      return "border-amber-500/35 bg-amber-500/10 text-amber-200";
  }
}

function rewardKindBadge(kind: string) {
  const map: Record<string, { label: string; cls: string }> = {
    QUALIFICATION_BOUNTY: {
      label: "Cash Bounty",
      cls: "border-emerald-400/40 bg-emerald-500/15 text-emerald-200",
    },
    MATCH_COMMISSION: {
      label: "Match Commission",
      cls: "border-amber-400/40 bg-amber-400/15 text-amber-200",
    },
    MILESTONE_BONUS: {
      label: "Milestone Jackpot",
      cls: "border-yellow-400/50 bg-yellow-400/20 text-yellow-100",
    },
    WELCOME_BONUS: {
      label: "Welcome Bonus",
      cls: "border-sky-400/40 bg-sky-500/15 text-sky-200",
    },
    DEPOSIT_MATCH: {
      label: "25% Deposit Boost",
      cls: "border-purple-400/40 bg-purple-500/15 text-purple-200",
    },
  };
  const info = map[kind] ?? { label: kind, cls: "border-white/15 bg-white/5 text-zinc-300" };
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.11em] ${info.cls}`}
    >
      {info.label}
    </span>
  );
}

/** Interactive calculator showing real compounding upside for referrers. */
function EarningsCalculator() {
  const [friends, setFriends] = useState(12);
  const [weeklyWagerDollars, setWeeklyWagerDollars] = useState(100);

  const calc = useMemo(() => {
    const tier = getSyndicateTier(friends);
    // Calculate progressive bounties as friends qualify 1..friends
    let totalBountiesCents = 0n;
    for (let i = 1; i <= friends; i += 1) {
      totalBountiesCents += getSyndicateTier(i).bountyCents;
    }
    const milestoneJackpotsCents = REFERRAL_MILESTONES.filter(
      (m) => friends >= m.requiredQualified,
    ).reduce((sum, m) => sum + m.rewardCents, 0n);

    const monthlyWagerCents = BigInt(friends) * BigInt(weeklyWagerDollars) * 100n * 4n;
    const monthlyCommissionCents = (monthlyWagerCents * tier.commissionBps) / 10_000n;
    const annualTotalCents =
      totalBountiesCents + milestoneJackpotsCents + monthlyCommissionCents * 12n;

    return {
      tier,
      totalBountiesCents,
      milestoneJackpotsCents,
      monthlyCommissionCents,
      annualTotalCents,
    };
  }, [friends, weeklyWagerDollars]);

  return (
    <section className="glass-panel overflow-hidden rounded-[26px] p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="hud-label text-amber-300/90">Syndicate Earnings Simulator</p>
          <h2 className="mt-1 font-display text-xl font-bold text-white">
            Calculate your referral income
          </h2>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] ${calc.tier.badgeClass}`}
        >
          <CrownIcon className="h-3.5 w-3.5" />
          {calc.tier.name} · {formatBpsPercent(calc.tier.commissionBps)} Lifetime
        </span>
      </div>

      <div className="mt-5 grid gap-6 lg:grid-cols-[1.05fr_0.95fr]">
        <div className="space-y-5">
          <div className="glass-inset rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-mono uppercase tracking-[0.12em] text-zinc-400">
                Qualified friends invited
              </span>
              <span className="mono-tabular font-display text-lg font-bold text-emerald-300">
                {friends} {friends === 1 ? "friend" : "friends"}
              </span>
            </div>
            <input
              type="range"
              min={1}
              max={50}
              value={friends}
              onChange={(e) => setFriends(Number(e.target.value))}
              className="mt-3 h-2 w-full cursor-pointer accent-emerald-400"
            />
            <div className="mt-1.5 flex justify-between font-mono text-[10px] text-zinc-500">
              <span>1</span>
              <span>3 (Silver)</span>
              <span>10 (Gold)</span>
              <span>25 (Diamond)</span>
              <span>50 (Legend)</span>
            </div>
          </div>

          <div className="glass-inset rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-mono uppercase tracking-[0.12em] text-zinc-400">
                Avg weekly wager per friend
              </span>
              <span className="mono-tabular font-display text-lg font-bold text-amber-200">
                ${weeklyWagerDollars}/wk
              </span>
            </div>
            <input
              type="range"
              min={10}
              max={500}
              step={10}
              value={weeklyWagerDollars}
              onChange={(e) => setWeeklyWagerDollars(Number(e.target.value))}
              className="mt-3 h-2 w-full cursor-pointer accent-amber-400"
            />
            <div className="mt-1.5 flex justify-between font-mono text-[10px] text-zinc-500">
              <span>$10/wk</span>
              <span>$100/wk</span>
              <span>$250/wk</span>
              <span>$500/wk</span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="glass-panel-soft rounded-2xl p-4">
            <p className="hud-label text-emerald-300/80">Cash Bounties</p>
            <p className="mono-tabular mt-2 font-display text-2xl font-bold text-emerald-300">
              {formatUsd(calc.totalBountiesCents)}
            </p>
            <p className="mt-1 text-[11px] text-zinc-500">Paid instantly on 1st deposit</p>
          </div>
          <div className="glass-panel-soft rounded-2xl p-4">
            <p className="hud-label text-yellow-300/80">Milestone Chests</p>
            <p className="mono-tabular mt-2 font-display text-2xl font-bold text-yellow-200">
              {formatUsd(calc.milestoneJackpotsCents)}
            </p>
            <p className="mt-1 text-[11px] text-zinc-500">One-click lump-sum jackpots</p>
          </div>
          <div className="glass-panel-soft rounded-2xl p-4">
            <p className="hud-label text-amber-300/80">Passive / Month</p>
            <p className="mono-tabular mt-2 font-display text-2xl font-bold text-amber-200">
              {formatUsd(calc.monthlyCommissionCents)}
            </p>
            <p className="mt-1 text-[11px] text-zinc-500">
              {formatBpsPercent(calc.tier.commissionBps)} of every settled duel
            </p>
          </div>
          <div className="rounded-2xl border border-emerald-400/40 bg-gradient-to-b from-emerald-500/20 to-emerald-500/5 p-4">
            <p className="hud-label text-emerald-200">Year 1 Potential</p>
            <p className="mono-tabular mt-2 font-display text-2xl font-bold text-white">
              {formatUsd(calc.annualTotalCents)}
            </p>
            <p className="mt-1 text-[11px] text-emerald-200/80">
              + {formatBpsPercent(calc.tier.rakeDiscountBps)} VIP rakeback
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function LeaderboardTable({
  leaderboard,
  currentUserId,
}: {
  leaderboard: ApiReferralLeaderboardEntry[];
  currentUserId?: string;
}) {
  if (leaderboard.length === 0) {
    return (
      <div className="px-5 py-10 text-center text-sm text-zinc-500">
        No Syndicate leaders yet — share your invite link to claim the #1 spot on the leaderboard!
      </div>
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[580px] text-left text-sm">
        <thead>
          <tr className="border-b border-white/[0.06] font-mono text-[9px] uppercase tracking-[0.16em] text-zinc-500">
            <th className="px-5 py-3">Rank</th>
            <th className="px-3 py-3">Referrer</th>
            <th className="px-3 py-3">Syndicate Tier</th>
            <th className="px-3 py-3">Qualified Squad</th>
            <th className="px-5 py-3 text-right">Total Earned</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/[0.045]">
          {leaderboard.map((row) => {
            const isMe = currentUserId && row.userId === currentUserId;
            return (
              <tr
                key={row.userId}
                className={`transition hover:bg-white/[0.025] ${isMe ? "bg-emerald-500/[0.06]" : ""}`}
              >
                <td className="px-5 py-3.5 font-mono text-xs font-bold">
                  <span
                    className={
                      row.rank === 1
                        ? "text-yellow-300"
                        : row.rank === 2
                          ? "text-zinc-200"
                          : row.rank === 3
                            ? "text-amber-400"
                            : "text-zinc-500"
                    }
                  >
                    #{row.rank}
                  </span>
                </td>
                <td className="px-3 py-3.5 font-display font-semibold text-white">
                  {row.displayName}
                  {isMe ? (
                    <span className="ml-2 rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[9px] uppercase text-emerald-200">
                      You
                    </span>
                  ) : null}
                </td>
                <td className="px-3 py-3.5">
                  <span
                    className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] ${tierBadgeStyle(row.tierKey)}`}
                  >
                    {row.tierName}
                  </span>
                </td>
                <td className="mono-tabular px-3 py-3.5 font-mono text-xs text-zinc-300">
                  {row.qualifiedCount} qualified{" "}
                  <span className="text-zinc-500">/ {row.totalReferrals} invited</span>
                </td>
                <td className="mono-tabular px-5 py-3.5 text-right font-mono font-bold text-emerald-300">
                  {formatUsd(row.totalEarnedCents)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function ReferralHub({
  isSignedIn,
  initialLeaderboard,
}: {
  isSignedIn: boolean;
  initialLeaderboard: ApiReferralLeaderboardEntry[];
}) {
  const [data, setData] = useState<ApiReferralHubPayload | null>(null);
  const [loading, setLoading] = useState(isSignedIn);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [origin, setOrigin] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"squad" | "payouts" | "leaderboard">("squad");

  // Vanity code customization
  const [editingCode, setEditingCode] = useState(false);
  const [codeDraft, setCodeDraft] = useState("");
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [claimingKey, setClaimingKey] = useState<string | null>(null);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const load = useCallback(async () => {
    if (!isSignedIn) return;
    try {
      const res = await fetch("/api/referrals/me", { cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setLoadError(body?.error?.message ?? `Failed to load referral hub (${res.status})`);
        return;
      }
      const payload = body as ApiReferralHubPayload;
      setData(payload);
      setCodeDraft(payload.user.referralCode);
      setLoadError(null);
    } catch {
      setLoadError("Network error while loading your referral dashboard.");
    } finally {
      setLoading(false);
    }
  }, [isSignedIn]);

  useEffect(() => {
    if (isSignedIn) void load();
  }, [isSignedIn, load]);

  const referralCode = data?.user.referralCode ?? "";
  const inviteUrl = referralCode ? `${origin || "https://escrowarena.com"}/r/${referralCode}` : "";
  const sharePitch = referralCode
    ? `Join me on Escrow Arena (10 provably fair 1v1 party games) with my VIP link & get $5.00 FREE instant play credit + a 25% First-Deposit Boost up to $50: ${inviteUrl}`
    : "";

  async function copyText(key: string, text: string) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      /* ignore clipboard errors */
    }
  }

  async function handleSaveVanityCode(e: React.FormEvent) {
    e.preventDefault();
    setCodeError(null);
    setFlash(null);
    setCodeBusy(true);
    try {
      const res = await fetch("/api/referrals/code", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: codeDraft.trim() }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setCodeError(body?.error?.message ?? `Could not update code (${res.status})`);
        return;
      }
      setEditingCode(false);
      setFlash({ tone: "ok", text: `Custom referral code updated to ${body.referralCode}!` });
      await load();
    } catch {
      setCodeError("Network error while updating your code.");
    } finally {
      setCodeBusy(false);
    }
  }

  async function handleClaimMilestone(milestoneKey: string, title: string, rewardCents: string) {
    setClaimingKey(milestoneKey);
    setFlash(null);
    try {
      const res = await fetch("/api/referrals/milestones/claim", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ milestoneKey }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setFlash({ tone: "err", text: body?.error?.message ?? `Could not claim ${title}` });
        return;
      }
      setFlash({
        tone: "ok",
        text: `${title} claimed! ${formatUsd(rewardCents)} credited instantly to your available wallet.`,
      });
      await load();
    } catch {
      setFlash({ tone: "err", text: "Network error while claiming milestone." });
    } finally {
      setClaimingKey(null);
    }
  }

  // ── Signed-out public showcase ─────────────────────────────────────────────
  if (!isSignedIn) {
    return (
      <div className="space-y-8">
        <section className="glass-panel relative overflow-hidden rounded-[28px] p-6 sm:p-8">
          <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-emerald-500/18 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-24 left-12 h-64 w-64 rounded-full bg-amber-500/12 blur-3xl" />

          <div className="relative max-w-3xl">
            <p className="inline-flex items-center gap-2 rounded-full border border-amber-400/35 bg-amber-400/10 px-3 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-amber-200">
              <CrownIcon className="h-3.5 w-3.5" />
              Syndicate Refer-a-Friend Program
            </p>
            <h1 className="mt-4 font-display text-3xl font-bold leading-tight tracking-[-0.03em] text-white sm:text-5xl">
              Invite Friends. Earn{" "}
              <span className="text-gradient-hero">Up to 6% For Life</span> + $1,000 Jackpots.
            </h1>
            <p className="mt-4 text-sm leading-relaxed text-zinc-300 sm:text-base">
              Give every friend <strong className="text-emerald-300">{formatUsd(WELCOME_BONUS_CENTS)} FREE</strong>{" "}
              the second they sign up plus a{" "}
              <strong className="text-amber-200">25% First-Deposit Boost (up to {formatUsd(DEPOSIT_MATCH_CAP_CENTS)})</strong>.
              In return, you collect up to <strong className="text-white">$25 cash bounties</strong>,{" "}
              <strong className="text-emerald-300">perpetual commissions on every duel they play</strong>,{" "}
              <strong className="text-yellow-200">$1,475 in milestone chests</strong>, and{" "}
              <strong className="text-white">0% Zero-Rake VIP status</strong>.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Link
                href="/register?next=/referrals"
                className="btn-shine inline-flex h-12 items-center gap-2 rounded-xl border border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 px-6 font-display text-sm font-bold text-emerald-950 shadow-[0_14px_38px_-10px_rgba(16,185,129,0.8)] transition hover:from-emerald-300 hover:to-emerald-500"
              >
                Create Account &amp; Get Your Invite Link
                <ArrowRightIcon className="h-4 w-4" />
              </Link>
              <Link
                href="/login?next=/referrals"
                className="inline-flex h-12 items-center rounded-xl border border-white/15 bg-white/[0.05] px-5 font-display text-sm font-bold text-zinc-100 transition hover:bg-white/[0.1]"
              >
                Sign in to View Earnings
              </Link>
            </div>
          </div>
        </section>

        {/* Dual-sided value props */}
        <section className="grid gap-4 md:grid-cols-2">
          <div className="glass-panel-soft rounded-[24px] p-6">
            <div className="flex items-center gap-2.5">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-400/35 bg-emerald-500/15 text-emerald-300">
                <CrownIcon className="h-5 w-5" />
              </span>
              <div>
                <p className="hud-label text-emerald-300/80">For Referrers</p>
                <h2 className="font-display text-lg font-bold text-white">4 Compounding Advantages</h2>
              </div>
            </div>
            <ul className="mt-4 space-y-3 text-sm text-zinc-300">
              <li className="flex items-start gap-2.5">
                <CheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <span>
                  <strong className="text-white">$10 to $25 Instant Cash Bounty</strong> every time a referred friend completes their first {formatUsd(MIN_QUALIFYING_DEPOSIT_CENTS)}+ deposit.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <span>
                  <strong className="text-white">1.5% to 6.0% Lifetime Match Commissions</strong> paid directly to your wallet after every settled 1v1 duel your squad plays.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <span>
                  <strong className="text-white">$1,475 in Claimable Milestone Jackpots</strong> ($25, $100, $350, and $1,000 cash chests as your squad grows).
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <span>
                  <strong className="text-white">Up to 100% VIP Rakeback</strong> + custom vanity invite code &amp; Syndicate Leaderboard crown.
                </span>
              </li>
            </ul>
          </div>

          <div className="glass-panel-soft rounded-[24px] p-6">
            <div className="flex items-center gap-2.5">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-400/35 bg-amber-400/15 text-amber-300">
                <GiftIcon className="h-5 w-5" />
              </span>
              <div>
                <p className="hud-label text-amber-300/80">For Your Invited Friends</p>
                <h2 className="font-display text-lg font-bold text-white">Irresistible VIP Welcome Bundle</h2>
              </div>
            </div>
            <ul className="mt-4 space-y-3 text-sm text-zinc-300">
              <li className="flex items-start gap-2.5">
                <SparklesIcon className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                <span>
                  <strong className="text-white">{formatUsd(WELCOME_BONUS_CENTS)} Instant Welcome Play Credit</strong> deposited straight into their wallet on registration — jump into real 1v1 tables immediately!
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <SparklesIcon className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                <span>
                  <strong className="text-white">25% First-Deposit Match up to {formatUsd(DEPOSIT_MATCH_CAP_CENTS)}</strong> automatically credited when their first {formatUsd(MIN_QUALIFYING_DEPOSIT_CENTS)}+ deposit is approved.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <ShieldCheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <span>
                  <strong className="text-white">100% Double-Entry Ledger Verified</strong> — every bonus &amp; commission is auditable in real time with zero hidden rollover tricks.
                </span>
              </li>
            </ul>
          </div>
        </section>

        <EarningsCalculator />

        {/* Tier Ladder */}
        <section className="space-y-3">
          <div>
            <p className="hud-label text-emerald-300/80">Syndicate Ranks</p>
            <h2 className="mt-1 font-display text-xl font-bold text-white">
              Level up your perks permanently
            </h2>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {SYNDICATE_TIERS.map((tier) => (
              <div key={tier.key} className="glass-panel-soft rounded-2xl p-4">
                <span
                  className={`inline-flex rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] ${tier.badgeClass}`}
                >
                  {tier.name}
                </span>
                <p className="mt-2 font-mono text-[11px] text-zinc-400">
                  {tier.minQualified === 0 ? "Starts immediately" : `${tier.minQualified}+ qualified friends`}
                </p>
                <dl className="mt-4 space-y-2 border-t border-white/[0.06] pt-3 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-zinc-500">Cash bounty</dt>
                    <dd className="mono-tabular font-mono font-bold text-emerald-300">
                      {formatUsd(tier.bountyCents)} / friend
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-zinc-500">Match share</dt>
                    <dd className="mono-tabular font-mono font-bold text-amber-200">
                      {formatBpsPercent(tier.commissionBps)} lifetime
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-zinc-500">VIP Rakeback</dt>
                    <dd className="mono-tabular font-mono font-bold text-zinc-100">
                      {formatBpsPercent(tier.rakeDiscountBps)} off
                    </dd>
                  </div>
                </dl>
              </div>
            ))}
          </div>
        </section>

        {/* Public Leaderboard */}
        <section className="glass-panel-soft overflow-hidden rounded-[24px]">
          <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
            <div>
              <p className="hud-label text-amber-300/80">Top Recruiters</p>
              <h2 className="mt-0.5 font-display text-lg font-bold text-white">Syndicate Leaderboard</h2>
            </div>
            <TrophyIcon className="h-5 w-5 text-amber-300" />
          </div>
          <LeaderboardTable leaderboard={initialLeaderboard} />
        </section>
      </div>
    );
  }

  // ── Signed-in loading / error states ───────────────────────────────────────
  if (loading) {
    return (
      <div className="glass-panel flex items-center justify-center gap-3 rounded-3xl px-6 py-16 text-zinc-300">
        <SpinnerIcon className="h-5 w-5 animate-spin text-emerald-400" />
        <span className="font-mono text-xs uppercase tracking-[0.14em]">
          Loading your Syndicate Referral Hub…
        </span>
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <div className="glass-panel rounded-3xl border-rose-500/35 px-6 py-8 text-center">
        <p className="font-display text-lg font-bold text-rose-200">Unable to load referrals</p>
        <p className="mt-1 text-sm text-zinc-400">{loadError}</p>
        <button
          type="button"
          onClick={() => void load()}
          className="mt-4 inline-flex h-10 cursor-pointer items-center rounded-xl border border-white/15 bg-white/[0.06] px-4 font-mono text-xs uppercase tracking-[0.14em] text-zinc-100"
        >
          Retry
        </button>
      </div>
    );
  }

  const currentTier = data.tier.current;
  const nextTier = data.tier.next;
  const progressPct = nextTier
    ? Math.min(
        100,
        Math.round(
          ((data.stats.qualifiedCount - currentTier.minQualified) /
            Math.max(1, nextTier.minQualified - currentTier.minQualified)) *
            100,
        ),
      )
    : 100;
  const claimableCents = BigInt(data.stats.claimableMilestoneCents);

  return (
    <div className="space-y-8">
      {/* Flash notification */}
      {flash ? (
        <div
          role={flash.tone === "err" ? "alert" : "status"}
          className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs font-medium ${
            flash.tone === "ok"
              ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-100"
              : "border-rose-500/40 bg-rose-500/15 text-rose-100"
          }`}
        >
          <span>{flash.text}</span>
          <button
            type="button"
            onClick={() => setFlash(null)}
            className="cursor-pointer font-mono text-[10px] uppercase tracking-[0.12em] opacity-70 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {/* Hero Share Command Center */}
      <section className="glass-panel relative overflow-hidden rounded-[28px] p-6 sm:p-7">
        <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-emerald-500/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-12 h-64 w-64 rounded-full bg-amber-500/10 blur-3xl" />

        <div className="relative grid gap-6 lg:grid-cols-[1.15fr_0.85fr]">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] ${tierBadgeStyle(currentTier.key)}`}
              >
                <CrownIcon className="h-3.5 w-3.5" />
                {currentTier.name}
              </span>
              {data.user.referredBy ? (
                <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 font-mono text-[10px] text-zinc-400">
                  Invited by <strong className="text-zinc-200">{data.user.referredBy.displayName}</strong>
                </span>
              ) : null}
            </div>

            <h1 className="mt-3 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
              Refer a Friend. <span className="text-gradient-hero">Build Your Syndicate.</span>
            </h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-zinc-400">
              Your friends get <strong className="text-emerald-300">{formatUsd(WELCOME_BONUS_CENTS)} FREE</strong>{" "}
              at signup + a <strong className="text-amber-200">25% First-Deposit Boost</strong> (up to{" "}
              {formatUsd(DEPOSIT_MATCH_CAP_CENTS)}). You earn{" "}
              <strong className="text-white">{formatUsd(currentTier.bountyCents)} cash</strong> per
              qualified friend +{" "}
              <strong className="text-emerald-300">
                {formatBpsPercent(currentTier.commissionBps)} lifetime commission
              </strong>{" "}
              on every settled duel they play!
            </p>

            {/* Tier progress bar */}
            <div className="mt-5 max-w-lg">
              <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.12em]">
                <span className="text-zinc-400">
                  {nextTier
                    ? `${data.tier.qualifiedToNext} more qualified friend${data.tier.qualifiedToNext === 1 ? "" : "s"} to unlock ${nextTier.name}`
                    : "Max Syndicate Tier Unlocked — Diamond VIP!"}
                </span>
                <span className="text-emerald-300">{progressPct}%</span>
              </div>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-white/[0.07]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-emerald-400 to-amber-300 transition-all duration-500"
                  style={{ width: `${Math.max(4, progressPct)}%` }}
                />
              </div>
            </div>
          </div>

          {/* Personal Invite Link & Vanity Code Box */}
          <div className="glass-inset flex flex-col justify-between rounded-2xl p-4 sm:p-5">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="hud-label text-emerald-300/90">Your Personal VIP Invite Link</span>
                <button
                  type="button"
                  onClick={() => {
                    setEditingCode((v) => !v);
                    setCodeError(null);
                  }}
                  className="cursor-pointer font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-amber-300 hover:underline"
                >
                  {editingCode ? "Cancel" : "Customize Code"}
                </button>
              </div>

              {editingCode ? (
                <form onSubmit={handleSaveVanityCode} className="mt-3 space-y-2.5">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={codeDraft}
                      onChange={(e) => setCodeDraft(e.target.value.toUpperCase())}
                      minLength={4}
                      maxLength={20}
                      placeholder="e.g. ACEVIP"
                      className="arena-input font-mono font-bold uppercase tracking-wider"
                    />
                    <button
                      type="submit"
                      disabled={codeBusy}
                      className="btn-shine inline-flex h-10 shrink-0 cursor-pointer items-center rounded-xl border border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 px-4 font-display text-xs font-bold text-emerald-950 disabled:opacity-50"
                    >
                      {codeBusy ? "Saving…" : "Save"}
                    </button>
                  </div>
                  {codeError ? <p className="text-xs text-rose-300">{codeError}</p> : null}
                  <p className="font-mono text-[10px] text-zinc-500">
                    4–20 characters (A–Z, 0–9, - or _). Your custom link updates immediately.
                  </p>
                </form>
              ) : (
                <>
                  <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-emerald-400/25 bg-black/50 px-3 py-2.5">
                    <code className="truncate font-mono text-xs font-semibold text-emerald-200">
                      {inviteUrl}
                    </code>
                    <button
                      type="button"
                      onClick={() => void copyText("link", inviteUrl)}
                      className="btn-shine inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-emerald-300/55 bg-emerald-500/20 px-3 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-emerald-100 transition hover:bg-emerald-500/35"
                    >
                      {copiedKey === "link" ? (
                        <CheckIcon className="h-3.5 w-3.5 text-emerald-300" />
                      ) : (
                        <CopyIcon className="h-3.5 w-3.5" />
                      )}
                      {copiedKey === "link" ? "Copied!" : "Copy Link"}
                    </button>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void copyText("code", referralCode)}
                      className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-200 transition hover:border-white/25 hover:bg-white/[0.08]"
                    >
                      {copiedKey === "code" ? (
                        <CheckIcon className="h-3.5 w-3.5 text-emerald-300" />
                      ) : (
                        <CopyIcon className="h-3.5 w-3.5" />
                      )}
                      Code: <span className="text-amber-200">{referralCode}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void copyText("pitch", sharePitch)}
                      className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-amber-200 transition hover:bg-amber-400/20"
                    >
                      {copiedKey === "pitch" ? (
                        <CheckIcon className="h-3.5 w-3.5 text-emerald-300" />
                      ) : (
                        <ShareIcon className="h-3.5 w-3.5" />
                      )}
                      {copiedKey === "pitch" ? "Pitch Copied!" : "Copy DM Pitch"}
                    </button>

                    <a
                      href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(sharePitch)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-300 transition hover:border-white/25 hover:bg-white/[0.08]"
                    >
                      Share on X
                    </a>
                  </div>
                </>
              )}
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-white/[0.06] pt-3 font-mono text-[10px] text-zinc-400">
              <span>Wallet Balance</span>
              <Link href="/dashboard" className="font-bold text-emerald-300 hover:underline">
                {formatUsd(data.user.wallet?.balanceCents ?? "0")} →
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* 4 KPI Cards */}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="glass-panel rounded-2xl px-4 py-4">
          <p className="hud-label text-emerald-300/80">Total Syndicate Earned</p>
          <p className="mono-tabular mt-2 font-display text-3xl font-bold text-emerald-300">
            {formatUsd(data.stats.totalReferrerEarnedCents)}
          </p>
          <p className="mt-1 font-mono text-[10px] text-zinc-500">
            Bounties {formatUsd(data.stats.bountyEarnedCents)} · Match {formatUsd(data.stats.commissionEarnedCents)}
          </p>
        </div>

        <div className="glass-panel-soft rounded-2xl px-4 py-4">
          <p className="hud-label text-amber-300/80">Qualified Squad</p>
          <p className="mono-tabular mt-2 font-display text-3xl font-bold text-white">
            {data.stats.qualifiedCount}
            <span className="ml-1.5 text-base font-normal text-zinc-500">
              / {data.stats.totalReferrals} invited
            </span>
          </p>
          <p className="mt-1 font-mono text-[10px] text-zinc-500">
            {data.stats.pendingCount} awaiting 1st {formatUsd(MIN_QUALIFYING_DEPOSIT_CENTS)}+ deposit
          </p>
        </div>

        <div className="glass-panel-soft rounded-2xl px-4 py-4">
          <p className="hud-label">Active Commission Rate</p>
          <p className="mono-tabular mt-2 font-display text-3xl font-bold text-amber-200">
            {formatBpsPercent(currentTier.commissionBps)}
          </p>
          <p className="mt-1 font-mono text-[10px] text-zinc-500">
            {formatUsd(currentTier.bountyCents)} bounty · {formatBpsPercent(currentTier.rakeDiscountBps)} VIP rakeback
          </p>
        </div>

        <div
          className={`rounded-2xl px-4 py-4 ${
            claimableCents > 0n
              ? "amber-pulse border border-yellow-400/50 bg-gradient-to-b from-yellow-400/20 to-amber-500/10"
              : "glass-panel-soft"
          }`}
        >
          <p className="hud-label text-yellow-300/90">Claimable Jackpots</p>
          <p className="mono-tabular mt-2 font-display text-3xl font-bold text-yellow-200">
            {formatUsd(claimableCents)}
          </p>
          <p className="mt-1 font-mono text-[10px] text-zinc-400">
            {claimableCents > 0n ? "Ready to claim below!" : `Claimed ${formatUsd(data.stats.milestoneEarnedCents)} so far`}
          </p>
        </div>
      </section>

      {/* Claimable Milestone Jackpot Chests */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="hud-label text-yellow-300/80">Milestone Cash Jackpots</p>
            <h2 className="mt-1 font-display text-xl font-bold text-white">
              Unlock up to $1,475 in instant lump-sum chests
            </h2>
          </div>
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-500">
            Instant wallet credit · zero wagering strings
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {data.milestones.map((m) => {
            const pct = Math.min(100, Math.round((data.stats.qualifiedCount / m.requiredQualified) * 100));
            const canClaim = m.unlocked && !m.claimed;
            return (
              <div
                key={m.key}
                className={`flex flex-col justify-between rounded-2xl border p-4 transition ${
                  canClaim
                    ? "amber-pulse border-yellow-400/55 bg-gradient-to-b from-yellow-400/15 to-black/40"
                    : m.claimed
                      ? "border-emerald-400/30 bg-emerald-500/[0.06]"
                      : "glass-panel-soft"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                      {m.requiredQualified} Qualified
                    </span>
                    {m.claimed ? (
                      <span className="inline-flex items-center gap-1 rounded-md border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-[9px] font-semibold uppercase text-emerald-200">
                        <CheckIcon className="h-3 w-3" />
                        Claimed
                      </span>
                    ) : canClaim ? (
                      <span className="inline-flex items-center gap-1 rounded-md border border-yellow-400/50 bg-yellow-400/20 px-2 py-0.5 font-mono text-[9px] font-semibold uppercase text-yellow-100">
                        <SparklesIcon className="h-3 w-3" />
                        Ready!
                      </span>
                    ) : (
                      <span className="font-mono text-[10px] text-zinc-500">
                        {data.stats.qualifiedCount}/{m.requiredQualified}
                      </span>
                    )}
                  </div>

                  <p className="mt-2 font-display text-base font-bold text-white">{m.title}</p>
                  <p className="mono-tabular mt-1 font-display text-2xl font-bold text-yellow-200">
                    +{formatUsd(m.rewardCents)}
                  </p>
                  <p className="mt-1 text-xs text-zinc-400">{m.subtitle}</p>
                </div>

                <div className="mt-4">
                  <div className="mb-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
                    <div
                      className={`h-full rounded-full ${
                        m.claimed ? "bg-emerald-400" : canClaim ? "bg-yellow-300" : "bg-amber-400/70"
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  {canClaim ? (
                    <button
                      type="button"
                      disabled={claimingKey === m.key}
                      onClick={() => void handleClaimMilestone(m.key, m.title, m.rewardCents)}
                      className="btn-shine inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-yellow-300/70 bg-gradient-to-b from-yellow-300 to-amber-500 px-3 font-display text-xs font-bold text-zinc-950 transition hover:from-yellow-200 hover:to-amber-400 disabled:opacity-50"
                    >
                      {claimingKey === m.key ? (
                        <SpinnerIcon className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <GiftIcon className="h-3.5 w-3.5" />
                      )}
                      {claimingKey === m.key ? "Claiming…" : `Claim ${formatUsd(m.rewardCents)}`}
                    </button>
                  ) : m.claimed ? (
                    <p className="text-center font-mono text-[10px] text-emerald-300/80">
                      Paid {m.claimedAt ? formatDate(m.claimedAt) : ""}
                    </p>
                  ) : (
                    <p className="text-center font-mono text-[10px] text-zinc-500">
                      {m.requiredQualified - data.stats.qualifiedCount} more to unlock
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Syndicate Tier Progression */}
      <section className="space-y-3">
        <div>
          <p className="hud-label text-emerald-300/80">Syndicate Tier Perks</p>
          <h2 className="mt-1 font-display text-xl font-bold text-white">
            Permanent rank upgrades for active referrers
          </h2>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {data.tier.allTiers.map((tier) => {
            const isCurrent = tier.key === currentTier.key;
            const unlocked = data.stats.qualifiedCount >= tier.minQualified;
            return (
              <div
                key={tier.key}
                className={`rounded-2xl border p-4 transition ${
                  isCurrent
                    ? "border-emerald-400/55 bg-emerald-500/[0.09] shadow-[0_0_32px_-12px_rgba(16,185,129,0.5)]"
                    : unlocked
                      ? "border-white/15 bg-white/[0.03]"
                      : "glass-panel-soft opacity-80"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] ${tierBadgeStyle(tier.key)}`}
                  >
                    {tier.name}
                  </span>
                  {isCurrent ? (
                    <span className="font-mono text-[9px] font-bold uppercase tracking-[0.14em] text-emerald-300">
                      Current
                    </span>
                  ) : null}
                </div>
                <p className="mt-2 font-mono text-[11px] text-zinc-400">
                  {tier.minQualified === 0 ? "0+ qualified" : `${tier.minQualified}+ qualified`}
                </p>
                <dl className="mt-3 space-y-1.5 border-t border-white/[0.06] pt-3 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-zinc-500">Cash bounty</dt>
                    <dd className="mono-tabular font-mono font-bold text-emerald-300">
                      {formatUsd(tier.bountyCents)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-zinc-500">Match share</dt>
                    <dd className="mono-tabular font-mono font-bold text-amber-200">
                      {formatBpsPercent(tier.commissionBps)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-zinc-500">VIP Rakeback</dt>
                    <dd className="mono-tabular font-mono font-bold text-zinc-100">
                      {formatBpsPercent(tier.rakeDiscountBps)}
                    </dd>
                  </div>
                </dl>
              </div>
            );
          })}
        </div>
      </section>

      {/* Interactive Calculator */}
      <EarningsCalculator />

      {/* Activity Tabs: Squad / Payouts / Leaderboard */}
      <section className="glass-panel-soft overflow-hidden rounded-[24px]">
        <div className="flex flex-wrap items-center gap-1 border-b border-white/[0.06] px-4 py-3 sm:px-5">
          {(
            [
              { id: "squad", label: `Referred Squad (${data.referrals.length})`, icon: UsersIcon },
              { id: "payouts", label: `Payout Ledger (${data.rewards.length})`, icon: BoltIcon },
              { id: "leaderboard", label: `Leaderboard (${data.leaderboard.length})`, icon: TrophyIcon },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3.5 py-2 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] transition ${
                  activeTab === tab.id
                    ? "bg-emerald-500/20 text-emerald-200 shadow-[inset_0_0_0_1px_rgba(16,185,129,0.35)]"
                    : "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {activeTab === "squad" ? (
          data.referrals.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <UsersIcon className="mx-auto h-7 w-7 text-zinc-600" />
              <p className="mt-2 font-display text-sm font-semibold text-zinc-200">
                Your Syndicate squad is ready to grow
              </p>
              <p className="mx-auto mt-1 max-w-md text-xs text-zinc-500">
                Share your invite link above. Every friend gets {formatUsd(WELCOME_BONUS_CENTS)} instant
                free play credit + 25% First-Deposit Boost, and you start earning lifetime cash on their duels.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] text-left text-sm">
                <thead>
                  <tr className="border-b border-white/[0.06] font-mono text-[9px] uppercase tracking-[0.16em] text-zinc-500">
                    <th className="px-5 py-3">Player</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="px-3 py-3">Joined</th>
                    <th className="px-3 py-3">Reward Events</th>
                    <th className="px-5 py-3 text-right">Earned For You</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.045]">
                  {data.referrals.map((friend) => (
                    <tr key={friend.id} className="transition hover:bg-white/[0.02]">
                      <td className="px-5 py-3.5 font-display font-semibold text-zinc-100">
                        {friend.displayName}
                      </td>
                      <td className="px-3 py-3.5">
                        {friend.qualifiedAt ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-emerald-200">
                            <CheckIcon className="h-3 w-3" />
                            Qualified · Earning
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-md border border-amber-400/35 bg-amber-400/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-amber-200">
                            Needs {formatUsd(MIN_QUALIFYING_DEPOSIT_CENTS)}+ Deposit
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3.5 font-mono text-[11px] text-zinc-400">
                        {formatDate(friend.joinedAt)}
                      </td>
                      <td className="mono-tabular px-3 py-3.5 font-mono text-xs text-zinc-300">
                        {friend.rewardEvents}
                      </td>
                      <td className="mono-tabular px-5 py-3.5 text-right font-mono font-bold text-emerald-300">
                        {formatUsd(friend.earnedForYouCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : null}

        {activeTab === "payouts" ? (
          data.rewards.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-zinc-500">
              No referral payouts yet. Share your link to start earning!
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[660px] text-left text-sm">
                <thead>
                  <tr className="border-b border-white/[0.06] font-mono text-[9px] uppercase tracking-[0.16em] text-zinc-500">
                    <th className="px-5 py-3">Reward Type</th>
                    <th className="px-3 py-3">Details</th>
                    <th className="px-3 py-3">Amount</th>
                    <th className="px-5 py-3 text-right">Credited</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.045]">
                  {data.rewards.map((reward) => (
                    <tr key={reward.id} className="transition hover:bg-white/[0.02]">
                      <td className="px-5 py-3.5">{rewardKindBadge(reward.kind)}</td>
                      <td className="px-3 py-3.5 text-xs text-zinc-300">{reward.description}</td>
                      <td className="mono-tabular px-3 py-3.5 font-mono font-bold text-emerald-300">
                        +{formatUsd(reward.amountCents)}
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono text-[11px] text-zinc-500">
                        {formatDate(reward.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : null}

        {activeTab === "leaderboard" ? (
          <LeaderboardTable leaderboard={data.leaderboard} currentUserId={data.user.id} />
        ) : null}
      </section>
    </div>
  );
}
