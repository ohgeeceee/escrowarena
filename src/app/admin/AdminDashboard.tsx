"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckIcon, ShieldCheckIcon, SpinnerIcon } from "@/components/arena/icons";
import type { ApiKycSubmission, ApiPaymentMethod, ApiPaymentRequest, ApiUser } from "@/lib/client-types";
import { formatUsd, parseDollarsToCents } from "@/lib/money";

type AdminTransaction = {
  id: string;
  type: string;
  idempotencyKey: string;
  createdAt: string;
  metadata: Record<string, unknown> | null;
  entries: {
    id: string;
    account: string;
    amountCents: string;
    balanceAfterCents: string | null;
    user: { id: string; displayName: string; email: string } | null;
  }[];
};

type AdminSupportTicket = {
  id: string;
  subject: string;
  category: string;
  status: "OPEN" | "WAITING_USER" | "RESOLVED";
  escalated: boolean;
  guestEmail: string | null;
  guestName: string | null;
  createdAt: string;
  updatedAt: string;
  user: { id: string; displayName: string; email: string } | null;
  messages: {
    id: string;
    sender: "USER" | "AGENT" | "ADMIN";
    authorName: string;
    body: string;
    createdAt: string;
  }[];
};

type AdminOverviewPayload = {
  summary: {
    userCount: number;
    totalAvailableCents: string;
    totalLockedCents: string;
    platformRakeCents: string;
    platformTreasuryCents: string;
    pendingDepositCount: number;
    pendingDepositCents: string;
    pendingWithdrawalCount: number;
    pendingWithdrawalCents: string;
    openSupportCount?: number;
    pendingKycCount?: number;
    invariantsOk: boolean;
    invariantViolations: { check: string; rows: unknown[] }[];
    totalReferredUsers?: number;
    qualifiedReferrals?: number;
    totalReferralBonusesPaidCents?: string;
    totalReferralPayoutCount?: number;
  };
  users: (ApiUser & { role: "USER" | "ADMIN"; createdAt: string })[];
  paymentRequests: ApiPaymentRequest[];
  paymentMethods: ApiPaymentMethod[];
  recentTransactions: AdminTransaction[];
  supportTickets?: AdminSupportTicket[];
  kycSubmissions?: ApiKycSubmission[];
};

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

function StatusPill({ status }: { status: string }) {
  const styles: Record<string, string> = {
    PENDING: "border-amber-400/35 bg-amber-400/10 text-amber-200",
    APPROVED: "border-emerald-400/35 bg-emerald-500/15 text-emerald-200",
    REJECTED: "border-rose-400/35 bg-rose-500/15 text-rose-200",
    CANCELLED: "border-white/15 bg-white/[0.05] text-zinc-400",
  };
  return (
    <span
      className={`inline-flex rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] ${
        styles[status] ?? styles.CANCELLED
      }`}
    >
      {status}
    </span>
  );
}

export default function AdminDashboard({ currentAdminId }: { currentAdminId: string }) {
  const [data, setData] = useState<AdminOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [tab, setTab] = useState<"payments" | "kyc" | "support" | "users" | "methods" | "ledger">("payments");
  const [kycFilter, setKycFilter] = useState<"PENDING" | "ALL" | "VERIFIED" | "REJECTED">("PENDING");
  const [kycNotes, setKycNotes] = useState<Record<string, string>>({});
  const [kycBusyId, setKycBusyId] = useState<string | null>(null);
  const [ticketReplies, setTicketReplies] = useState<Record<string, string>>({});
  const [ticketBusyId, setTicketBusyId] = useState<string | null>(null);

  // Payment queue filter & per-row input state
  const [filter, setFilter] = useState<"PENDING" | "ALL" | "DEPOSIT" | "WITHDRAWAL">("PENDING");
  const [adminNotes, setAdminNotes] = useState<Record<string, string>>({});
  const [payoutRefs, setPayoutRefs] = useState<Record<string, string>>({});
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  // User search + inline adjust drawer
  const [userSearch, setUserSearch] = useState("");
  const [adjustUserId, setAdjustUserId] = useState<string | null>(null);
  const [adjustDirection, setAdjustDirection] = useState<"CREDIT" | "DEBIT">("CREDIT");
  const [adjustDollars, setAdjustDollars] = useState("10.00");
  const [adjustReason, setAdjustReason] = useState("");
  const [adjustBusy, setAdjustBusy] = useState(false);

  // Payment methods edit drafts
  const [methodDrafts, setMethodDrafts] = useState<
    Record<
      string,
      {
        label: string;
        accountHandle: string;
        instructions: string;
        enabled: boolean;
        minDollars: string;
        maxDollars: string;
      }
    >
  >({});
  const [savingMethodId, setSavingMethodId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/overview", { cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.error?.message ?? `Failed to load admin overview (${res.status})`);
        return;
      }
      const payload = body as AdminOverviewPayload;
      setData(payload);
      setError(null);
      setMethodDrafts((prev) => {
        const next = { ...prev };
        for (const m of payload.paymentMethods) {
          if (!next[m.id]) {
            next[m.id] = {
              label: m.label,
              accountHandle: m.accountHandle,
              instructions: m.instructions,
              enabled: m.enabled,
              minDollars: (Number(m.minCents) / 100).toFixed(2),
              maxDollars: (Number(m.maxCents) / 100).toFixed(2),
            };
          }
        }
        return next;
      });
    } catch {
      setError("Network error while loading admin panel.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleReview(req: ApiPaymentRequest, decision: "approve" | "reject") {
    setActionBusyId(req.id);
    setFlash(null);
    try {
      const res = await fetch(`/api/admin/payments/${req.id}/${decision}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          adminNote: adminNotes[req.id]?.trim() || undefined,
          payoutReference: decision === "approve" ? payoutRefs[req.id]?.trim() || undefined : undefined,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setFlash({ tone: "err", text: body?.error?.message ?? `Action failed (${res.status})` });
        return;
      }
      setFlash({
        tone: "ok",
        text:
          decision === "approve"
            ? req.type === "DEPOSIT"
              ? `Approved deposit of ${formatUsd(req.amountCents)} — wallet credited.`
              : `Marked withdrawal of ${formatUsd(req.amountCents)} as paid.`
            : req.type === "WITHDRAWAL"
              ? `Rejected withdrawal of ${formatUsd(req.amountCents)} — refunded to user.`
              : `Rejected deposit request of ${formatUsd(req.amountCents)}.`,
      });
      await load();
    } catch {
      setFlash({ tone: "err", text: "Network error while processing payment decision." });
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleAdjustSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!adjustUserId) return;
    setFlash(null);
    let absCents: bigint;
    try {
      absCents = parseDollarsToCents(adjustDollars);
    } catch {
      setFlash({ tone: "err", text: "Enter a valid dollar amount." });
      return;
    }
    const signedCents = adjustDirection === "CREDIT" ? absCents : -absCents;
    setAdjustBusy(true);
    try {
      const res = await fetch(`/api/admin/users/${adjustUserId}/adjust`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          amountCents: signedCents.toString(),
          reason: adjustReason.trim(),
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setFlash({ tone: "err", text: body?.error?.message ?? `Adjustment failed (${res.status})` });
        return;
      }
      setFlash({
        tone: "ok",
        text: `${adjustDirection === "CREDIT" ? "Credited" : "Debited"} ${formatUsd(absCents)} successfully.`,
      });
      setAdjustUserId(null);
      setAdjustReason("");
      await load();
    } catch {
      setFlash({ tone: "err", text: "Network error while adjusting balance." });
    } finally {
      setAdjustBusy(false);
    }
  }

  async function handleToggleRole(userId: string, currentRole: "USER" | "ADMIN") {
    setFlash(null);
    const nextRole = currentRole === "ADMIN" ? "USER" : "ADMIN";
    const res = await fetch(`/api/admin/users/${userId}/role`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ role: nextRole }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      setFlash({ tone: "err", text: body?.error?.message ?? "Could not update role." });
      return;
    }
    setFlash({ tone: "ok", text: `Updated role to ${nextRole}.` });
    await load();
  }

  async function handleReviewKyc(sub: ApiKycSubmission, decision: "approve" | "reject") {
    setKycBusyId(sub.id);
    setFlash(null);
    try {
      const res = await fetch(`/api/admin/kyc/${sub.id}/${decision}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          adminNote: kycNotes[sub.id]?.trim() || undefined,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setFlash({ tone: "err", text: body?.error?.message ?? `KYC action failed (${res.status})` });
        return;
      }
      setFlash({
        tone: "ok",
        text:
          decision === "approve"
            ? `Verified identity for ${sub.user?.displayName ?? sub.fullLegalName}.`
            : `Rejected KYC submission for ${sub.user?.displayName ?? sub.fullLegalName}.`,
      });
      await load();
    } catch {
      setFlash({ tone: "err", text: "Network error while reviewing KYC submission." });
    } finally {
      setKycBusyId(null);
    }
  }

  async function handleSaveMethod(methodId: string) {
    const draft = methodDrafts[methodId];
    if (!draft) return;
    setFlash(null);
    let minCents: bigint;
    let maxCents: bigint;
    try {
      minCents = parseDollarsToCents(draft.minDollars);
      maxCents = parseDollarsToCents(draft.maxDollars);
    } catch {
      setFlash({ tone: "err", text: "Enter valid min/max dollar amounts." });
      return;
    }
    setSavingMethodId(methodId);
    try {
      const res = await fetch(`/api/admin/payment-methods/${methodId}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          label: draft.label,
          accountHandle: draft.accountHandle,
          instructions: draft.instructions,
          enabled: draft.enabled,
          minCents: minCents.toString(),
          maxCents: maxCents.toString(),
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setFlash({ tone: "err", text: body?.error?.message ?? "Could not save payment method." });
        return;
      }
      setFlash({ tone: "ok", text: `Saved ${draft.label} payment instructions.` });
      await load();
    } finally {
      setSavingMethodId(null);
    }
  }

  if (loading) {
    return (
      <div className="glass-panel flex items-center justify-center gap-3 rounded-3xl px-6 py-16 text-zinc-300">
        <SpinnerIcon className="h-5 w-5 animate-spin text-amber-300" />
        <span className="font-mono text-xs uppercase tracking-[0.14em]">Loading admin console…</span>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="glass-panel rounded-3xl border-rose-500/35 px-6 py-8 text-center">
        <p className="font-display text-lg font-bold text-rose-200">Unable to load admin panel</p>
        <p className="mt-1 text-sm text-zinc-400">{error}</p>
      </div>
    );
  }

  const pendingTotal = data.summary.pendingDepositCount + data.summary.pendingWithdrawalCount;
  const filteredRequests = data.paymentRequests.filter((r) => {
    if (filter === "PENDING") return r.status === "PENDING";
    if (filter === "DEPOSIT") return r.type === "DEPOSIT";
    if (filter === "WITHDRAWAL") return r.type === "WITHDRAWAL";
    return true;
  });

  const q = userSearch.trim().toLowerCase();
  const filteredUsers = q
    ? data.users.filter(
        (u) => u.displayName.toLowerCase().includes(q) || u.email.toLowerCase().includes(q),
      )
    : data.users;

  return (
    <div className="space-y-7">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="hud-label text-amber-300/90">Admin Control Center</p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-white">
            Payments, Wallets &amp; Ledger
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] ${
              data.summary.invariantsOk
                ? "border-emerald-400/35 bg-emerald-500/10 text-emerald-200"
                : "border-rose-500/45 bg-rose-500/15 text-rose-200"
            }`}
          >
            <ShieldCheckIcon className="h-3.5 w-3.5" />
            {data.summary.invariantsOk
              ? "Ledger Invariants Healthy"
              : `${data.summary.invariantViolations.length} Invariant Alert(s)`}
          </span>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex h-10 cursor-pointer items-center rounded-xl border border-white/10 bg-white/[0.04] px-3.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-200 hover:bg-white/[0.08]"
          >
            Refresh
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <div className="glass-panel rounded-2xl px-4 py-3.5">
          <p className="hud-label text-amber-300/90">Pending Deposits</p>
          <p className="mono-tabular mt-1.5 font-display text-2xl font-bold text-amber-200">
            {formatUsd(data.summary.pendingDepositCents)}
          </p>
          <p className="mt-0.5 font-mono text-[10px] text-zinc-500">
            {data.summary.pendingDepositCount} awaiting approval
          </p>
        </div>
        <div className="glass-panel rounded-2xl px-4 py-3.5">
          <p className="hud-label text-amber-300/90">Pending Withdrawals</p>
          <p className="mono-tabular mt-1.5 font-display text-2xl font-bold text-amber-200">
            {formatUsd(data.summary.pendingWithdrawalCents)}
          </p>
          <p className="mt-0.5 font-mono text-[10px] text-zinc-500">
            {data.summary.pendingWithdrawalCount} awaiting payout
          </p>
        </div>
        <div className="glass-panel-soft rounded-2xl px-4 py-3.5">
          <p className="hud-label text-emerald-300/80">User Balances</p>
          <p className="mono-tabular mt-1.5 font-display text-2xl font-bold text-emerald-300">
            {formatUsd(data.summary.totalAvailableCents)}
          </p>
          <p className="mt-0.5 font-mono text-[10px] text-zinc-500">
            {data.summary.userCount} total accounts
          </p>
        </div>
        <div className="glass-panel-soft rounded-2xl px-4 py-3.5">
          <p className="hud-label">Locked Escrow</p>
          <p className="mono-tabular mt-1.5 font-display text-2xl font-bold text-zinc-100">
            {formatUsd(data.summary.totalLockedCents)}
          </p>
          <p className="mt-0.5 font-mono text-[10px] text-zinc-500">In open &amp; live tables</p>
        </div>
        <div className="glass-panel-soft rounded-2xl px-4 py-3.5">
          <p className="hud-label text-emerald-300/80">Platform Rake</p>
          <p className="mono-tabular mt-1.5 font-display text-2xl font-bold text-emerald-200">
            {formatUsd(data.summary.platformRakeCents)}
          </p>
          <p className="mt-0.5 font-mono text-[10px] text-zinc-500">Lifetime house fees</p>
        </div>
        <div className="glass-panel-soft rounded-2xl px-4 py-3.5">
          <p className="hud-label text-amber-300/80">Referral Payouts</p>
          <p className="mono-tabular mt-1.5 font-display text-2xl font-bold text-amber-200">
            {formatUsd(data.summary.totalReferralBonusesPaidCents ?? "0")}
          </p>
          <p className="mt-0.5 font-mono text-[10px] text-zinc-500">
            {data.summary.qualifiedReferrals ?? 0}/{data.summary.totalReferredUsers ?? 0} qualified
          </p>
        </div>
      </section>

      {flash ? (
        <div
          role={flash.tone === "err" ? "alert" : "status"}
          className={`rounded-2xl border px-4 py-3 text-sm ${
            flash.tone === "ok"
              ? "border-emerald-400/35 bg-emerald-500/10 text-emerald-200"
              : "border-rose-500/40 bg-rose-500/10 text-rose-200"
          }`}
        >
          {flash.text}
        </div>
      ) : null}

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            { id: "payments", label: `Payment Queue (${pendingTotal} pending)` },
            { id: "kyc", label: `Identity KYC (${data.summary.pendingKycCount ?? 0} pending)` },
            { id: "support", label: `Support Desk (${data.summary.openSupportCount ?? 0} open)` },
            { id: "users", label: `Users & Wallets (${data.users.length})` },
            { id: "methods", label: `Deposit Methods (${data.paymentMethods.length})` },
            { id: "ledger", label: "Ledger Audit" },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`cursor-pointer rounded-xl border px-4 py-2.5 font-mono text-[11px] font-semibold uppercase tracking-[0.13em] transition ${
              tab === item.id
                ? "border-amber-400/50 bg-amber-400/15 text-amber-100"
                : "border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:border-white/20 hover:text-zinc-200"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* TAB 1: PAYMENT QUEUE */}
      {tab === "payments" ? (
        <section className="glass-panel overflow-hidden rounded-[24px]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-5 py-3.5">
            <h2 className="font-display text-base font-bold text-white">Deposit &amp; Withdrawal Requests</h2>
            <div className="flex flex-wrap gap-1">
              {(["PENDING", "ALL", "DEPOSIT", "WITHDRAWAL"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilter(f)}
                  className={`cursor-pointer rounded-lg px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] transition ${
                    filter === f
                      ? "bg-white/15 text-white"
                      : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200"
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          {filteredRequests.length === 0 ? (
            <p className="px-5 py-12 text-center text-sm text-zinc-500">
              No payment requests match this filter.
            </p>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {filteredRequests.map((req) => {
                const pending = req.status === "PENDING";
                const busy = actionBusyId === req.id;
                return (
                  <div key={req.id} className="p-5 transition hover:bg-white/[0.015]">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.12em] ${
                              req.type === "DEPOSIT"
                                ? "border-emerald-400/35 bg-emerald-500/15 text-emerald-200"
                                : "border-amber-400/35 bg-amber-400/15 text-amber-200"
                            }`}
                          >
                            {req.type}
                          </span>
                          <StatusPill status={req.status} />
                          <span className="font-mono text-xs text-zinc-400">{req.method}</span>
                          <span className="font-mono text-[11px] text-zinc-500">
                            {formatDate(req.createdAt)}
                          </span>
                        </div>
                        <p className="font-display text-lg font-bold text-white">
                          <span className="mono-tabular text-emerald-300">{formatUsd(req.amountCents)}</span>{" "}
                          <span className="text-sm font-normal text-zinc-400">
                            — {req.user?.displayName ?? "User"} ({req.user?.email ?? req.userId.slice(0, 8)})
                          </span>
                        </p>
                        <p className="font-mono text-xs text-zinc-300">
                          <span className="text-zinc-500">
                            {req.type === "DEPOSIT" ? "Payment Ref:" : "Payout Destination:"}
                          </span>{" "}
                          {req.reference}
                        </p>
                        {req.userNote ? (
                          <p className="text-xs text-zinc-400">
                            <span className="text-zinc-500">User note:</span> {req.userNote}
                          </p>
                        ) : null}
                        {!pending && (req.adminNote || req.payoutReference || req.reviewedBy) ? (
                          <p className="text-xs text-zinc-400">
                            Reviewed by {req.reviewedBy?.displayName ?? "Admin"}
                            {req.reviewedAt ? ` on ${formatDate(req.reviewedAt)}` : ""}
                            {req.payoutReference ? ` · Payout TX: ${req.payoutReference}` : ""}
                            {req.adminNote ? ` · Note: ${req.adminNote}` : ""}
                          </p>
                        ) : null}
                      </div>

                      {pending ? (
                        <div className="flex w-full flex-col gap-2 sm:w-auto sm:min-w-[320px]">
                          {req.type === "WITHDRAWAL" ? (
                            <input
                              type="text"
                              placeholder="Payout TX / confirmation # (optional)"
                              value={payoutRefs[req.id] ?? ""}
                              onChange={(e) =>
                                setPayoutRefs((prev) => ({ ...prev, [req.id]: e.target.value }))
                              }
                              className="arena-input h-9 text-xs"
                            />
                          ) : null}
                          <input
                            type="text"
                            placeholder="Admin note or rejection reason (optional)"
                            value={adminNotes[req.id] ?? ""}
                            onChange={(e) =>
                              setAdminNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                            }
                            className="arena-input h-9 text-xs"
                          />
                          <div className="flex gap-2">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleReview(req, "approve")}
                              className="inline-flex h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 px-3 font-display text-xs font-bold text-emerald-950 transition hover:from-emerald-300 hover:to-emerald-500 disabled:opacity-50"
                            >
                              {busy ? <SpinnerIcon className="h-3.5 w-3.5 animate-spin" /> : <CheckIcon className="h-3.5 w-3.5" />}
                              {req.type === "DEPOSIT" ? "Approve & Credit" : "Mark Paid"}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleReview(req, "reject")}
                              className="inline-flex h-9 cursor-pointer items-center justify-center rounded-xl border border-rose-400/40 bg-rose-500/15 px-3.5 font-display text-xs font-bold text-rose-200 transition hover:bg-rose-500/25 disabled:opacity-50"
                            >
                              {req.type === "WITHDRAWAL" ? "Reject & Refund" : "Reject"}
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      {/* TAB 1A: IDENTITY VERIFICATION (KYC) QUEUE */}
      {tab === "kyc" ? (
        <section className="glass-panel overflow-hidden rounded-[24px]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-5 py-3.5">
            <div>
              <p className="hud-label text-emerald-300/80">Identity Verification Queue</p>
              <h2 className="mt-0.5 font-display text-base font-bold text-white">
                Player KYC Submissions ({(data.kycSubmissions ?? []).length})
              </h2>
            </div>
            <div className="flex flex-wrap gap-1">
              {(["PENDING", "ALL", "VERIFIED", "REJECTED"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setKycFilter(f)}
                  className={`cursor-pointer rounded-lg px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] transition ${
                    kycFilter === f
                      ? "bg-white/15 text-white"
                      : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-200"
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          {(() => {
            const list = (data.kycSubmissions ?? []).filter((s) =>
              kycFilter === "ALL" ? true : s.status === kycFilter,
            );
            if (list.length === 0) {
              return (
                <p className="px-5 py-12 text-center text-sm text-zinc-500">
                  No identity verification submissions match this filter.
                </p>
              );
            }
            return (
              <div className="divide-y divide-white/[0.06]">
                {list.map((sub) => {
                  const isPending = sub.status === "PENDING";
                  const busy = kycBusyId === sub.id;
                  return (
                    <div key={sub.id} className="space-y-4 p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <StatusPill status={sub.status === "VERIFIED" ? "APPROVED" : sub.status} />
                            <span className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] text-zinc-300">
                              {sub.documentType.replace("_", " ")} · ••••{sub.documentNumberLast4}
                            </span>
                            <span className="font-mono text-[11px] text-zinc-500">
                              {formatDate(sub.createdAt)}
                            </span>
                          </div>
                          <h3 className="mt-1.5 font-display text-base font-bold text-white">
                            {sub.fullLegalName}
                          </h3>
                          <p className="font-mono text-xs text-zinc-400">
                            Account: {sub.user?.displayName} ({sub.user?.email}) · DOB: {sub.dateOfBirth} · Country: {sub.country}
                          </p>
                          {sub.userNote ? (
                            <p className="mt-1 text-xs text-zinc-300">User note: {sub.userNote}</p>
                          ) : null}
                          {sub.adminNote ? (
                            <p className="mt-1 text-xs text-amber-200/90">
                              Admin note: {sub.adminNote}
                              {sub.reviewedBy ? ` (by ${sub.reviewedBy.displayName})` : ""}
                            </p>
                          ) : null}
                        </div>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-3">
                        {sub.documentFrontData ? (
                          <div className="glass-inset rounded-xl p-2.5">
                            <p className="hud-label mb-1.5">Front of ID</p>
                            <a href={sub.documentFrontData} target="_blank" rel="noreferrer">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={sub.documentFrontData}
                                alt="Front of ID"
                                className="h-36 w-full rounded-lg border border-white/10 object-cover transition hover:opacity-90"
                              />
                            </a>
                          </div>
                        ) : null}
                        {sub.documentBackData ? (
                          <div className="glass-inset rounded-xl p-2.5">
                            <p className="hud-label mb-1.5">Back of ID</p>
                            <a href={sub.documentBackData} target="_blank" rel="noreferrer">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={sub.documentBackData}
                                alt="Back of ID"
                                className="h-36 w-full rounded-lg border border-white/10 object-cover transition hover:opacity-90"
                              />
                            </a>
                          </div>
                        ) : null}
                        {sub.selfieData ? (
                          <div className="glass-inset rounded-xl p-2.5">
                            <p className="hud-label mb-1.5">Selfie with ID</p>
                            <a href={sub.selfieData} target="_blank" rel="noreferrer">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={sub.selfieData}
                                alt="Selfie with ID"
                                className="h-36 w-full rounded-lg border border-white/10 object-cover transition hover:opacity-90"
                              />
                            </a>
                          </div>
                        ) : null}
                      </div>

                      {isPending ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            placeholder="Optional approval note / required rejection reason…"
                            value={kycNotes[sub.id] ?? ""}
                            onChange={(e) =>
                              setKycNotes((prev) => ({ ...prev, [sub.id]: e.target.value }))
                            }
                            className="arena-input h-9 flex-1 text-xs"
                          />
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleReviewKyc(sub, "approve")}
                            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 px-4 font-display text-xs font-bold text-emerald-950 disabled:opacity-50"
                          >
                            <CheckIcon className="h-3.5 w-3.5" />
                            Approve &amp; Verify
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleReviewKyc(sub, "reject")}
                            className="inline-flex h-9 cursor-pointer items-center rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
                          >
                            Reject
                          </button>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </section>
      ) : null}

      {/* TAB 1B: SUPPORT DESK */}
      {tab === "support" ? (
        <section className="glass-panel overflow-hidden rounded-[24px]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-5 py-4">
            <div>
              <p className="hud-label text-amber-300/85">support@escrowarena.com</p>
              <h2 className="mt-0.5 font-display text-base font-bold text-white">
                Support Tickets ({(data.supportTickets ?? []).length})
              </h2>
            </div>
          </div>

          {(data.supportTickets ?? []).length === 0 ? (
            <p className="px-5 py-12 text-center text-sm text-zinc-500">
              No support tickets yet. User escalations from the Support Widget appear here.
            </p>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {(data.supportTickets ?? []).map((t) => {
                const busy = ticketBusyId === t.id;
                const who = t.user
                  ? `${t.user.displayName} (${t.user.email})`
                  : `${t.guestName ?? "Guest"} (${t.guestEmail ?? "no email"})`;
                return (
                  <div key={t.id} className="space-y-3 p-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] ${
                              t.status === "RESOLVED"
                                ? "border-emerald-400/35 bg-emerald-500/15 text-emerald-200"
                                : t.status === "WAITING_USER"
                                  ? "border-sky-400/35 bg-sky-500/15 text-sky-200"
                                  : "border-amber-400/40 bg-amber-400/15 text-amber-200"
                            }`}
                          >
                            {t.status.replace("_", " ")}
                          </span>
                          <span className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] text-zinc-400">
                            {t.category}
                          </span>
                          <span className="font-mono text-[11px] text-zinc-500">{formatDate(t.updatedAt)}</span>
                        </div>
                        <h3 className="mt-1.5 font-display text-base font-bold text-white">{t.subject}</h3>
                        <p className="font-mono text-xs text-zinc-400">{who}</p>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setTicketBusyId(t.id);
                          try {
                            const next = t.status === "RESOLVED" ? "OPEN" : "RESOLVED";
                            const res = await fetch(`/api/admin/support/${t.id}/status`, {
                              method: "PATCH",
                              headers: { "content-type": "application/json" },
                              body: JSON.stringify({ status: next }),
                            });
                            if (res.ok) {
                              setFlash({ tone: "ok", text: `Ticket marked ${next}.` });
                              await load();
                            }
                          } finally {
                            setTicketBusyId(null);
                          }
                        }}
                        className="cursor-pointer rounded-xl border border-white/15 bg-white/[0.05] px-3 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-200 hover:bg-white/[0.1] disabled:opacity-50"
                      >
                        {t.status === "RESOLVED" ? "Reopen" : "Mark Resolved"}
                      </button>
                    </div>

                    <div className="space-y-2">
                      {t.messages.map((m) => (
                        <div
                          key={m.id}
                          className={`rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${
                            m.sender === "ADMIN"
                              ? "border-amber-400/30 bg-amber-400/10 text-amber-100"
                              : m.sender === "USER"
                                ? "border-emerald-400/25 bg-emerald-500/10 text-emerald-100"
                                : "border-white/[0.07] bg-black/30 text-zinc-400"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 font-mono text-[10px] opacity-75">
                            <span>{m.authorName}</span>
                            <span>{formatDate(m.createdAt)}</span>
                          </div>
                          <p className="mt-1 whitespace-pre-wrap">{m.body}</p>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <input
                        type="text"
                        placeholder="Reply as support@escrowarena.com…"
                        value={ticketReplies[t.id] ?? ""}
                        onChange={(e) =>
                          setTicketReplies((prev) => ({ ...prev, [t.id]: e.target.value }))
                        }
                        className="arena-input h-9 flex-1 text-xs"
                      />
                      <button
                        type="button"
                        disabled={busy || !(ticketReplies[t.id] ?? "").trim()}
                        onClick={async () => {
                          const body = (ticketReplies[t.id] ?? "").trim();
                          if (!body) return;
                          setTicketBusyId(t.id);
                          setFlash(null);
                          try {
                            const res = await fetch(`/api/admin/support/${t.id}/reply`, {
                              method: "POST",
                              headers: { "content-type": "application/json" },
                              body: JSON.stringify({ body, nextStatus: "WAITING_USER" }),
                            });
                            if (res.ok) {
                              setTicketReplies((prev) => ({ ...prev, [t.id]: "" }));
                              setFlash({ tone: "ok", text: "Reply sent to user ticket." });
                              await load();
                            } else {
                              setFlash({ tone: "err", text: "Failed to send support reply." });
                            }
                          } finally {
                            setTicketBusyId(null);
                          }
                        }}
                        className="inline-flex h-9 cursor-pointer items-center rounded-xl border border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 px-4 font-display text-xs font-bold text-emerald-950 disabled:opacity-50"
                      >
                        Send Reply
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      {/* TAB 2: USERS & WALLETS */}
      {tab === "users" ? (
        <section className="glass-panel overflow-hidden rounded-[24px]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-4">
            <h2 className="font-display text-base font-bold text-white">Users &amp; Wallets</h2>
            <input
              type="search"
              placeholder="Search name or email…"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              className="arena-input h-9 w-full max-w-xs text-xs"
            />
          </div>

          {adjustUserId ? (
            <form
              onSubmit={handleAdjustSubmit}
              className="border-b border-amber-400/25 bg-amber-400/[0.05] px-5 py-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-display text-sm font-bold text-amber-200">
                  Manual Wallet Adjustment —{" "}
                  {data.users.find((u) => u.id === adjustUserId)?.displayName}
                </p>
                <button
                  type="button"
                  onClick={() => setAdjustUserId(null)}
                  className="cursor-pointer font-mono text-[10px] uppercase tracking-[0.12em] text-zinc-400 hover:text-zinc-200"
                >
                  Close
                </button>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-[auto_150px_1fr_auto]">
                <div className="flex rounded-xl border border-white/10 bg-black/30 p-1">
                  {(["CREDIT", "DEBIT"] as const).map((dir) => (
                    <button
                      key={dir}
                      type="button"
                      onClick={() => setAdjustDirection(dir)}
                      className={`cursor-pointer rounded-lg px-3 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] ${
                        adjustDirection === dir
                          ? dir === "CREDIT"
                            ? "bg-emerald-500/25 text-emerald-200"
                            : "bg-rose-500/25 text-rose-200"
                          : "text-zinc-400"
                      }`}
                    >
                      {dir}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={adjustDollars}
                  onChange={(e) => setAdjustDollars(e.target.value)}
                  placeholder="10.00"
                  className="arena-input mono-tabular h-10 font-mono text-sm"
                />
                <input
                  type="text"
                  required
                  minLength={3}
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  placeholder="Audit reason (required, e.g. Promo credit / manual correction)"
                  className="arena-input h-10 text-xs"
                />
                <button
                  type="submit"
                  disabled={adjustBusy}
                  className="inline-flex h-10 cursor-pointer items-center justify-center rounded-xl border border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 px-4 font-display text-xs font-bold text-emerald-950 disabled:opacity-50"
                >
                  {adjustBusy ? "Posting…" : "Post Adjustment"}
                </button>
              </div>
            </form>
          ) : null}

          <div className="overflow-x-auto">
            <table className="w-full min-w-[740px] text-left text-sm">
              <thead>
                <tr className="border-b border-white/[0.06] font-mono text-[9px] uppercase tracking-[0.16em] text-zinc-500">
                  <th className="px-5 py-3">User</th>
                  <th className="px-3 py-3">Role</th>
                  <th className="px-3 py-3">Available</th>
                  <th className="px-3 py-3">Locked</th>
                  <th className="px-3 py-3">Joined</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.045]">
                {filteredUsers.map((u) => (
                  <tr key={u.id} className="transition hover:bg-white/[0.02]">
                    <td className="px-5 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="font-display font-semibold text-zinc-100">{u.displayName}</p>
                        {u.kycStatus === "VERIFIED" ? (
                          <span className="rounded border border-emerald-400/40 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-emerald-200">
                            KYC ✓
                          </span>
                        ) : u.kycStatus === "PENDING" ? (
                          <span className="rounded border border-amber-400/40 bg-amber-400/15 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-amber-200">
                            KYC Pending
                          </span>
                        ) : null}
                        {u.twoFactorEnabled ? (
                          <span className="rounded border border-sky-400/35 bg-sky-500/15 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-sky-200">
                            2FA
                          </span>
                        ) : null}
                      </div>
                      <p className="font-mono text-[11px] text-zinc-500">{u.email}</p>
                    </td>
                    <td className="px-3 py-3">
                      <span
                        className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] ${
                          u.role === "ADMIN"
                            ? "border-amber-400/35 bg-amber-400/15 text-amber-200"
                            : "border-white/10 bg-white/[0.04] text-zinc-400"
                        }`}
                      >
                        {u.role}
                      </span>
                    </td>
                    <td className="mono-tabular px-3 py-3 font-mono font-bold text-emerald-300">
                      {formatUsd(u.wallet?.balanceCents ?? "0")}
                    </td>
                    <td className="mono-tabular px-3 py-3 font-mono text-amber-200/90">
                      {formatUsd(u.wallet?.lockedCents ?? "0")}
                    </td>
                    <td className="px-3 py-3 font-mono text-[11px] text-zinc-500">
                      {formatDate(u.createdAt)}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setAdjustUserId(u.id);
                            setAdjustDirection("CREDIT");
                            setAdjustDollars("25.00");
                            setAdjustReason("");
                          }}
                          className="cursor-pointer rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-emerald-200 hover:bg-emerald-500/20"
                        >
                          Adjust $
                        </button>
                        {u.id !== currentAdminId ? (
                          <button
                            type="button"
                            onClick={() => void handleToggleRole(u.id, u.role)}
                            className="cursor-pointer rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-300 hover:bg-white/[0.1]"
                          >
                            {u.role === "ADMIN" ? "Demote" : "Make Admin"}
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {/* TAB 3: PAYMENT METHODS */}
      {tab === "methods" ? (
        <section className="grid gap-4 lg:grid-cols-2">
          {data.paymentMethods.map((m) => {
            const draft = methodDrafts[m.id];
            if (!draft) return null;
            return (
              <div key={m.id} className="glass-panel rounded-2xl p-5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="hud-label text-amber-300/80">{m.code}</p>
                    <h3 className="font-display text-base font-bold text-white">{draft.label}</h3>
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-2 font-mono text-[11px] text-zinc-300">
                    <input
                      type="checkbox"
                      checked={draft.enabled}
                      onChange={(e) =>
                        setMethodDrafts((prev) => ({
                          ...prev,
                          [m.id]: { ...draft, enabled: e.target.checked },
                        }))
                      }
                      className="h-4 w-4 accent-emerald-400"
                    />
                    Enabled
                  </label>
                </div>

                <div className="mt-4 space-y-3">
                  <label className="block">
                    <span className="hud-label mb-1 block">Display Label</span>
                    <input
                      type="text"
                      value={draft.label}
                      onChange={(e) =>
                        setMethodDrafts((prev) => ({ ...prev, [m.id]: { ...draft, label: e.target.value } }))
                      }
                      className="arena-input h-9 text-xs"
                    />
                  </label>
                  <label className="block">
                    <span className="hud-label mb-1 block">Receiving Handle / Wallet Address</span>
                    <input
                      type="text"
                      value={draft.accountHandle}
                      onChange={(e) =>
                        setMethodDrafts((prev) => ({
                          ...prev,
                          [m.id]: { ...draft, accountHandle: e.target.value },
                        }))
                      }
                      className="arena-input h-9 font-mono text-xs"
                    />
                  </label>
                  <label className="block">
                    <span className="hud-label mb-1 block">Instructions Shown to Users</span>
                    <textarea
                      rows={2}
                      value={draft.instructions}
                      onChange={(e) =>
                        setMethodDrafts((prev) => ({
                          ...prev,
                          [m.id]: { ...draft, instructions: e.target.value },
                        }))
                      }
                      className="arena-input py-2 text-xs"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block">
                      <span className="hud-label mb-1 block">Min Deposit ($)</span>
                      <input
                        type="text"
                        value={draft.minDollars}
                        onChange={(e) =>
                          setMethodDrafts((prev) => ({
                            ...prev,
                            [m.id]: { ...draft, minDollars: e.target.value },
                          }))
                        }
                        className="arena-input mono-tabular h-9 font-mono text-xs"
                      />
                    </label>
                    <label className="block">
                      <span className="hud-label mb-1 block">Max Deposit ($)</span>
                      <input
                        type="text"
                        value={draft.maxDollars}
                        onChange={(e) =>
                          setMethodDrafts((prev) => ({
                            ...prev,
                            [m.id]: { ...draft, maxDollars: e.target.value },
                          }))
                        }
                        className="arena-input mono-tabular h-9 font-mono text-xs"
                      />
                    </label>
                  </div>

                  <button
                    type="button"
                    disabled={savingMethodId === m.id}
                    onClick={() => void handleSaveMethod(m.id)}
                    className="inline-flex h-9 cursor-pointer items-center justify-center rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-4 font-display text-xs font-bold text-emerald-100 hover:bg-emerald-500/25 disabled:opacity-50"
                  >
                    {savingMethodId === m.id ? "Saving…" : "Save Payment Method"}
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      ) : null}

      {/* TAB 4: LEDGER AUDIT */}
      {tab === "ledger" ? (
        <section className="glass-panel overflow-hidden rounded-[24px]">
          <div className="border-b border-white/[0.06] px-5 py-4">
            <h2 className="font-display text-base font-bold text-white">
              Double-Entry Ledger Audit Log (Latest {data.recentTransactions.length})
            </h2>
          </div>
          {data.recentTransactions.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-zinc-500">No ledger transactions yet.</p>
          ) : (
            <div className="divide-y divide-white/[0.05]">
              {data.recentTransactions.map((tx) => (
                <div key={tx.id} className="px-5 py-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded-md border border-white/10 bg-white/[0.05] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-200">
                        {tx.type}
                      </span>
                      <span className="font-mono text-[11px] text-zinc-500">{tx.idempotencyKey}</span>
                    </div>
                    <span className="font-mono text-[11px] text-zinc-500">{formatDate(tx.createdAt)}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {tx.entries.map((e) => {
                      const amt = BigInt(e.amountCents);
                      const pos = amt > 0n;
                      return (
                        <span
                          key={e.id}
                          className="rounded-lg border border-white/[0.07] bg-black/30 px-2.5 py-1 font-mono text-[11px]"
                        >
                          <span className="text-zinc-400">
                            {e.user ? e.user.displayName : e.account}
                            {e.user ? ` (${e.account === "USER_LOCKED" ? "locked" : "avail"})` : ""}:{" "}
                          </span>
                          <span className={pos ? "font-bold text-emerald-300" : "font-bold text-rose-300"}>
                            {pos ? "+" : "-"}
                            {formatUsd(pos ? amt : -amt)}
                          </span>
                        </span>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}
