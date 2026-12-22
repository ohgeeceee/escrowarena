"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { TableShareMenu } from "@/components/TableShareControls";
import { PromoDropCard } from "@/components/PromoDropCard";
import VipProgressCard from "@/components/VipProgressCard";
import {
  ArrowRightIcon,
  CheckIcon,
  CopyIcon,
  CrownIcon,
  GameGlyph,
  GiftIcon,
  LockIcon,
  ShieldCheckIcon,
  SpinnerIcon,
} from "@/components/arena/icons";
import type { ApiLedgerEntry, ApiPaymentMethod, ApiPaymentRequest, ApiUser } from "@/lib/client-types";
import { getGameDef } from "@/lib/games";
import { formatUsd, parseDollarsToCents } from "@/lib/money";
import { formatBpsPercent } from "@/lib/referrals";
import type { GameType } from "@/types/domain";

type DashboardTableRow = {
  id: string;
  hostId: string;
  opponentId: string | null;
  gameType: GameType;
  format: "BO1" | "BO3";
  wagerCents: string;
  state: string;
  createdAt: string;
  host: { id: string; displayName: string };
  opponent: { id: string; displayName: string } | null;
  match: {
    id: string;
    hostScore: number;
    opponentScore: number;
    potCents: string;
    rakeCents: string;
    winnerId: string | null;
    endReason: string | null;
  } | null;
};

type DashboardPayload = {
  user: ApiUser & { role: "USER" | "ADMIN" };
  stats: {
    pendingDepositsCents: string;
    pendingWithdrawalsCents: string;
  };
  referral?: {
    code: string;
    tierKey: "BRONZE" | "SILVER" | "GOLD" | "DIAMOND";
    tierName: string;
    bountyCents: string;
    commissionBps: string;
    totalReferrals: number;
    qualifiedReferrals: number;
    totalEarnedCents: string;
    claimableMilestoneCents: string;
  };
  paymentMethods: ApiPaymentMethod[];
  paymentRequests: ApiPaymentRequest[];
  ledgerEntries: ApiLedgerEntry[];
  tables: DashboardTableRow[];
};

const DEPOSIT_PRESETS = ["10.00", "25.00", "50.00", "100.00", "250.00"] as const;

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    PENDING: "border-amber-400/35 bg-amber-400/10 text-amber-200",
    APPROVED: "border-emerald-400/35 bg-emerald-500/15 text-emerald-200",
    REJECTED: "border-rose-400/35 bg-rose-500/15 text-rose-200",
    CANCELLED: "border-white/15 bg-white/[0.05] text-zinc-400",
  };
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] ${
        styles[status] ?? styles.CANCELLED
      }`}
    >
      {status}
    </span>
  );
}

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

export default function UserDashboard() {
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"requests" | "ledger" | "tables">("requests");

  // Deposit form state
  const [depMethod, setDepMethod] = useState("");
  const [depAmount, setDepAmount] = useState("25.00");
  const [depRef, setDepRef] = useState("");
  const [depNote, setDepNote] = useState("");
  const [depBusy, setDepBusy] = useState(false);
  const [depError, setDepError] = useState<string | null>(null);
  const [depSuccess, setDepSuccess] = useState<string | null>(null);
  const [copiedHandle, setCopiedHandle] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);

  // Withdrawal form state
  const [wdMethod, setWdMethod] = useState("ZELLE");
  const [wdAmount, setWdAmount] = useState("");
  const [wdDest, setWdDest] = useState("");
  const [wdNote, setWdNote] = useState("");
  const [wdBusy, setWdBusy] = useState(false);
  const [wdError, setWdError] = useState<string | null>(null);
  const [wdSuccess, setWdSuccess] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/wallet/me", { cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setLoadError(body?.error?.message ?? `Failed to load dashboard (${res.status})`);
        return;
      }
      const payload = body as DashboardPayload;
      setData(payload);
      setLoadError(null);
      setDepMethod((prev) => prev || payload.paymentMethods[0]?.code || "");
      setWdMethod((prev) => prev || payload.paymentMethods[0]?.code || "ZELLE");
    } catch {
      setLoadError("Network error while loading your wallet.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const selectedMethod = data?.paymentMethods.find((m) => m.code === depMethod) ?? data?.paymentMethods[0] ?? null;
  const balanceCents = BigInt(data?.user.wallet?.balanceCents ?? "0");
  const lockedCents = BigInt(data?.user.wallet?.lockedCents ?? "0");

  async function copyAccountHandle() {
    if (!selectedMethod) return;
    try {
      await navigator.clipboard.writeText(selectedMethod.accountHandle);
      setCopiedHandle(true);
      window.setTimeout(() => setCopiedHandle(false), 1600);
    } catch {
      /* clipboard unavailable */
    }
  }

  async function copyReferralInvite() {
    if (!data?.referral?.code) return;
    try {
      const url = `${window.location.origin}/r/${data.referral.code}`;
      await navigator.clipboard.writeText(url);
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 1800);
    } catch {
      /* clipboard unavailable */
    }
  }

  async function submitDeposit(e: React.FormEvent) {
    e.preventDefault();
    setDepError(null);
    setDepSuccess(null);
    if (!selectedMethod) {
      setDepError("No payment methods are currently enabled.");
      return;
    }
    let cents: bigint;
    try {
      cents = parseDollarsToCents(depAmount);
    } catch {
      setDepError("Enter a valid dollar amount (e.g. 25 or 50.00).");
      return;
    }
    setDepBusy(true);
    try {
      const res = await fetch("/api/wallet/deposits", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          amountCents: cents.toString(),
          method: selectedMethod.code,
          reference: depRef.trim(),
          userNote: depNote.trim() || undefined,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setDepError(body?.error?.message ?? `Could not submit deposit (${res.status})`);
        return;
      }
      setDepRef("");
      setDepNote("");
      setDepSuccess(
        `Deposit request for ${formatUsd(cents)} submitted! Once an admin verifies your payment, your wallet will be credited.`,
      );
      setActiveTab("requests");
      await load();
    } catch {
      setDepError("Network error while submitting deposit.");
    } finally {
      setDepBusy(false);
    }
  }

  async function submitWithdrawal(e: React.FormEvent) {
    e.preventDefault();
    setWdError(null);
    setWdSuccess(null);
    let cents: bigint;
    try {
      cents = parseDollarsToCents(wdAmount);
    } catch {
      setWdError("Enter a valid dollar amount.");
      return;
    }
    if (cents > balanceCents) {
      setWdError(`Amount exceeds your available balance (${formatUsd(balanceCents)}).`);
      return;
    }
    setWdBusy(true);
    try {
      const res = await fetch("/api/wallet/withdrawals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          amountCents: cents.toString(),
          method: wdMethod,
          reference: wdDest.trim(),
          userNote: wdNote.trim() || undefined,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setWdError(body?.error?.message ?? `Could not submit withdrawal (${res.status})`);
        return;
      }
      setWdAmount("");
      setWdDest("");
      setWdNote("");
      setWdSuccess(
        `Withdrawal request for ${formatUsd(cents)} queued! Funds are reserved until an admin completes payout (or you cancel).`,
      );
      setActiveTab("requests");
      await load();
    } catch {
      setWdError("Network error while submitting withdrawal.");
    } finally {
      setWdBusy(false);
    }
  }

  async function handleCancelWithdrawal(requestId: string) {
    setCancellingId(requestId);
    try {
      const res = await fetch(`/api/wallet/withdrawals/${requestId}/cancel`, { method: "POST" });
      if (res.ok) {
        await load();
      }
    } finally {
      setCancellingId(null);
    }
  }

  if (loading) {
    return (
      <div className="glass-panel flex items-center justify-center gap-3 rounded-3xl px-6 py-16 text-zinc-300">
        <SpinnerIcon className="h-5 w-5 animate-spin text-emerald-400" />
        <span className="font-mono text-xs uppercase tracking-[0.14em]">Loading your wallet &amp; panel…</span>
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <div className="glass-panel rounded-3xl border-rose-500/35 px-6 py-8 text-center">
        <p className="font-display text-lg font-bold text-rose-200">Unable to load dashboard</p>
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

  return (
    <div className="space-y-8">
      {/* Page title */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="hud-label text-emerald-300/80">User Panel · Wallet</p>
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-3xl font-bold tracking-tight text-white">
              Welcome back, {data.user.displayName}
            </h1>
            {data.user.kycStatus === "VERIFIED" ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/45 bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-emerald-200">
                <ShieldCheckIcon className="h-3 w-3" />
                Verified
              </span>
            ) : null}
          </div>
          <p className="mt-1 font-mono text-xs text-zinc-500">{data.user.email}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/account"
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-200 transition hover:border-emerald-400/40 hover:bg-emerald-500/10 hover:text-emerald-100"
          >
            <LockIcon className="h-3.5 w-3.5 text-emerald-300" />
            Profile &amp; Security
          </Link>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex h-10 cursor-pointer items-center rounded-xl border border-white/10 bg-white/[0.04] px-3.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-300 transition hover:border-white/25 hover:bg-white/[0.08]"
          >
            Refresh
          </button>
          <Link
            href="/#create-table"
            className="btn-shine inline-flex h-10 items-center gap-1.5 rounded-xl border border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 px-4 font-display text-xs font-bold text-emerald-950 transition hover:from-emerald-300 hover:to-emerald-500"
          >
            Open a table
            <ArrowRightIcon className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {/* Security & Verification Quick Prompt */}
      {!data.user.twoFactorEnabled || data.user.kycStatus !== "VERIFIED" ? (
        <section className="glass-panel-soft flex flex-wrap items-center justify-between gap-3 rounded-2xl border-emerald-400/20 px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-300">
            <ShieldCheckIcon className="h-5 w-5 shrink-0 text-emerald-300" />
            <div>
              <p className="font-display text-sm font-bold text-white">Protect &amp; Verify Your Account</p>
              <p className="mt-0.5 text-zinc-400">
                {!data.user.twoFactorEnabled && data.user.kycStatus !== "VERIFIED"
                  ? "Enable 2FA authenticator protection so you never lose your account, and verify your identity for a Verified badge."
                  : !data.user.twoFactorEnabled
                    ? "Enable 2FA (Authenticator App + backup recovery codes) to protect your wallet."
                    : data.user.kycStatus === "PENDING"
                      ? "Your identity verification is currently under admin review."
                      : "Verify your identity to earn a Verified shield badge and faster account recovery."}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!data.user.twoFactorEnabled ? (
              <Link
                href="/account?tab=security"
                className="inline-flex h-9 items-center rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-emerald-100 hover:bg-emerald-500/25"
              >
                Enable 2FA
              </Link>
            ) : null}
            {data.user.kycStatus !== "VERIFIED" ? (
              <Link
                href="/account?tab=verify"
                className="inline-flex h-9 items-center rounded-xl border border-amber-400/35 bg-amber-400/10 px-3.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-amber-100 hover:bg-amber-400/20"
              >
                {data.user.kycStatus === "PENDING" ? "KYC Status" : "Verify Identity"}
              </Link>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* Balance KPI Cards */}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="glass-panel rounded-2xl px-4 py-4">
          <p className="hud-label text-emerald-300/80">Available Balance</p>
          <p className="mono-tabular mt-2 font-display text-3xl font-bold text-emerald-300">
            {formatUsd(balanceCents)}
          </p>
          <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.12em] text-zinc-500">
            Ready to wager or withdraw
          </p>
        </div>
        <div className="glass-panel-soft rounded-2xl px-4 py-4">
          <p className="hud-label text-amber-300/80">Locked in Escrow</p>
          <p className="mono-tabular mt-2 font-display text-3xl font-bold text-amber-200">
            {formatUsd(lockedCents)}
          </p>
          <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.12em] text-zinc-500">
            Active open tables &amp; duels
          </p>
        </div>
        <div className="glass-panel-soft rounded-2xl px-4 py-4">
          <p className="hud-label">Pending Deposits</p>
          <p className="mono-tabular mt-2 font-display text-2xl font-bold text-zinc-100">
            {formatUsd(data.stats.pendingDepositsCents)}
          </p>
          <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.12em] text-zinc-500">
            Awaiting admin verification
          </p>
        </div>
        <div className="glass-panel-soft rounded-2xl px-4 py-4">
          <p className="hud-label">Pending Withdrawals</p>
          <p className="mono-tabular mt-2 font-display text-2xl font-bold text-zinc-100">
            {formatUsd(data.stats.pendingWithdrawalsCents)}
          </p>
          <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.12em] text-zinc-500">
            Reserved for payout
          </p>
        </div>
      </section>

      {/* Syndicate Refer-a-Friend Quick Strip */}
      {data.referral ? (
        <section className="glass-panel-soft relative overflow-hidden rounded-2xl border-amber-400/25 px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3.5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-400/40 bg-amber-400/15 text-amber-300">
                <CrownIcon className="h-5 w-5" />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-display text-sm font-bold text-white">
                    {data.referral.tierName} · Code{" "}
                    <span className="font-mono text-amber-200">{data.referral.code}</span>
                  </p>
                  {BigInt(data.referral.claimableMilestoneCents) > 0n ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-yellow-400/50 bg-yellow-400/20 px-2 py-0.5 font-mono text-[9px] font-bold uppercase text-yellow-100">
                      <GiftIcon className="h-3 w-3" />
                      {formatUsd(data.referral.claimableMilestoneCents)} Jackpot Ready!
                    </span>
                  ) : null}
                </div>
                <p className="mt-0.5 font-mono text-[11px] text-zinc-400">
                  Earn{" "}
                  <span className="text-emerald-300">{formatUsd(data.referral.bountyCents)}</span>{" "}
                  per qualified friend +{" "}
                  <span className="text-amber-200">
                    {formatBpsPercent(data.referral.commissionBps)} lifetime
                  </span>{" "}
                  · Earned so far:{" "}
                  <strong className="text-white">{formatUsd(data.referral.totalEarnedCents)}</strong>{" "}
                  ({data.referral.qualifiedReferrals}/{data.referral.totalReferrals} qualified)
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void copyReferralInvite()}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-emerald-100 transition hover:bg-emerald-500/25"
              >
                {copiedInvite ? (
                  <CheckIcon className="h-3.5 w-3.5 text-emerald-300" />
                ) : (
                  <CopyIcon className="h-3.5 w-3.5" />
                )}
                {copiedInvite ? "Invite Copied!" : "Copy Invite Link"}
              </button>
              <Link
                href="/referrals"
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-400/15 px-3.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-amber-100 transition hover:bg-amber-400/25"
              >
                Referral Hub
                <ArrowRightIcon className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        </section>
      ) : null}

      {/* VIP Rank & Promo Drops */}
      <section className="mb-6 grid gap-6 lg:grid-cols-2">
        <VipProgressCard onClaimed={() => void load()} />
        <PromoDropCard onBalanceChange={() => void load()} />
      </section>

      {/* Deposit & Withdraw Cards */}
      <section className="grid gap-6 lg:grid-cols-2">
        {/* Load Wallet (Deposit) */}
        <form onSubmit={submitDeposit} className="glass-panel overflow-hidden rounded-[24px]">
          <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
            <div>
              <p className="hud-label text-emerald-300/80">Add Funds</p>
              <h2 className="mt-0.5 font-display text-lg font-bold text-white">Load Wallet</h2>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-emerald-200">
              <ShieldCheckIcon className="h-3 w-3" />
              Admin Verified
            </span>
          </div>

          <div className="space-y-4 p-5">
            {/* Method selector */}
            <div>
              <span className="hud-label mb-2 block">1. Choose Payment Method</span>
              <div className="flex flex-wrap gap-1.5">
                {data.paymentMethods.map((m) => {
                  const active = selectedMethod?.code === m.code;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setDepMethod(m.code);
                        setDepError(null);
                      }}
                      className={`cursor-pointer rounded-xl border px-3 py-2 font-mono text-[11px] font-semibold transition ${
                        active
                          ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-100"
                          : "border-white/10 bg-black/25 text-zinc-400 hover:border-white/25 hover:text-zinc-200"
                      }`}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Instructions box */}
            {selectedMethod ? (
              <div className="glass-inset rounded-2xl p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="hud-label text-amber-300/90">Send {selectedMethod.label} Payment To</span>
                  <span className="font-mono text-[10px] text-zinc-500">
                    {formatUsd(selectedMethod.minCents)} – {formatUsd(selectedMethod.maxCents)}
                  </span>
                </div>
                <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/40 px-3 py-2">
                  <code className="truncate font-mono text-sm font-semibold text-emerald-200">
                    {selectedMethod.accountHandle}
                  </code>
                  <button
                    type="button"
                    onClick={copyAccountHandle}
                    className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-white/10 bg-white/[0.06] px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-200 transition hover:bg-white/[0.12]"
                  >
                    {copiedHandle ? <CheckIcon className="h-3 w-3 text-emerald-300" /> : <CopyIcon className="h-3 w-3" />}
                    {copiedHandle ? "Copied" : "Copy"}
                  </button>
                </div>
                <p className="mt-2.5 text-xs leading-relaxed text-zinc-400">{selectedMethod.instructions}</p>
              </div>
            ) : (
              <p className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 text-xs text-amber-200">
                Deposits are temporarily paused by the administrator.
              </p>
            )}

            {/* Amount */}
            <div>
              <label className="block">
                <span className="hud-label mb-1.5 block">2. Amount Sent (USD)</span>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm text-zinc-500">
                    $
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    value={depAmount}
                    onChange={(e) => setDepAmount(e.target.value)}
                    className="arena-input mono-tabular pl-7 font-mono font-semibold"
                  />
                </div>
              </label>
              <div className="mt-2 grid grid-cols-5 gap-1.5">
                {DEPOSIT_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setDepAmount(preset)}
                    className={`h-8 cursor-pointer rounded-lg border font-mono text-[10px] font-semibold transition ${
                      depAmount === preset
                        ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-200"
                        : "border-white/[0.08] bg-white/[0.02] text-zinc-400 hover:border-white/20 hover:text-zinc-200"
                    }`}
                  >
                    ${Number(preset).toFixed(0)}
                  </button>
                ))}
              </div>
            </div>

            {/* Reference & note */}
            <label className="block">
              <span className="hud-label mb-1.5 block">3. Payment Reference / TX ID / Sender Handle</span>
              <input
                type="text"
                required
                minLength={3}
                maxLength={160}
                placeholder="e.g. Zelle confirmation #, $Cashtag, or 0x TX hash"
                value={depRef}
                onChange={(e) => setDepRef(e.target.value)}
                className="arena-input"
              />
            </label>

            <label className="block">
              <span className="hud-label mb-1.5 block">Optional Note</span>
              <input
                type="text"
                maxLength={300}
                placeholder="Any extra details for the admin reviewing your deposit"
                value={depNote}
                onChange={(e) => setDepNote(e.target.value)}
                className="arena-input"
              />
            </label>

            {depError ? (
              <p role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                {depError}
              </p>
            ) : null}
            {depSuccess ? (
              <p className="rounded-xl border border-emerald-400/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
                {depSuccess}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={depBusy || !selectedMethod}
              className="btn-shine inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 px-5 font-display text-sm font-bold text-emerald-950 shadow-[0_12px_34px_-12px_rgba(16,185,129,0.75)] transition hover:from-emerald-300 hover:to-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {depBusy ? <SpinnerIcon className="h-4 w-4 animate-spin" /> : null}
              {depBusy ? "Submitting payment…" : "Submit Deposit Payment"}
            </button>
          </div>
        </form>

        {/* Withdraw Funds */}
        <form onSubmit={submitWithdrawal} className="glass-panel overflow-hidden rounded-[24px]">
          <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
            <div>
              <p className="hud-label text-amber-300/80">Cash Out</p>
              <h2 className="mt-0.5 font-display text-lg font-bold text-white">Request Withdrawal</h2>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/25 bg-amber-400/10 px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-amber-200">
              <LockIcon className="h-3 w-3" />
              Reserved on Submit
            </span>
          </div>

          <div className="space-y-4 p-5">
            <p className="text-xs leading-relaxed text-zinc-400">
              Requested withdrawal funds are immediately reserved from your available balance so they cannot be
              wagered while pending. If you cancel or an admin rejects the request, 100% is refunded automatically.
            </p>

            <label className="block">
              <span className="hud-label mb-1.5 block">Payout Method</span>
              <select
                value={wdMethod}
                onChange={(e) => setWdMethod(e.target.value)}
                className="arena-select arena-input"
              >
                {(data.paymentMethods.length > 0
                  ? data.paymentMethods
                  : [
                      { code: "ZELLE", label: "Zelle" },
                      { code: "CASHAPP", label: "Cash App" },
                      { code: "VENMO", label: "Venmo" },
                      { code: "CRYPTO_USDC", label: "Crypto (USDC / USDT)" },
                      { code: "BANK_TRANSFER", label: "Bank Transfer" },
                    ]
                ).map((m) => (
                  <option key={m.code} value={m.code} className="bg-[#141417]">
                    {m.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="hud-label mb-1.5 flex items-center justify-between">
                <span>Amount (USD)</span>
                <button
                  type="button"
                  onClick={() => setWdAmount((Number(balanceCents) / 100).toFixed(2))}
                  className="cursor-pointer font-mono text-[10px] uppercase tracking-[0.12em] text-amber-300 hover:underline"
                >
                  Max {formatUsd(balanceCents)}
                </button>
              </span>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm text-zinc-500">
                  $
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  placeholder="0.00"
                  value={wdAmount}
                  onChange={(e) => setWdAmount(e.target.value)}
                  className="arena-input mono-tabular pl-7 font-mono font-semibold"
                />
              </div>
            </label>

            <label className="block">
              <span className="hud-label mb-1.5 block">Your Payout Destination</span>
              <input
                type="text"
                required
                minLength={3}
                maxLength={160}
                placeholder="Your Zelle email/phone, $Cashtag, @Venmo, or wallet address"
                value={wdDest}
                onChange={(e) => setWdDest(e.target.value)}
                className="arena-input"
              />
            </label>

            <label className="block">
              <span className="hud-label mb-1.5 block">Optional Note</span>
              <input
                type="text"
                maxLength={300}
                placeholder="Network preference (e.g. Base USDC) or instructions"
                value={wdNote}
                onChange={(e) => setWdNote(e.target.value)}
                className="arena-input"
              />
            </label>

            {wdError ? (
              <p role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                {wdError}
              </p>
            ) : null}
            {wdSuccess ? (
              <p className="rounded-xl border border-emerald-400/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
                {wdSuccess}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={wdBusy || balanceCents < 100n}
              className="inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-amber-400/45 bg-amber-400/15 px-5 font-display text-sm font-bold text-amber-100 transition hover:border-amber-300/70 hover:bg-amber-400/25 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {wdBusy ? <SpinnerIcon className="h-4 w-4 animate-spin" /> : null}
              {wdBusy ? "Reserving funds…" : "Request Withdrawal"}
            </button>
          </div>
        </form>
      </section>

      {/* Activity Tabs */}
      <section className="glass-panel-soft overflow-hidden rounded-[24px]">
        <div className="flex flex-wrap items-center gap-1 border-b border-white/[0.06] px-4 py-3 sm:px-5">
          {(
            [
              { id: "requests", label: `Payment Requests (${data.paymentRequests.length})` },
              { id: "ledger", label: `Ledger History (${data.ledgerEntries.length})` },
              { id: "tables", label: `My Tables & Matches (${data.tables.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`cursor-pointer rounded-xl px-3.5 py-2 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] transition ${
                activeTab === tab.id
                  ? "bg-emerald-500/20 text-emerald-200 shadow-[inset_0_0_0_1px_rgba(16,185,129,0.35)]"
                  : "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {activeTab === "requests" ? (
          data.paymentRequests.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-zinc-500">
              No deposit or withdrawal requests yet. Submit a payment above to load your wallet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead>
                  <tr className="border-b border-white/[0.06] font-mono text-[9px] uppercase tracking-[0.16em] text-zinc-500">
                    <th className="px-5 py-3">Type</th>
                    <th className="px-3 py-3">Method</th>
                    <th className="px-3 py-3">Amount</th>
                    <th className="px-3 py-3">Reference / Destination</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="px-3 py-3">Submitted</th>
                    <th className="px-5 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.045]">
                  {data.paymentRequests.map((req) => (
                    <tr key={req.id} className="transition hover:bg-white/[0.02]">
                      <td className="px-5 py-3.5">
                        <span
                          className={`font-mono text-[11px] font-semibold ${
                            req.type === "DEPOSIT" ? "text-emerald-300" : "text-amber-300"
                          }`}
                        >
                          {req.type}
                        </span>
                      </td>
                      <td className="px-3 py-3.5 font-mono text-xs text-zinc-300">{req.method}</td>
                      <td className="mono-tabular px-3 py-3.5 font-mono font-bold text-zinc-100">
                        {formatUsd(req.amountCents)}
                      </td>
                      <td className="max-w-[240px] px-3 py-3.5">
                        <p className="truncate font-mono text-xs text-zinc-200">{req.reference}</p>
                        {req.adminNote ? (
                          <p className="mt-0.5 truncate text-[11px] text-amber-200/80">
                            Admin: {req.adminNote}
                          </p>
                        ) : null}
                        {req.payoutReference ? (
                          <p className="mt-0.5 truncate font-mono text-[10px] text-emerald-300/80">
                            Payout TX: {req.payoutReference}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-3 py-3.5">
                        <StatusBadge status={req.status} />
                      </td>
                      <td className="px-3 py-3.5 font-mono text-[11px] text-zinc-400">
                        {formatDate(req.createdAt)}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        {req.type === "WITHDRAWAL" && req.status === "PENDING" ? (
                          <button
                            type="button"
                            disabled={cancellingId === req.id}
                            onClick={() => void handleCancelWithdrawal(req.id)}
                            className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-rose-400/35 bg-rose-500/10 px-2.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-50"
                          >
                            {cancellingId === req.id ? "Refunding…" : "Cancel & Refund"}
                          </button>
                        ) : (
                          <span className="font-mono text-[10px] text-zinc-600">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : null}

        {activeTab === "ledger" ? (
          data.ledgerEntries.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-zinc-500">No ledger postings yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead>
                  <tr className="border-b border-white/[0.06] font-mono text-[9px] uppercase tracking-[0.16em] text-zinc-500">
                    <th className="px-5 py-3">Transaction</th>
                    <th className="px-3 py-3">Account</th>
                    <th className="px-3 py-3">Amount</th>
                    <th className="px-3 py-3">Balance After</th>
                    <th className="px-5 py-3 text-right">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.045]">
                  {data.ledgerEntries.map((entry) => {
                    const amt = BigInt(entry.amountCents);
                    const positive = amt > 0n;
                    return (
                      <tr key={entry.id} className="transition hover:bg-white/[0.02]">
                        <td className="px-5 py-3 font-mono text-xs font-semibold text-zinc-200">
                          {entry.transaction.type === "REFERRAL_BONUS" ? (
                            <span className="inline-flex items-center gap-1 rounded-md border border-amber-400/35 bg-amber-400/10 px-2 py-0.5 text-[10px] text-amber-200">
                              REFERRAL BONUS
                            </span>
                          ) : (
                            entry.transaction.type
                          )}
                        </td>
                        <td className="px-3 py-3 font-mono text-[11px] text-zinc-400">{entry.account}</td>
                        <td
                          className={`mono-tabular px-3 py-3 font-mono font-bold ${
                            positive ? "text-emerald-300" : "text-rose-300"
                          }`}
                        >
                          {positive ? "+" : "-"}
                          {formatUsd(positive ? amt : -amt)}
                        </td>
                        <td className="mono-tabular px-3 py-3 font-mono text-xs text-zinc-300">
                          {entry.balanceAfterCents !== null ? formatUsd(entry.balanceAfterCents) : "—"}
                        </td>
                        <td className="px-5 py-3 text-right font-mono text-[11px] text-zinc-500">
                          {formatDate(entry.createdAt)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : null}

        {activeTab === "tables" ? (
          data.tables.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-zinc-500">
              You haven&apos;t hosted or joined any tables yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead>
                  <tr className="border-b border-white/[0.06] font-mono text-[9px] uppercase tracking-[0.16em] text-zinc-500">
                    <th className="px-5 py-3">Game</th>
                    <th className="px-3 py-3">Matchup</th>
                    <th className="px-3 py-3">Wager</th>
                    <th className="px-3 py-3">State</th>
                    <th className="px-5 py-3 text-right">Links</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.045]">
                  {data.tables.map((t) => {
                    const won = t.match?.winnerId === data.user.id;
                    const lost = t.match?.winnerId && t.match.winnerId !== data.user.id;
                    return (
                      <tr key={t.id} className="transition hover:bg-white/[0.02]">
                        <td className="px-5 py-3">
                          <span className="inline-flex items-center gap-1.5 text-zinc-200">
                            <GameGlyph game={t.gameType} className="h-4 w-4 text-emerald-300" />
                            {getGameDef(t.gameType).shortName} · {t.format}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-xs text-zinc-300">
                          {t.host.displayName} vs {t.opponent?.displayName ?? "Open seat"}
                          {t.match ? (
                            <span className="ml-2 font-mono text-[11px] text-zinc-500">
                              ({t.match.hostScore}-{t.match.opponentScore})
                            </span>
                          ) : null}
                        </td>
                        <td className="mono-tabular px-3 py-3 font-mono text-zinc-200">
                          {formatUsd(t.wagerCents)}
                        </td>
                        <td className="px-3 py-3">
                          <span
                            className={`font-mono text-[10px] font-semibold uppercase tracking-[0.12em] ${
                              won
                                ? "text-emerald-300"
                                : lost
                                  ? "text-rose-300"
                                  : t.state === "IN_PROGRESS" || t.state === "OPEN"
                                    ? "text-amber-200"
                                    : "text-zinc-400"
                            }`}
                          >
                            {won ? "WON" : lost ? "LOST" : t.state}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-right">
                          <div className="inline-flex items-center gap-2">
                            {t.state !== "CANCELLED" && t.state !== "EXPIRED" ? (
                              <TableShareMenu
                                size="sm"
                                context={{
                                  tableId: t.id,
                                  gameType: t.gameType,
                                  format: t.format,
                                  wagerCents: t.wagerCents,
                                  hostName: t.host.displayName,
                                  opponentName: t.opponent?.displayName ?? null,
                                  state: t.state,
                                  hostScore: t.match?.hostScore ?? null,
                                  opponentScore: t.match?.opponentScore ?? null,
                                  isHost: t.hostId === data.user.id,
                                }}
                              />
                            ) : null}
                            <Link
                              href={`/tables/${t.id}`}
                              className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-200 hover:bg-white/[0.1]"
                            >
                              Table
                            </Link>
                            {t.state === "COMPLETED" ? (
                              <Link
                                href={`/verify/${t.id}`}
                                className="rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-emerald-200 hover:bg-emerald-500/20"
                              >
                                Verify
                              </Link>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : null}
      </section>
    </div>
  );
}
