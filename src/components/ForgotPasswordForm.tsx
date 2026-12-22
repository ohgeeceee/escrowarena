"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon, ShieldLockIcon, SpinnerIcon } from "@/components/arena/icons";

export default function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    message: string;
    deliveryMode: "smtp" | "dev-preview";
    devResetUrl: string | null;
  } | null>(null);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error?.message ?? `Could not process request (${res.status})`);
        return;
      }
      setResult({
        message: data.message,
        deliveryMode: data.deliveryMode,
        devResetUrl: data.devResetUrl ?? null,
      });
    } catch {
      setError("Network error while requesting password reset.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-md">
      <div className="glass-panel overflow-hidden rounded-[26px]">
        <div className="border-b border-white/[0.06] px-6 py-5">
          <p className="hud-label text-amber-300/90">Account Recovery</p>
          <h1 className="mt-1 font-display text-2xl font-bold text-white">Reset your password</h1>
          <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
            Enter your account email and we&apos;ll send a secure, single-use password reset link valid for 30 minutes.
          </p>
        </div>

        <div className="space-y-4 px-6 py-6">
          {result ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-emerald-400/35 bg-emerald-500/10 p-4">
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-300">
                    <CheckIcon className="h-3.5 w-3.5" />
                  </span>
                  <div className="text-xs leading-relaxed text-emerald-100">
                    <p className="font-semibold text-white">Reset link prepared</p>
                    <p className="mt-1 text-emerald-100/90">{result.message}</p>
                  </div>
                </div>
              </div>

              {result.devResetUrl ? (
                <div className="rounded-2xl border border-amber-400/35 bg-amber-400/10 p-4">
                  <p className="hud-label text-amber-200">Local Dev Email Preview</p>
                  <p className="mt-1.5 text-xs leading-relaxed text-amber-100/90">
                    No SMTP server is configured in <code className="rounded bg-black/40 px-1 py-0.5">.env</code>, so your reset link is surfaced here for testing:
                  </p>
                  <Link
                    href={result.devResetUrl}
                    className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-amber-300/50 bg-amber-400/20 px-4 py-2.5 font-display text-xs font-bold text-amber-100 transition hover:bg-amber-400/30"
                  >
                    Open Reset Password Page
                    <ArrowRightIcon className="h-3.5 w-3.5" />
                  </Link>
                </div>
              ) : null}

              <button
                type="button"
                onClick={() => {
                  setResult(null);
                  setEmail("");
                }}
                className="w-full cursor-pointer rounded-xl border border-white/10 bg-white/[0.04] py-2.5 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-300 transition hover:bg-white/[0.08]"
              >
                Send another reset link
              </button>
            </div>
          ) : (
            <form onSubmit={onSubmit} className="space-y-4">
              <label className="block">
                <span className="hud-label mb-1.5 block">Account Email</span>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="arena-input"
                />
              </label>

              {error ? (
                <p
                  role="alert"
                  className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
                >
                  {error}
                </p>
              ) : null}

              <button
                type="submit"
                disabled={busy}
                className="btn-shine inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 px-5 font-display text-sm font-bold text-emerald-950 shadow-[0_12px_34px_-12px_rgba(16,185,129,0.75)] transition hover:from-emerald-300 hover:to-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy ? <SpinnerIcon className="h-4 w-4 animate-spin" /> : <ShieldLockIcon className="h-4 w-4" />}
                {busy ? "Sending reset link…" : "Send password reset link"}
              </button>
            </form>
          )}
        </div>

        <div className="border-t border-white/[0.06] bg-black/20 px-6 py-4 text-center text-xs text-zinc-400">
          <Link href="/login" className="inline-flex items-center gap-1.5 font-semibold text-emerald-300 hover:underline">
            <ArrowLeftIcon className="h-3.5 w-3.5" />
            Back to Sign in
          </Link>
        </div>
      </div>
    </div>
  );
}
