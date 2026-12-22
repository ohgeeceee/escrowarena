"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { TableShareCard } from "@/components/TableShareControls";
import { BotIcon, BoltIcon, BrandMark, GameGlyph, LockIcon, ShieldCheckIcon, SpinnerIcon } from "@/components/arena/icons";
import type { ApiPlayer, ApiTable, ApiUser } from "@/lib/client-types";
import { getGameDef } from "@/lib/games";
import { formatUsd } from "@/lib/money";

type RealtimeMode = "connecting" | "live" | "polling";

function BrandBar({
  title,
  subtitle,
  topControls,
  realtime,
  onDemo,
}: {
  title: string;
  subtitle: string;
  topControls?: ReactNode;
  realtime: RealtimeMode;
  onDemo: () => void;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5">
      <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
        <Link
          href="/"
          className="group flex items-center gap-2.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/50"
          title="Back to lobby"
        >
          <BrandMark className="h-8 w-8 transition-transform duration-300 group-hover:rotate-45 sm:h-9 sm:w-9" />
          <span className="font-display text-sm font-bold uppercase tracking-[0.16em] text-zinc-100">
            Wager<span className="text-emerald-400">Arena</span>
          </span>
        </Link>
        <span className="hidden h-6 w-px bg-white/10 md:block" />
        <div className="hidden min-w-0 md:block">
          <p className="truncate font-display text-sm font-semibold text-zinc-200">{title}</p>
          <p className="truncate font-mono text-[9px] uppercase tracking-[0.16em] text-zinc-500">{subtitle}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {topControls}
        <span
          className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] ${
            realtime === "live"
              ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-300"
              : realtime === "polling"
                ? "border-amber-400/30 bg-amber-500/10 text-amber-300"
                : "border-white/10 bg-white/[0.03] text-zinc-400"
          }`}
          title={
            realtime === "live"
              ? "Socket.IO connected — events arrive the moment they commit"
              : realtime === "polling"
                ? "Socket.IO unavailable — polling the table every 2s"
                : "Connecting to realtime…"
          }
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              realtime === "live"
                ? "animate-pulse bg-emerald-400"
                : realtime === "polling"
                  ? "bg-amber-400"
                  : "bg-zinc-500"
            }`}
          />
          {realtime === "live" ? "Live" : realtime === "polling" ? "Polling" : "Connecting"}
        </span>
        <button
          type="button"
          onClick={onDemo}
          className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-amber-400/25 bg-amber-400/10 px-3 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-amber-200 transition hover:border-amber-300/50 hover:bg-amber-400/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/50"
          title="Open the local Play vs. Bot demo arena"
        >
          <BoltIcon className="h-3 w-3" />
          Play vs. Bot
        </button>
      </div>
    </div>
  );
}

function IdentityControl({
  sessionUser,
  devAuthEnabled,
  users,
  userId,
  tableId,
  onChange,
}: {
  sessionUser: ApiUser | null;
  devAuthEnabled: boolean;
  users: ApiUser[];
  userId: string | null;
  tableId: string;
  onChange: (id: string) => void;
}) {
  if (sessionUser) {
    return (
      <Link
        href="/dashboard"
        className="inline-flex h-10 items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3 font-mono text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-500/20"
        title="Open Wallet & User Panel"
      >
        <span>{sessionUser.displayName}</span>
        <span className="mono-tabular text-emerald-100">
          {formatUsd(sessionUser.wallet?.balanceCents ?? "0")}
        </span>
      </Link>
    );
  }
  if (!devAuthEnabled) {
    return (
      <Link
        href={`/login?next=${encodeURIComponent(`/tables/${tableId}`)}`}
        className="inline-flex h-10 items-center rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-emerald-200 transition hover:bg-emerald-500/25"
      >
        Sign in to play
      </Link>
    );
  }
  return (
    <label className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/10 bg-black/30 px-3">
      <span className="hud-label hidden sm:inline">Acting as</span>
      <select
        aria-label="Acting as"
        className="max-w-[130px] cursor-pointer bg-transparent font-mono text-[11px] font-medium text-zinc-100 outline-none sm:max-w-[170px]"
        value={userId ?? ""}
        onChange={(event) => onChange(event.target.value)}
      >
        {userId && !users.some((user) => user.id === userId) ? (
          <option value={userId} className="bg-[#141417]">
            {userId.slice(0, 8)}…
          </option>
        ) : null}
        {users.length === 0 ? (
          <option value="" className="bg-[#141417]">
            No users (run db:seed)
          </option>
        ) : null}
        {users.map((user) => (
          <option key={user.id} value={user.id} className="bg-[#141417]">
            {user.displayName} · {formatUsd(user.wallet?.balanceCents ?? "0")}
          </option>
        ))}
      </select>
    </label>
  );
}

function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export default function WaitingRoom({
  table,
  players,
  sessionUser,
  devAuthEnabled,
  users,
  userId,
  onChangeUser,
  mySide,
  realtime,
  busy,
  nowMs,
  error,
  onJoin,
  onCancel,
  onDemo,
}: {
  table: ApiTable;
  players: { host: ApiPlayer | null; opponent: ApiPlayer | null };
  sessionUser: ApiUser | null;
  devAuthEnabled: boolean;
  users: ApiUser[];
  userId: string | null;
  onChangeUser: (id: string) => void;
  mySide: "HOST" | "OPPONENT" | null;
  realtime: RealtimeMode;
  busy: boolean;
  nowMs: number;
  error: string | null;
  onJoin: () => void;
  onCancel: () => void;
  onDemo: () => void;
}) {
  const gameLabel = getGameDef(table.gameType).name;
  const potCents = BigInt(table.wagerCents) * 2n;
  const hostName = players.host?.displayName ?? "Host";
  const closed = table.state === "CANCELLED" || table.state === "EXPIRED";
  const expiresInMs = table.expiresAt && nowMs > 0 ? new Date(table.expiresAt).getTime() - nowMs : null;
  const shareContext = {
    tableId: table.id,
    gameType: table.gameType,
    format: table.format,
    wagerCents: table.wagerCents,
    hostName,
    state: table.state,
    isHost: mySide === "HOST",
  };

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col px-3 pb-10 pt-4 sm:px-6 sm:pt-5">
      <BrandBar
        title={closed ? "Table closed" : "Waiting room"}
        subtitle={`${gameLabel} · Best of ${table.format === "BO3" ? 3 : 1} · ${formatUsd(table.wagerCents)} each`}
        realtime={realtime}
        onDemo={onDemo}
        topControls={
          <IdentityControl
            sessionUser={sessionUser}
            devAuthEnabled={devAuthEnabled}
            users={users}
            userId={userId}
            tableId={table.id}
            onChange={onChangeUser}
          />
        }
      />

      <section className="glass-panel relative overflow-hidden rounded-[24px] sm:rounded-[28px]">
        <div className="pointer-events-none absolute left-1/2 top-1/2 h-[420px] w-[620px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(ellipse,rgba(245,158,11,0.10),transparent_66%)] blur-2xl" />

        {/* status strip */}
        <div className="relative flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] ${
                closed
                  ? "border-rose-400/30 bg-rose-500/10 text-rose-300"
                  : "border-amber-400/30 bg-amber-400/10 text-amber-200"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${closed ? "bg-rose-400" : "pulse-dot bg-amber-400"}`}
              />
              {closed ? table.state.toLowerCase() : "Table open · waiting for opponent"}
            </span>
            <span className="hidden items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-500 sm:inline-flex">
              <GameGlyph game={table.gameType} className="h-3.5 w-3.5" />
              Best of {table.format === "BO3" ? 3 : 1}
            </span>
          </div>
          <span className="mono-tabular font-mono text-[11px] text-zinc-400">
            {closed
              ? "stakes refunded"
              : expiresInMs !== null
                ? nowMs === 0
                  ? "expires soon"
                  : `expires in ${formatClock(expiresInMs)}`
                : "open"}
          </span>
        </div>

        <div className="relative flex flex-col items-center px-5 py-10 text-center sm:px-10 sm:py-14">
          {closed ? (
            <>
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-rose-400/30 bg-rose-500/10 text-rose-300">
                <ShieldCheckIcon className="h-8 w-8" />
              </div>
              <h1 className="mt-5 font-display text-3xl font-bold tracking-tight text-white">
                {table.state === "EXPIRED" ? "This table expired" : "This table was cancelled"}
              </h1>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-zinc-400">
                {table.state === "EXPIRED"
                  ? "Nobody joined before the timer ran out, so the host's stake was released back to their wallet in full."
                  : "The host pulled the table before an opponent joined. Their stake was refunded immediately."}
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                <Link
                  href="/"
                  className="inline-flex h-11 items-center justify-center rounded-xl border border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 px-5 font-display text-sm font-bold text-emerald-950 shadow-[0_12px_34px_-12px_rgba(16,185,129,0.75)] transition hover:from-emerald-300 hover:to-emerald-500"
                >
                  Back to lobby
                </Link>
                <button
                  type="button"
                  onClick={onDemo}
                  className="inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/[0.04] px-5 font-display text-sm font-bold text-zinc-200 transition hover:border-white/25 hover:bg-white/[0.08]"
                >
                  <BoltIcon className="h-3.5 w-3.5 text-amber-300" />
                  Play vs. Bot instead
                </button>
              </div>
            </>
          ) : (
            <>
              {/* pulsing escrow pot */}
              <div className="relative flex h-32 w-32 items-center justify-center sm:h-36 sm:w-36">
                <span className="absolute inset-0 animate-ping rounded-full border border-amber-400/20 [animation-duration:2.8s]" />
                <span className="absolute inset-3 rounded-full border border-amber-400/25" />
                <span className="absolute inset-6 rounded-full border border-amber-400/15" />
                <div className="amber-pulse relative flex h-20 w-20 flex-col items-center justify-center rounded-2xl border border-amber-400/40 bg-[linear-gradient(180deg,rgba(245,158,11,0.2),rgba(245,158,11,0.05))] sm:h-24 sm:w-24">
                  <BoltIcon className="h-4 w-4 text-amber-300" />
                  <span className="mono-tabular mt-0.5 font-mono text-sm font-bold text-amber-100 sm:text-base">
                    {formatUsd(potCents)}
                  </span>
                </div>
              </div>
              <p className="hud-label mt-5 text-amber-300/90">Escrow pot · {formatUsd(table.wagerCents)} each</p>
              <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
                {mySide === "HOST" ? "Your table is live" : "Waiting for a challenger"}
              </h1>
              <p className="mt-2 max-w-lg text-sm leading-relaxed text-zinc-400">
                {mySide === "HOST"
                  ? `You're hosting ${gameLabel} (Best of ${table.format === "BO3" ? 3 : 1}). Share this invite link — the first opponent to join locks their stake and round 1 begins.`
                  : `${hostName} staked ${formatUsd(table.wagerCents)} on ${gameLabel} (Best of ${table.format === "BO3" ? 3 : 1}). Step up, lock the same stake, and the duel starts the moment you join.`}
              </p>

              {/* matchup strip */}
              <div className="mt-6 grid w-full max-w-xl grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-4">
                <div className="flex min-w-0 items-center gap-2.5 rounded-2xl border border-amber-400/20 bg-amber-400/[0.045] px-3 py-2.5 text-left">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-400/30 bg-amber-400/10 font-display text-sm font-bold text-amber-200">
                    {hostName.slice(0, 2).toUpperCase()}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-display text-sm font-semibold text-zinc-100">
                      {hostName}
                    </span>
                    <span className="block font-mono text-[9px] uppercase tracking-[0.16em] text-amber-300/80">
                      Host · locked {formatUsd(table.wagerCents)}
                    </span>
                  </span>
                </div>
                <span className="font-display text-lg font-black italic tracking-tighter text-zinc-600">VS</span>
                <div className="flex min-w-0 flex-row-reverse items-center gap-2.5 rounded-2xl border border-dashed border-white/12 bg-white/[0.02] px-3 py-2.5 text-right">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] text-zinc-500">
                    {mySide === "OPPONENT" ? (
                      <span className="font-display text-sm font-bold text-zinc-200">
                        {(players.opponent?.displayName ?? "You").slice(0, 2).toUpperCase()}
                      </span>
                    ) : (
                      <BotIcon className="h-4 w-4" />
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-display text-sm font-semibold text-zinc-300">
                      {mySide === "OPPONENT" ? (players.opponent?.displayName ?? "You") : "Open seat"}
                    </span>
                    <span className="block font-mono text-[9px] uppercase tracking-[0.16em] text-zinc-500">
                      {mySide === "OPPONENT" ? `You · locked ${formatUsd(table.wagerCents)}` : "Waiting…"}
                    </span>
                  </span>
                </div>
              </div>

              {error ? (
                <p className="mt-4 max-w-lg rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-200">
                  {error}
                </p>
              ) : null}

              <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                {mySide === "HOST" ? (
                  <button
                    type="button"
                    onClick={onCancel}
                    disabled={busy}
                    className="inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-rose-400/40 bg-rose-500/10 px-5 font-display text-sm font-bold text-rose-200 transition hover:border-rose-300/70 hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/50"
                  >
                    {busy ? <SpinnerIcon className="h-4 w-4 animate-spin" /> : null}
                    {busy ? "Cancelling…" : "Cancel table & refund"}
                  </button>
                ) : userId ? (
                  <button
                    type="button"
                    onClick={onJoin}
                    disabled={busy}
                    className="inline-flex h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 px-6 font-display text-base font-bold text-emerald-950 shadow-[0_16px_40px_-12px_rgba(16,185,129,0.8)] transition hover:from-emerald-300 hover:to-emerald-500 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300/60"
                  >
                    {busy ? <SpinnerIcon className="h-4 w-4 animate-spin" /> : <LockIcon className="h-4 w-4" />}
                    {busy ? "Locking stake…" : `Join for ${formatUsd(table.wagerCents)}`}
                  </button>
                ) : (
                  <Link
                    href={`/login?next=${encodeURIComponent(`/tables/${table.id}`)}`}
                    className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 px-6 font-display text-base font-bold text-emerald-950 shadow-[0_16px_40px_-12px_rgba(16,185,129,0.8)] transition hover:from-emerald-300 hover:to-emerald-500"
                  >
                    Sign in to join for {formatUsd(table.wagerCents)}
                  </Link>
                )}
              </div>

              <div className="mt-6 flex w-full justify-center">
                <TableShareCard
                  context={shareContext}
                  heading={mySide === "HOST" ? "Share Invite Link · Call Out a Challenger" : "Share This Open Table"}
                />
              </div>

              <ul className="mt-7 grid w-full max-w-2xl gap-2 text-left text-xs text-zinc-400 sm:grid-cols-3">
                {[
                  { title: "Stake locked at join", body: "Both wagers move into escrow before round 1 starts." },
                  { title: "Cancel = full refund", body: "While the table is open the host can pull out with zero fees." },
                  { title: "Expires automatically", body: "Unclaimed tables release the host's stake when the timer hits zero." },
                ].map((item) => (
                  <li key={item.title} className="rounded-xl border border-white/[0.06] bg-black/20 px-3.5 py-3">
                    <p className="flex items-center gap-1.5 font-display text-xs font-semibold text-zinc-200">
                      <ShieldCheckIcon className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      {item.title}
                    </p>
                    <p className="mt-1.5 leading-relaxed">{item.body}</p>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </section>

      <p className="mt-4 break-all px-1 font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-600">
        table {table.id} · server seed hash {table.serverSeedHash.slice(0, 20)}… · seed stays secret until settlement
      </p>
    </div>
  );
}
