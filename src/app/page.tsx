import Link from "next/link";
import SiteHeader from "@/components/SiteHeader";
import LiveWinsFeed from "@/components/LiveWinsFeed";
import QuickMatchBar from "@/components/QuickMatchBar";
import { TableShareMenu } from "@/components/TableShareControls";
import {
  ArrowRightIcon,
  BoltIcon,
  CrownIcon,
  GameGlyph,
  GiftIcon,
  PlayIcon,
  ShieldCheckIcon,
  TrophyIcon,
} from "@/components/arena/icons";
import { GAME_CATALOG, getGameDef } from "@/lib/games";
import { formatUsd } from "@/lib/money";
import { getServerSessionUser } from "@/server/auth";
import { getLobby } from "@/server/table-service";
import CreateTableForm from "./CreateTableForm";

export const dynamic = "force-dynamic";

type LobbyRow = Awaited<ReturnType<typeof getLobby>>[number];

const FEATURES = [
  {
    icon: ShieldCheckIcon,
    title: "Commit–reveal rounds",
    body: "Your browser hashes move + 128-bit nonce before anything leaves the device. Nobody can react to your pick.",
    accent: "border-emerald-400/25 bg-emerald-500/10 text-emerald-300",
  },
  {
    icon: BoltIcon,
    title: "Double-entry escrow",
    body: "Both stakes lock in the ledger the moment a challenger sits down. Wins settle instantly; voids refund both sides in full.",
    accent: "border-amber-400/25 bg-amber-400/10 text-amber-300",
  },
  {
    icon: TrophyIcon,
    title: "10 non-casino 1v1 party games",
    body: "RPS, Lizard-Spock, David vs. Goliath, Odds & Evens, Mind Read, Bullseye, Cup Shuffle, Bomb Defusal, Mystery Boxes & Coin Flip.",
    accent: "border-rose-400/25 bg-rose-500/10 text-rose-300",
  },
] as const;

export default async function HomePage() {
  let error: string | null = null;
  let tables: LobbyRow[] = [];
  let sessionUser: Awaited<ReturnType<typeof getServerSessionUser>> = null;

  try {
    [sessionUser, tables] = await Promise.all([getServerSessionUser(), getLobby()]);
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }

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
    <main className="mx-auto w-full max-w-6xl px-4 pb-16 pt-4 sm:px-6 sm:pt-5">
      <SiteHeader initialUser={headerUser} />

      {/* ── hero ────────────────────────────────────────────────────────── */}
      <section className="mb-10 grid items-center gap-6 lg:grid-cols-[1.12fr_0.88fr] lg:gap-10">
        <div>
          <p className="inline-flex items-center gap-2 rounded-full border border-emerald-400/25 bg-emerald-500/[0.08] px-3 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-emerald-300">
            <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-emerald-400" />
            P2P wager arena · provably fair
          </p>
          <h1 className="mt-4 font-display text-4xl font-bold leading-[1.02] tracking-[-0.03em] text-white sm:text-5xl lg:text-6xl">
            Put Your Money
            <br />
            <span className="text-gradient-hero">on the Table.</span>
          </h1>
          <p className="mt-4 max-w-xl text-sm leading-relaxed text-zinc-400 sm:text-base">
            10 fast, fair 1v1 party &amp; mind games — from David vs. Goliath and Bomb Defusal to
            Cup Shuffle and Mystery Boxes — backed by real escrow, instant settlement, and a
            fairness record you can recompute yourself.
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            {sessionUser ? (
              <Link
                href="/dashboard"
                className="btn-shine inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 px-6 font-display text-base font-bold text-emerald-950 shadow-[0_16px_40px_-12px_rgba(16,185,129,0.8)] transition hover:from-emerald-300 hover:to-emerald-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300/60"
              >
                Open Wallet &amp; Panel
                <ArrowRightIcon className="h-4 w-4" />
              </Link>
            ) : (
              <Link
                href="/register"
                className="btn-shine inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 px-6 font-display text-base font-bold text-emerald-950 shadow-[0_16px_40px_-12px_rgba(16,185,129,0.8)] transition hover:from-emerald-300 hover:to-emerald-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300/60"
              >
                Create Free Account
                <ArrowRightIcon className="h-4 w-4" />
              </Link>
            )}
            <Link
              href="/arena"
              className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-amber-400/35 bg-amber-400/10 px-5 font-display text-sm font-bold text-amber-100 transition hover:border-amber-300/60 hover:bg-amber-400/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/50"
            >
              <PlayIcon className="h-4 w-4" />
              Play vs. Bot Demo
            </Link>
          </div>
          <p className="mt-3 font-mono text-[10px] uppercase tracking-[0.16em] text-zinc-500">
            Demo needs no wallet or login · real sound &amp; animation
          </p>
        </div>

        {/* HUD preview card */}
        <div className="glass-panel relative hidden overflow-hidden rounded-[26px] p-5 sm:block">
          <div className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-emerald-500/15 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-20 -left-10 h-48 w-48 rounded-full bg-amber-500/10 blur-3xl" />

          <div className="relative flex items-center justify-between gap-3">
            <span className="hud-label">Live match preview</span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-emerald-300">
              <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-emerald-400" />
              Round 2 · Bo3
            </span>
          </div>

          <div className="relative mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
            <div className="rounded-2xl border border-emerald-400/25 bg-emerald-500/[0.06] px-3 py-2.5">
              <p className="font-display text-sm font-semibold text-zinc-100">Alice</p>
              <div className="mt-2 flex items-center gap-1">
                <span className="h-1.5 w-6 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(16,185,129,0.9)]" />
                <span className="h-1.5 w-6 rounded-full bg-white/10" />
              </div>
            </div>
            <div className="amber-pulse flex min-w-[84px] flex-col items-center rounded-2xl border border-amber-400/40 bg-[linear-gradient(180deg,rgba(245,158,11,0.18),rgba(245,158,11,0.04))] px-3 py-2">
              <span className="font-mono text-[8px] font-semibold uppercase tracking-[0.18em] text-amber-300/90">
                Escrow pot
              </span>
              <span className="mono-tabular mt-0.5 text-xl font-bold text-amber-100">$20.00</span>
            </div>
            <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] px-3 py-2.5 text-right">
              <p className="font-display text-sm font-semibold text-zinc-100">Bob</p>
              <div className="mt-2 flex items-center justify-end gap-1">
                <span className="h-1.5 w-6 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(16,185,129,0.9)]" />
                <span className="h-1.5 w-6 rounded-full bg-white/10" />
              </div>
            </div>
          </div>

          <div className="relative mt-4 space-y-2 font-mono text-[10px] leading-relaxed">
            <div className="glass-inset flex items-center justify-between gap-3 rounded-xl px-3 py-2">
              <span className="text-zinc-500">commit(HOST)</span>
              <span className="truncate text-emerald-200/90">9f2c41a8e7b0…c3d1</span>
            </div>
            <div className="glass-inset flex items-center justify-between gap-3 rounded-xl px-3 py-2">
              <span className="text-zinc-500">commit(OPP)</span>
              <span className="truncate text-amber-200/90">4b81d0f6a2ce…7e09</span>
            </div>
            <div className="glass-inset flex items-center justify-between gap-3 rounded-xl px-3 py-2">
              <span className="text-zinc-500">serverSeedHash</span>
              <span className="truncate text-zinc-300">e3b0c44298fc…7852</span>
            </div>
          </div>

          <p className="relative mt-4 flex items-center gap-2 text-[11px] text-zinc-400">
            <ShieldCheckIcon className="h-4 w-4 shrink-0 text-emerald-400" />
            Every move, coin and payout is recomputable after settlement.
          </p>
        </div>
      </section>

      {/* ── 1-tap Quick Match + Live Wins Feed ────────────────────────── */}
      <section className="mb-8 space-y-5">
        <QuickMatchBar />
        <LiveWinsFeed />
      </section>

      {/* ── feature strip ───────────────────────────────────────────────── */}
      <section className="mb-8 grid gap-3 sm:grid-cols-3">
        {FEATURES.map((feature) => {
          const Icon = feature.icon;
          return (
            <div key={feature.title} className="glass-panel-soft rounded-2xl px-4 py-4">
              <span
                className={`flex h-9 w-9 items-center justify-center rounded-xl border ${feature.accent}`}
              >
                <Icon className="h-4 w-4" />
              </span>
              <h2 className="mt-3 font-display text-sm font-semibold text-zinc-100">
                {feature.title}
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">{feature.body}</p>
            </div>
          );
        })}
      </section>

      {/* ── syndicate refer-a-friend promo banner ───────────────────────── */}
      <section className="mb-10 glass-panel relative overflow-hidden rounded-[24px] border-amber-400/30 p-5 sm:p-6">
        <div className="pointer-events-none absolute -right-16 -top-16 h-52 w-52 rounded-full bg-amber-400/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-20 left-1/3 h-48 w-48 rounded-full bg-emerald-500/15 blur-3xl" />

        <div className="relative flex flex-wrap items-center justify-between gap-5">
          <div className="max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-400/15 px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-amber-200">
                <CrownIcon className="h-3 w-3" />
                Syndicate Refer-a-Friend
              </span>
              <span className="rounded-full border border-emerald-400/35 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-emerald-200">
                Up to 6% Lifetime + $1,000 Jackpots
              </span>
            </div>
            <h2 className="mt-2.5 font-display text-xl font-bold text-white sm:text-2xl">
              Invite friends: They get <span className="text-emerald-300">$5.00 Free + 25% Deposit Boost</span>. You earn <span className="text-amber-200">for life</span>.
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-zinc-300 sm:text-sm">
              Collect <strong className="text-white">$10–$25 instant cash bounties</strong> per
              qualified friend, <strong className="text-emerald-300">1.5%–6.0% lifetime commission</strong>{" "}
              on every settled duel they play, <strong className="text-yellow-200">$1,475 in milestone chests</strong>,
              and up to <strong className="text-white">100% Zero-Rake VIP status</strong>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/referrals"
              className="btn-shine inline-flex h-11 items-center gap-2 rounded-xl border border-amber-300/60 bg-gradient-to-b from-amber-300 to-amber-500 px-5 font-display text-sm font-bold text-zinc-950 shadow-[0_12px_34px_-12px_rgba(245,158,11,0.75)] transition hover:from-amber-200 hover:to-amber-400"
            >
              <GiftIcon className="h-4 w-4" />
              {sessionUser ? "Get Your Invite Link" : "Explore Referral Perks"}
              <ArrowRightIcon className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>

      {error ? (
        <section className="mb-10 rounded-2xl border border-rose-500/35 bg-rose-500/[0.08] p-5 text-sm">
          <p className="font-display font-semibold text-rose-200">Database not reachable</p>
          <p className="mt-1 break-all font-mono text-[11px] text-rose-200/75">{error}</p>
        </section>
      ) : null}

      {/* ── signed-in wallet banner ─────────────────────────────────────── */}
      {sessionUser ? (
        <section className="mb-8 glass-panel-soft flex flex-wrap items-center justify-between gap-4 rounded-2xl px-5 py-4">
          <div className="flex flex-wrap items-center gap-6">
            <div>
              <p className="hud-label text-emerald-300/80">Your Wallet</p>
              <p className="mono-tabular mt-0.5 font-display text-2xl font-bold text-emerald-300">
                {formatUsd(sessionUser.wallet?.balanceCents ?? 0n)}
              </p>
            </div>
            <div className="h-8 w-px bg-white/10" />
            <div>
              <p className="hud-label text-amber-300/80">Locked in Escrow</p>
              <p className="mono-tabular mt-0.5 font-display text-lg font-bold text-amber-200">
                {formatUsd(sessionUser.wallet?.lockedCents ?? 0n)}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/dashboard"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-4 font-display text-xs font-bold text-emerald-100 transition hover:bg-emerald-500/25"
            >
              Load Wallet / Withdraw
              <ArrowRightIcon className="h-3.5 w-3.5" />
            </Link>
          </div>
        </section>
      ) : null}

      {/* ── game arcade catalog ─────────────────────────────────────────── */}
      <section id="games" className="mb-10 scroll-mt-6">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="hud-label text-emerald-300/80">10 Provably Fair Games</p>
            <h2 className="mt-1 font-display text-lg font-bold text-zinc-100">
              Pick a game to play with friends
            </h2>
          </div>
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-500">
            100% 50/50 symmetric · zero house edge games
          </span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {GAME_CATALOG.map((game) => (
            <div
              key={game.id}
              className="glass-panel-soft flex flex-col justify-between rounded-2xl p-4 transition hover:border-emerald-400/35"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-black/35 text-lg">
                    {game.emoji}
                  </span>
                  <span className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
                    {game.category}
                  </span>
                </div>
                <h3 className="mt-3 font-display text-sm font-bold text-white">{game.name}</h3>
                <p className="mt-1 text-xs leading-relaxed text-zinc-400">{game.tagline}</p>
              </div>
              <div className="mt-4 flex items-center gap-1.5">
                <a
                  href={`/?game=${game.id}#create-table`}
                  className="inline-flex h-8 flex-1 items-center justify-center rounded-lg border border-emerald-400/35 bg-emerald-500/10 px-2 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-emerald-200 transition hover:bg-emerald-500/20"
                >
                  Play Live
                </a>
                <Link
                  href={`/arena?game=${game.id}`}
                  className="inline-flex h-8 items-center justify-center rounded-lg border border-amber-400/30 bg-amber-400/10 px-2.5 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-amber-200 transition hover:bg-amber-400/20"
                  title={`Try ${game.name} vs Bot`}
                >
                  Bot
                </Link>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ── create a table ──────────────────────────────────────────────── */}
      <section id="create-table" className="mb-10 scroll-mt-6">
        <CreateTableForm />
      </section>

      {/* ── open tables ─────────────────────────────────────────────────── */}
      <section className="mb-10">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="hud-label text-amber-300/80">Lobby</p>
            <h2 className="mt-1 font-display text-lg font-bold text-zinc-100">
              Open tables <span className="text-zinc-500">({tables.length})</span>
            </h2>
          </div>
        </div>

        {tables.length === 0 ? (
          <div className="glass-panel-soft flex flex-col items-center rounded-2xl border-dashed px-5 py-8 text-center">
            <BoltIcon className="h-5 w-5 text-amber-300" />
            <p className="mt-2 font-display text-sm font-semibold text-zinc-200">
              No open tables right now
            </p>
            <p className="mt-1 max-w-md text-xs leading-relaxed text-zinc-500">
              Open one above and share the invite link with a challenger — or warm up against the
              bot in the demo arena.
            </p>
            <Link
              href="/arena"
              className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-amber-200 transition hover:border-amber-300/60 hover:bg-amber-400/20"
            >
              <PlayIcon className="h-3.5 w-3.5" />
              Try the demo arena
            </Link>
          </div>
        ) : (
          <div className="glass-panel-soft overflow-hidden rounded-2xl">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead>
                  <tr className="border-b border-white/[0.06] font-mono text-[9px] uppercase tracking-[0.16em] text-zinc-500">
                    <th className="px-4 py-3 font-medium sm:px-5">Host</th>
                    <th className="px-3 py-3 font-medium">Game</th>
                    <th className="px-3 py-3 font-medium">Format</th>
                    <th className="px-3 py-3 font-medium">Wager</th>
                    <th className="px-3 py-3 font-medium">Pot</th>
                    <th className="px-4 py-3 text-right font-medium sm:px-5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.045]">
                  {tables.map((table) => (
                    <tr key={table.id} className="transition hover:bg-white/[0.025]">
                      <td className="px-4 py-3 sm:px-5">
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] font-display text-[11px] font-bold text-zinc-200">
                            {table.host.displayName.slice(0, 2).toUpperCase()}
                          </span>
                          <span className="font-display font-semibold text-zinc-100">
                            {table.host.displayName}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <span className="inline-flex items-center gap-1.5 text-zinc-300">
                          <GameGlyph game={table.gameType} className="h-4 w-4 text-emerald-300" />
                          {getGameDef(table.gameType).shortName}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <span className="rounded-md border border-white/10 bg-white/[0.03] px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-zinc-300">
                          {table.format === "BO3" ? "Bo3" : "Bo1"}
                        </span>
                      </td>
                      <td className="mono-tabular px-3 py-3 text-zinc-200">
                        {formatUsd(table.wagerCents)}
                      </td>
                      <td className="mono-tabular px-3 py-3 font-bold text-amber-200">
                        {formatUsd(table.wagerCents * 2n)}
                      </td>
                      <td className="px-4 py-3 text-right sm:px-5">
                        <div className="inline-flex items-center justify-end gap-2">
                          <TableShareMenu
                            size="sm"
                            context={{
                              tableId: table.id,
                              gameType: table.gameType,
                              format: table.format,
                              wagerCents: table.wagerCents.toString(),
                              hostName: table.host.displayName,
                              state: table.state,
                              isHost: sessionUser?.id === table.hostId,
                            }}
                          />
                          <Link
                            href={`/tables/${table.id}`}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-400/30 bg-emerald-500/10 px-2.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-emerald-200 transition hover:border-emerald-300/60 hover:bg-emerald-500/20"
                          >
                            Take seat
                            <ArrowRightIcon className="h-3.5 w-3.5" />
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      <footer className="mt-8 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-600">
        <span>Escrow Arena · double-entry escrow · commit–reveal · provably fair</span>
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheckIcon className="h-3.5 w-3.5 text-emerald-500/80" />
          Server seed revealed only at settlement
        </span>
      </footer>
    </main>
  );
}
