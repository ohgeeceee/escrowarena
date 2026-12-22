"use client";

import { useState, type FormEvent } from "react";

type FeedbackState = {
  tone: "success" | "error";
  message: string;
} | null;

type PromoDropCardProps = {
  onBalanceChange?: () => void;
};

function formatDollars(centsInput: string | number): string {
  const cents = typeof centsInput === "number" ? centsInput : Number(centsInput);
  if (!Number.isFinite(cents)) return "$0.00";
  return `$${(cents / 100).toFixed(2)}`;
}

export function PromoDropCard({ onBalanceChange }: PromoDropCardProps) {
  const [code, setCode] = useState("");
  const [claiming, setClaiming] = useState(false);
  const [rainingCents, setRainingCents] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<FeedbackState>(null);

  async function handleClaim(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = code.trim();
    if (!trimmed || claiming) return;

    setClaiming(true);
    setFeedback(null);

    try {
      const res = await fetch("/api/promo/claim", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: trimmed }),
      });
      const data = await res.json().catch(() => null);

      if (!res.ok) {
        setFeedback({
          tone: "error",
          message: data?.error?.message ?? "Could not redeem promo code.",
        });
        return;
      }

      setCode("");
      setFeedback({
        tone: "success",
        message: `Redeemed ${data.code} for ${formatDollars(data.amountCents)}!`,
      });
      onBalanceChange?.();
    } catch {
      setFeedback({
        tone: "error",
        message: "Network error while redeeming promo code.",
      });
    } finally {
      setClaiming(false);
    }
  }

  async function handleRain(amountCents: number) {
    if (rainingCents !== null) return;
    setRainingCents(amountCents);
    setFeedback(null);

    try {
      const res = await fetch("/api/chat/rain", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ amountCents }),
      });
      const data = await res.json().catch(() => null);

      if (!res.ok) {
        setFeedback({
          tone: "error",
          message: data?.error?.message ?? "Could not send chat rain.",
        });
        return;
      }

      setFeedback({
        tone: "success",
        message: `Rained ${formatDollars(data.totalPostedCents)} (${formatDollars(data.perUserCents)} each) on ${data.recipientCount} chatter${data.recipientCount === 1 ? "" : "s"}!`,
      });
      onBalanceChange?.();
    } catch {
      setFeedback({
        tone: "error",
        message: "Network error while sending chat rain.",
      });
    } finally {
      setRainingCents(null);
    }
  }

  return (
    <section className="rounded-2xl border border-white/10 bg-[#111114] p-5 shadow-xl shadow-black/40">
      <div className="flex items-start justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
            Arena Drops
          </span>
          <h3 className="mt-2 text-base font-semibold tracking-tight text-white">
            Promo Drops &amp; Chat Rain
          </h3>
          <p className="mt-0.5 text-xs text-zinc-400">
            Redeem a drop code or tip active global chatters from your available balance.
          </p>
        </div>
      </div>

      <form onSubmit={handleClaim} className="mt-4 flex flex-col gap-2 sm:flex-row">
        <input
          type="text"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="ENTER PROMO CODE"
          aria-label="Promo drop code"
          maxLength={64}
          disabled={claiming}
          className="flex-1 rounded-xl border border-white/10 bg-black/50 px-3.5 py-2.5 font-mono text-sm uppercase tracking-wider text-white placeholder:text-zinc-500 focus:border-emerald-400/60 focus:outline-none focus:ring-1 focus:ring-emerald-400/40 disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={claiming || code.trim().length < 2}
          className="inline-flex items-center justify-center rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-45"
        >
          {claiming ? "Claiming..." : "Redeem"}
        </button>
      </form>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3.5">
        <span className="text-xs font-medium text-zinc-400">Send Chat Rain (Global)</span>
        <div className="flex items-center gap-2">
          {[500, 1000].map((cents) => {
            const busy = rainingCents === cents;
            return (
              <button
                key={cents}
                type="button"
                onClick={() => handleRain(cents)}
                disabled={rainingCents !== null}
                className="inline-flex items-center gap-1 rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold tabular-nums text-amber-200 transition hover:border-amber-400/55 hover:bg-amber-500/20 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {busy ? "Raining..." : `Rain ${formatDollars(cents)}`}
              </button>
            );
          })}
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`mt-3 rounded-xl border px-3.5 py-2.5 text-xs font-medium tabular-nums ${
            feedback.tone === "success"
              ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-200"
              : "border-rose-400/30 bg-rose-500/10 text-rose-200"
          }`}
        >
          {feedback.message}
        </div>
      )}
    </section>
  );
}
