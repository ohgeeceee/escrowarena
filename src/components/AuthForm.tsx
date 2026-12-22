"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { ArrowLeftIcon, LockIcon, ShieldCheckIcon, SpinnerIcon } from "@/components/arena/icons";

function safeNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/dashboard";
  return raw;
}

export default function AuthForm({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = safeNextPath(searchParams.get("next"));

  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 2FA challenge step (login only)
  const [twoFactorChallenge, setTwoFactorChallenge] = useState<{
    challengeToken: string;
    email: string;
  } | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const [useBackupMode, setUseBackupMode] = useState(false);

  const isRegister = mode === "register";

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const endpoint = isRegister ? "/api/auth/register" : "/api/auth/login";
      const payload = isRegister
        ? { displayName: displayName.trim(), email: email.trim(), password }
        : { email: email.trim(), password };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error?.message ?? `Authentication failed (${res.status})`);
        return;
      }
      if (!isRegister && data?.requiresTwoFactor && data?.challengeToken) {
        setTwoFactorChallenge({
          challengeToken: data.challengeToken,
          email: data.email ?? email.trim(),
        });
        setTwoFactorCode("");
        setUseBackupMode(false);
        return;
      }
      router.push(nextPath);
      router.refresh();
    } catch {
      setError("Network error while signing in.");
    } finally {
      setBusy(false);
    }
  }

  async function onSubmitTwoFactor(event: React.FormEvent) {
    event.preventDefault();
    if (!twoFactorChallenge) return;
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/auth/login/2fa", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          challengeToken: twoFactorChallenge.challengeToken,
          code: twoFactorCode.trim(),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error?.message ?? `Verification failed (${res.status})`);
        return;
      }
      router.push(nextPath);
      router.refresh();
    } catch {
      setError("Network error while verifying 2FA code.");
    } finally {
      setBusy(false);
    }
  }

  if (twoFactorChallenge) {
    return (
      <div className="mx-auto w-full max-w-md">
        <form onSubmit={onSubmitTwoFactor} className="glass-panel overflow-hidden rounded-[26px]">
          <div className="border-b border-white/[0.06] px-6 py-5">
            <p className="hud-label text-emerald-300/80">Two-Factor Security</p>
            <h1 className="mt-1 font-display text-2xl font-bold text-white">
              Verify your sign-in
            </h1>
            <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
              {useBackupMode
                ? `Enter one of your single-use 8-character backup recovery codes for ${twoFactorChallenge.email}.`
                : `Enter the 6-digit code from your authenticator app for ${twoFactorChallenge.email}.`}
            </p>
          </div>

          <div className="space-y-4 px-6 py-6">
            <label className="block">
              <span className="hud-label mb-1.5 block">
                {useBackupMode ? "Backup Recovery Code" : "6-Digit Authenticator Code"}
              </span>
              <input
                type="text"
                required
                autoFocus
                inputMode={useBackupMode ? "text" : "numeric"}
                autoComplete="one-time-code"
                placeholder={useBackupMode ? "XXXX-XXXX" : "000000"}
                value={twoFactorCode}
                onChange={(e) => setTwoFactorCode(e.target.value)}
                className="arena-input mono-tabular text-center text-lg tracking-[0.22em]"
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
              {busy ? "Verifying…" : "Verify & Sign in"}
            </button>

            <div className="flex items-center justify-between pt-1 text-xs">
              <button
                type="button"
                onClick={() => {
                  setTwoFactorChallenge(null);
                  setTwoFactorCode("");
                  setError(null);
                }}
                className="inline-flex cursor-pointer items-center gap-1 text-zinc-400 transition hover:text-zinc-200"
              >
                <ArrowLeftIcon className="h-3.5 w-3.5" />
                Back
              </button>
              <button
                type="button"
                onClick={() => {
                  setUseBackupMode((v) => !v);
                  setTwoFactorCode("");
                  setError(null);
                }}
                className="cursor-pointer font-semibold text-emerald-300 hover:underline"
              >
                {useBackupMode ? "Use authenticator app instead" : "Use a backup recovery code"}
              </button>
            </div>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-md">
      <form onSubmit={onSubmit} className="glass-panel overflow-hidden rounded-[26px]">
        <div className="border-b border-white/[0.06] px-6 py-5">
          <p className="hud-label text-emerald-300/80">
            {isRegister ? "New Player Account" : "Account Access"}
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-white">
            {isRegister ? "Create your account" : "Sign in to Escrow Arena"}
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
            {isRegister
              ? "Open your wallet, submit deposits, withdraw winnings, and enter live 1v1 escrow tables."
              : "Access your wallet, deposit & withdrawal requests, and live tables."}
          </p>
        </div>

        <div className="space-y-4 px-6 py-6">
          {isRegister ? (
            <label className="block">
              <span className="hud-label mb-1.5 block">Display name</span>
              <input
                type="text"
                required
                minLength={2}
                maxLength={32}
                autoComplete="nickname"
                placeholder="e.g. AcePlayer"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="arena-input"
              />
            </label>
          ) : null}

          <label className="block">
            <span className="hud-label mb-1.5 block">Email</span>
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

          <label className="block">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="hud-label block">Password</span>
              {!isRegister ? (
                <Link
                  href="/forgot-password"
                  className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-emerald-300/90 hover:text-emerald-200 hover:underline"
                >
                  Forgot password?
                </Link>
              ) : null}
            </div>
            <input
              type="password"
              required
              minLength={isRegister ? 8 : 1}
              autoComplete={isRegister ? "new-password" : "current-password"}
              placeholder={isRegister ? "At least 8 characters" : "Enter your password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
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
            {busy ? <SpinnerIcon className="h-4 w-4 animate-spin" /> : <ShieldCheckIcon className="h-4 w-4" />}
            {busy
              ? isRegister
                ? "Creating account…"
                : "Signing in…"
              : isRegister
                ? "Create account"
                : "Sign in"}
          </button>
        </div>

        <div className="border-t border-white/[0.06] bg-black/20 px-6 py-4 text-center text-xs text-zinc-400">
          {isRegister ? (
            <>
              Already have an account?{" "}
              <Link href={`/login?next=${encodeURIComponent(nextPath)}`} className="font-semibold text-emerald-300 hover:underline">
                Sign in
              </Link>
            </>
          ) : (
            <>
              New here?{" "}
              <Link href={`/register?next=${encodeURIComponent(nextPath)}`} className="font-semibold text-emerald-300 hover:underline">
                Create an account
              </Link>
            </>
          )}
        </div>
      </form>
    </div>
  );
}
