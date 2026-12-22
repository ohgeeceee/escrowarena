import Link from "next/link";
import SiteHeader from "@/components/SiteHeader";
import {
  ArrowRightIcon,
  BoltIcon,
  CrownIcon,
  GiftIcon,
  PlayIcon,
  ShieldCheckIcon,
  SparklesIcon,
} from "@/components/arena/icons";
import { formatUsd } from "@/lib/money";
import {
  DEPOSIT_MATCH_CAP_CENTS,
  MIN_QUALIFYING_DEPOSIT_CENTS,
  WELCOME_BONUS_CENTS,
} from "@/lib/referrals";
import { getServerSessionUser } from "@/server/auth";
import { lookupReferralCode } from "@/server/referral-service";
import ReferralLandingClient from "./ReferralLandingClient";

export const dynamic = "force-dynamic";

export default async function ReferralInvitePage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const [sessionUser, invite] = await Promise.all([
    getServerSessionUser(),
    lookupReferralCode(code),
  ]);

  const headerUser = sessionUser
    ? {
        id: sessionUser.id,
        email: sessionUser.email,
        displayName: sessionUser.displayName,
        role: sessionUser.role,
        wallet: sessionUser.wallet
          ? {
              balanceCents: sessionUser.wallet.balanceCents.toString(),
              lockedCents: sessionUser.wallet.lockedCents.toString(),
            }
          : null,
      }
    : null;

  return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-16 pt-4 sm:px-6 sm:pt-5">
      <SiteHeader initialUser={headerUser} />

      {invite ? (
        <>
          <ReferralLandingClient code={invite.code} />

          <section className="glass-panel relative overflow-hidden rounded-[30px] p-6 sm:p-10">
            <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-emerald-500/20 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-24 -left-16 h-64 w-64 rounded-full bg-amber-500/15 blur-3xl" />

            <div className="relative mx-auto max-w-2xl text-center">
              <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-3.5 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-emerald-200">
                <CrownIcon className="h-3.5 w-3.5 text-amber-300" />
                VIP Invite from {invite.referrer.displayName} · {invite.referrer.tierName}
              </div>

              <h1 className="mt-5 font-display text-4xl font-bold leading-[1.04] tracking-[-0.03em] text-white sm:text-5xl">
                Claim <span className="text-gradient-hero">{formatUsd(WELCOME_BONUS_CENTS)} Free</span>
                <br />+ 25% First-Deposit Boost
              </h1>

              <p className="mt-4 text-sm leading-relaxed text-zinc-300 sm:text-base">
                <strong className="text-white">{invite.referrer.displayName}</strong> invited you to
                Escrow Arena — 10 fast, provably fair 1v1 party &amp; mind games backed by
                double-entry escrow and instant payouts.
              </p>

              {/* Locked-in Welcome Bundle Cards */}
              <div className="mt-7 grid gap-3 text-left sm:grid-cols-2">
                <div className="rounded-2xl border border-emerald-400/35 bg-emerald-500/[0.08] p-4">
                  <div className="flex items-center gap-2 text-emerald-300">
                    <GiftIcon className="h-4 w-4" />
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em]">
                      Perk 1 · Instant on Signup
                    </span>
                  </div>
                  <p className="mono-tabular mt-2 font-display text-2xl font-bold text-white">
                    +{formatUsd(WELCOME_BONUS_CENTS)} Play Credit
                  </p>
                  <p className="mt-1 text-xs text-zinc-400">
                    Credited directly to your available wallet the moment your account is created.
                  </p>
                </div>

                <div className="rounded-2xl border border-amber-400/35 bg-amber-400/[0.08] p-4">
                  <div className="flex items-center gap-2 text-amber-300">
                    <SparklesIcon className="h-4 w-4" />
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em]">
                      Perk 2 · First Deposit
                    </span>
                  </div>
                  <p className="mono-tabular mt-2 font-display text-2xl font-bold text-amber-100">
                    25% Match up to {formatUsd(DEPOSIT_MATCH_CAP_CENTS)}
                  </p>
                  <p className="mt-1 text-xs text-zinc-400">
                    Auto-credited on your first approved deposit of {formatUsd(MIN_QUALIFYING_DEPOSIT_CENTS)} or more.
                  </p>
                </div>
              </div>

              {/* Active Code Pill */}
              <div className="mt-5 inline-flex items-center gap-2 rounded-xl border border-white/10 bg-black/45 px-4 py-2 font-mono text-xs text-zinc-300">
                <ShieldCheckIcon className="h-4 w-4 text-emerald-400" />
                Invite Code Applied:{" "}
                <strong className="tracking-wider text-emerald-300">{invite.code}</strong>
              </div>

              <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
                {sessionUser ? (
                  <Link
                    href="/referrals"
                    className="btn-shine inline-flex h-12 items-center gap-2 rounded-xl border border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 px-6 font-display text-sm font-bold text-emerald-950"
                  >
                    You&apos;re Signed In — Open Your Referral Hub
                    <ArrowRightIcon className="h-4 w-4" />
                  </Link>
                ) : (
                  <Link
                    href={`/register?ref=${encodeURIComponent(invite.code)}`}
                    className="btn-shine inline-flex h-12 items-center gap-2 rounded-xl border border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 px-7 font-display text-base font-bold text-emerald-950 shadow-[0_16px_42px_-12px_rgba(16,185,129,0.85)] transition hover:from-emerald-300 hover:to-emerald-500"
                  >
                    Claim {formatUsd(WELCOME_BONUS_CENTS)} &amp; Create Account
                    <ArrowRightIcon className="h-4 w-4" />
                  </Link>
                )}

                <Link
                  href="/arena"
                  className="inline-flex h-12 items-center gap-2 rounded-xl border border-amber-400/35 bg-amber-400/10 px-5 font-display text-sm font-bold text-amber-100 transition hover:bg-amber-400/20"
                >
                  <PlayIcon className="h-4 w-4" />
                  Try Bot Demo First
                </Link>
              </div>

              <p className="mt-4 font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-500">
                Your invite code is saved for 30 days even if you try the demo first
              </p>
            </div>
          </section>

          <section className="mt-6 grid gap-3 sm:grid-cols-3">
            <div className="glass-panel-soft rounded-2xl p-4">
              <ShieldCheckIcon className="h-5 w-5 text-emerald-400" />
              <h2 className="mt-2 font-display text-sm font-semibold text-white">
                Cryptographic Commit–Reveal
              </h2>
              <p className="mt-1 text-xs text-zinc-400">
                Moves hash in your browser before reaching the server — impossible to rig or react to.
              </p>
            </div>
            <div className="glass-panel-soft rounded-2xl p-4">
              <BoltIcon className="h-5 w-5 text-amber-300" />
              <h2 className="mt-2 font-display text-sm font-semibold text-white">
                10 Fast 1v1 Party Games
              </h2>
              <p className="mt-1 text-xs text-zinc-400">
                RPS, Lizard-Spock, David vs. Goliath, Bomb Defusal, Cup Shuffle, Mystery Boxes &amp; more.
              </p>
            </div>
            <div className="glass-panel-soft rounded-2xl p-4">
              <CrownIcon className="h-5 w-5 text-yellow-300" />
              <h2 className="mt-2 font-display text-sm font-semibold text-white">
                Invite Your Own Friends Too
              </h2>
              <p className="mt-1 text-xs text-zinc-400">
                Once signed up, get your own VIP code and earn up to 6% lifetime commissions + $1,000 chests.
              </p>
            </div>
          </section>
        </>
      ) : (
        <section className="glass-panel mx-auto max-w-lg rounded-[26px] p-8 text-center">
          <p className="hud-label text-amber-300/80">Invite Link</p>
          <h1 className="mt-2 font-display text-2xl font-bold text-white">
            Referral code &ldquo;{code}&rdquo; not found
          </h1>
          <p className="mt-2 text-sm text-zinc-400">
            The invite link may have been updated or mistyped. You can still create an account and join the arena right away.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link
              href="/register"
              className="btn-shine inline-flex h-11 items-center gap-2 rounded-xl border border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 px-5 font-display text-sm font-bold text-emerald-950"
            >
              Create Account
              <ArrowRightIcon className="h-4 w-4" />
            </Link>
            <Link
              href="/"
              className="inline-flex h-11 items-center rounded-xl border border-white/15 bg-white/[0.05] px-5 font-display text-sm font-bold text-zinc-200"
            >
              Back to Lobby
            </Link>
          </div>
        </section>
      )}
    </main>
  );
}
