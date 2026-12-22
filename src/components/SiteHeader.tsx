"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import MuteToggle from "@/components/arena/MuteToggle";
import { BoltIcon, BrandMark, GiftIcon, ShieldCheckIcon } from "@/components/arena/icons";
import type { ApiUser } from "@/lib/client-types";
import { formatUsd } from "@/lib/money";

export type HeaderUser = {
  id: string;
  email: string;
  displayName: string;
  role: "USER" | "ADMIN";
  kycStatus?: string;
  twoFactorEnabled?: boolean;
  wallet: { balanceCents: string; lockedCents: string } | null;
};

export default function SiteHeader({ initialUser }: { initialUser?: HeaderUser | null }) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<HeaderUser | null>(initialUser ?? null);
  const [loaded, setLoaded] = useState(initialUser !== undefined);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { user?: ApiUser | null } | null) => {
        if (!active) return;
        const u = data?.user;
        setUser(
          u
            ? {
                id: u.id,
                email: u.email,
                displayName: u.displayName,
                role: u.role ?? "USER",
                kycStatus: u.kycStatus,
                twoFactorEnabled: u.twoFactorEnabled,
                wallet: u.wallet,
              }
            : null,
        );
        setLoaded(true);
      })
      .catch(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [pathname]);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      setUser(null);
      router.push("/");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <header className="mb-8 flex flex-wrap items-center justify-between gap-2.5 sm:mb-10">
      <div className="flex items-center gap-4">
        <Link
          href="/"
          className="group flex items-center gap-2.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/50"
        >
          <BrandMark className="h-8 w-8 transition-transform duration-300 group-hover:rotate-45 sm:h-9 sm:w-9" />
          <span className="font-display text-sm font-bold uppercase tracking-[0.16em] text-zinc-100">
            Escrow<span className="text-emerald-400">Arena</span>
          </span>
        </Link>
        <nav className="hidden items-center gap-1 sm:flex">
          <Link
            href="/"
            className={`rounded-lg px-2.5 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] transition ${
              pathname === "/"
                ? "bg-white/[0.08] text-white"
                : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200"
            }`}
          >
            Lobby
          </Link>
          <Link
            href="/arena"
            className={`rounded-lg px-2.5 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] transition ${
              pathname === "/arena"
                ? "bg-white/[0.08] text-amber-200"
                : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200"
            }`}
          >
            Bot Demo
          </Link>
          <Link
            href="/races"
            className={`rounded-lg px-2.5 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] transition ${
              pathname === "/races"
                ? "bg-emerald-500/15 text-emerald-200"
                : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200"
            }`}
          >
            Races
          </Link>
          <Link
            href="/referrals"
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] transition ${
              pathname === "/referrals"
                ? "bg-amber-400/20 text-amber-200 shadow-[inset_0_0_0_1px_rgba(251,191,36,0.35)]"
                : "text-amber-300/90 hover:bg-amber-400/10 hover:text-amber-200"
            }`}
          >
            <GiftIcon className="h-3 w-3" />
            Refer &amp; Earn
          </Link>
          <Link
            href="/faq"
            className={`rounded-lg px-2.5 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] transition ${
              pathname === "/faq"
                ? "bg-white/[0.08] text-emerald-200"
                : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200"
            }`}
          >
            FAQ
          </Link>
          {user ? (
            <>
              <Link
                href="/dashboard"
                className={`rounded-lg px-2.5 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] transition ${
                  pathname === "/dashboard"
                    ? "bg-emerald-500/15 text-emerald-200"
                    : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200"
                }`}
              >
                Wallet &amp; Panel
              </Link>
              <Link
                href="/account"
                className={`rounded-lg px-2.5 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] transition ${
                  pathname === "/account"
                    ? "bg-emerald-500/15 text-emerald-200"
                    : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200"
                }`}
              >
                Account
              </Link>
            </>
          ) : null}
          {user?.role === "ADMIN" ? (
            <Link
              href="/admin"
              className={`rounded-lg px-2.5 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] transition ${
                pathname === "/admin"
                  ? "bg-amber-400/20 text-amber-200"
                  : "text-amber-300/80 hover:bg-amber-400/10 hover:text-amber-200"
              }`}
            >
              Admin
            </Link>
          ) : null}
        </nav>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <MuteToggle />
        {!loaded ? null : user ? (
          <>
            <Link
              href="/dashboard"
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-emerald-400/35 bg-emerald-500/10 px-3 font-mono text-[11px] font-semibold text-emerald-200 transition hover:border-emerald-300/60 hover:bg-emerald-500/20"
              title="Open your Wallet & User Panel"
            >
              <span className="hidden items-center gap-1 text-[10px] uppercase tracking-[0.12em] text-emerald-300/80 md:inline-flex">
                {user.displayName}
                {user.kycStatus === "VERIFIED" ? (
                  <ShieldCheckIcon className="h-3.5 w-3.5 text-emerald-300" aria-label="Verified Identity" />
                ) : null}
              </span>
              <span className="mono-tabular font-bold text-emerald-100">
                {formatUsd(user.wallet?.balanceCents ?? "0")}
              </span>
            </Link>
            {user.role === "ADMIN" ? (
              <Link
                href="/admin"
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-amber-400/35 bg-amber-400/10 px-3 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-amber-200 transition hover:border-amber-300/60 hover:bg-amber-400/20"
              >
                <ShieldCheckIcon className="h-3.5 w-3.5" />
                Admin
              </Link>
            ) : null}
            <button
              type="button"
              onClick={handleSignOut}
              disabled={signingOut}
              className="inline-flex h-10 cursor-pointer items-center rounded-xl border border-white/10 bg-white/[0.04] px-3 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-300 transition hover:border-white/25 hover:bg-white/[0.08] disabled:opacity-50"
            >
              {signingOut ? "…" : "Sign out"}
            </button>
          </>
        ) : (
          <>
            <Link
              href="/arena"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-amber-200 transition hover:border-amber-300/60 hover:bg-amber-400/20 sm:hidden"
            >
              <BoltIcon className="h-3.5 w-3.5" />
              Bot
            </Link>
            <Link
              href="/login"
              className="inline-flex h-10 items-center rounded-xl border border-white/12 bg-white/[0.04] px-3.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-200 transition hover:border-white/25 hover:bg-white/[0.08]"
            >
              Sign in
            </Link>
            <Link
              href="/register"
              className="btn-shine inline-flex h-10 items-center rounded-xl border border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 px-3.5 font-display text-xs font-bold text-emerald-950 transition hover:from-emerald-300 hover:to-emerald-500"
            >
              Create account
            </Link>
          </>
        )}
      </div>
    </header>
  );
}
