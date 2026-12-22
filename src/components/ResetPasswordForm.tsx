"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowRightIcon, CheckIcon, LockIcon, ShieldCheckIcon, SpinnerIcon } from "@/components/arena/icons";

type TokenCheck =
  | { state: "loading" }
  | { state: "invalid"; reason: string }
  | { state: "valid"; email: string; displayName: string; twoFactorEnabled: boolean };

export default function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token")?.trim() ?? "";

  const [check, setCheck] = useState<TokenCheck>({ state: "loading" });
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!token) {
      setCheck({ state: "invalid", reason: "Missing password reset token. Please request a new reset link." });
      return;
    }
    let active = true;
    fetch(`/api/auth/reset-password?token=${encodeURIComponent(token)}`, { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        if (data?.valid) {
          setCheck({
            state: "valid",
            email: data.email,
            displayName: data.displayName,
            twoFactorEnabled: Boolean(data.twoFactorEnabled),
          });
        } else {
          setCheck({
            state: "invalid",
            reason: data?.reason ?? "This reset link is invalid or has expired.",
          });
        }
      })
      .catch(() => {
        if (active) setCheck({ state: "invalid", reason: "Could not validate reset link." });
      });
    return () => {
      active = false;
    };
  }, [token]);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (newPassword.length < 8) {
      setError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, newPassword }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error?.message ?? `Could not reset password (${res.status})`);
        return;
      }
      setDone(true);
    } catch {
      setError("Network error while resetting your password.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-md">
      <div className="glass-panel overflow-hidden rounded-[26px]">
        <div className="border-b border-white/[0.06] px-6 py-5">
          <p className="hud-label text-emerald-300/80">Password Recovery</p>
          <h1 className="mt-1 font-display text-2xl font-bold text-white">Choose a new password</h1>
        </div>

        <div className="px-6 py-6">
          {check.state === "loading" ? (
            <div className="flex items-center justify-center gap-2.5 py-8 text-zinc-400">
              <SpinnerIcon className="h-4 w-4 animate-spin text-emerald-400" />
              <span className="font-mono text-xs uppercase tracking-[0.14em]">Verifying reset link…</span>
            </div>
          ) : check.state === "invalid" ? (
            <div className="space-y-4 text-center">
              <p className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
                {check.reason}
              </p>
              <Link
                href="/forgot-password"
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-4 font-display text-xs font-bold text-emerald-100 hover:bg-emerald-500/25"
              >
                Request a fresh reset link
                <ArrowRightIcon className="h-3.5 w-3.5" />
              </Link>
            </div>
          ) : done ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-emerald-400/35 bg-emerald-500/10 p-4">
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-300">
                    <CheckIcon className="h-3.5 w-3.5" />
                  </span>
                  <div className="text-xs leading-relaxed text-emerald-100">
                    <p className="font-semibold text-white">Password updated!</p>
                    <p className="mt-1">
                      All previous sessions for <strong>{check.email}</strong> have been signed out for safety.
                      {check.twoFactorEnabled
                        ? " Your 2FA protection remains active on sign-in."
                        : ""}
                    </p>
                  </div>
                </div>
              </div>
              <Link
                href="/login"
                className="btn-shine inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 px-5 font-display text-sm font-bold text-emerald-950"
              >
                <ShieldCheckIcon className="h-4 w-4" />
                Sign in with new password
              </Link>
            </div>
          ) : (
            <form onSubmit={onSubmit} className="space-y-4">
              <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-3.5 py-2.5 text-xs text-zinc-300">
                Resetting password for <strong className="text-white">{check.displayName}</strong>{" "}
                <span className="font-mono text-zinc-400">({check.email})</span>
              </div>

              <label className="block">
                <span className="hud-label mb-1.5 block">New Password</span>
                <input
                  type="password"
                  required
                  minLength={8}
                  maxLength={128}
                  autoComplete="new-password"
                  placeholder="At least 8 characters"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="arena-input"
                />
              </label>

              <label className="block">
                <span className="hud-label mb-1.5 block">Confirm New Password</span>
                <input
                  type="password"
                  required
                  minLength={8}
                  maxLength={128}
                  autoComplete="new-password"
                  placeholder="Re-enter your new password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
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
                {busy ? <SpinnerIcon className="h-4 w-4 animate-spin" /> : <LockIcon className="h-4 w-4" />}
                {busy ? "Updating password…" : "Save new password"}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
