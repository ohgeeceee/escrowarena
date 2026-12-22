"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LockIcon, SpinnerIcon } from "@/components/arena/icons";
import { playSfx } from "@/lib/arena/audio";
import type { ApiUser } from "@/lib/client-types";
import { GAME_CATALOG, getGameDef, isGameType } from "@/lib/games";
import { readStoredUserId, storeUserId } from "@/lib/identity";
import { formatUsd, parseDollarsToCents } from "@/lib/money";
import type { GameType } from "@/types/domain";

const WAGER_PRESETS = ["1.00", "5.00", "25.00", "100.00"] as const;

/** "Create a table" control deck — uses authenticated session (or dev picker in dev mode). */
export default function CreateTableForm() {
  const router = useRouter();
  const [sessionUser, setSessionUser] = useState<ApiUser | null>(null);
  const [devAuthEnabled, setDevAuthEnabled] = useState(false);
  const [authLoaded, setAuthLoaded] = useState(false);

  const [devUsers, setDevUsers] = useState<ApiUser[]>([]);
  const [devUserId, setDevUserId] = useState("");
  const [gameType, setGameType] = useState<GameType>("RPS");
  const [format, setFormat] = useState<"BO1" | "BO3">("BO1");
  const [wager, setWager] = useState("5.00");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const param = new URLSearchParams(window.location.search).get("game")?.toUpperCase();
    if (param && isGameType(param)) setGameType(param);
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { user?: ApiUser | null; devAuthEnabled?: boolean } | null) => {
        if (!active) return;
        const me = data?.user ?? null;
        const devAllowed = Boolean(data?.devAuthEnabled);
        setSessionUser(me);
        setDevAuthEnabled(devAllowed);
        setAuthLoaded(true);

        if (!me && devAllowed) {
          const stored = readStoredUserId();
          fetch("/api/dev/users", { cache: "no-store" })
            .then((res) => (res.ok ? res.json() : null))
            .then((uData: { users?: ApiUser[] } | null) => {
              if (!active) return;
              const list = uData?.users ?? [];
              setDevUsers(list);
              const initial =
                stored && list.some((u) => u.id === stored) ? stored : (list[0]?.id ?? "");
              setDevUserId(initial);
            })
            .catch(() => undefined);
        }
      })
      .catch(() => {
        if (active) setAuthLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const activeUser = sessionUser ?? (devAuthEnabled ? (devUsers.find((u) => u.id === devUserId) ?? null) : null);

  let potPreview: string | null = null;
  try {
    potPreview = formatUsd(parseDollarsToCents(wager) * 2n);
  } catch {
    potPreview = null;
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (!activeUser) {
      setError("Please sign in first to open a table.");
      return;
    }
    let wagerCents: bigint;
    try {
      wagerCents = parseDollarsToCents(wager);
    } catch {
      setError("Enter the wager in dollars, e.g. 5 or 2.50.");
      return;
    }
    setBusy(true);
    playSfx("lock");
    try {
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (!sessionUser && devAuthEnabled && devUserId) {
        storeUserId(devUserId);
        headers["x-user-id"] = devUserId;
      }
      const res = await fetch("/api/tables", {
        method: "POST",
        headers,
        body: JSON.stringify({ gameType, format, wagerCents: wagerCents.toString() }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error?.message ?? `Could not create table (${res.status})`);
        return;
      }
      router.push(`/tables/${data.table.id}`);
    } catch {
      setError("Network error while creating the table.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="glass-panel overflow-hidden rounded-[24px] sm:rounded-[28px]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-3 sm:px-6">
        <div>
          <p className="hud-label text-emerald-300/80">Live P2P</p>
          <h2 className="mt-1 font-display text-lg font-bold text-zinc-100">Open a table</h2>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/25 bg-amber-400/[0.07] px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-amber-200/90">
          <LockIcon className="h-3 w-3" />
          Stake locked in escrow
        </span>
      </div>

      <div className="space-y-5 px-4 py-5 sm:px-6">
        {/* game grid */}
        <fieldset>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <legend className="hud-label">1. Choose Game (10 available)</legend>
            <span className="text-xs text-zinc-400">{getGameDef(gameType).rulesSummary}</span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {GAME_CATALOG.map((option) => {
              const active = gameType === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setGameType(option.id);
                    playSfx("click");
                  }}
                  className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/50 ${
                    active
                      ? "border-emerald-400/60 bg-emerald-500/[0.12] shadow-[0_0_28px_-14px_rgba(16,185,129,0.85)]"
                      : "border-white/[0.08] bg-black/25 hover:border-white/20"
                  }`}
                >
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-base ${
                      active
                        ? "border-emerald-400/40 bg-emerald-500/15"
                        : "border-white/10 bg-white/[0.03]"
                    }`}
                  >
                    {option.emoji}
                  </span>
                  <span className="min-w-0">
                    <span
                      className={`block truncate font-display text-xs font-semibold ${
                        active ? "text-emerald-100" : "text-zinc-200"
                      }`}
                    >
                      {option.shortName}
                    </span>
                    <span className="block truncate font-mono text-[9px] uppercase tracking-[0.1em] text-zinc-500">
                      {option.category}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>

        <div className="grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">

        {/* player + format */}
        <div className="grid content-start gap-4">
          <div>
            <span className="hud-label mb-2 block">Playing as</span>
            {!authLoaded ? (
              <div className="arena-input flex items-center text-xs text-zinc-500">Checking session…</div>
            ) : sessionUser ? (
              <div className="flex h-11 items-center justify-between gap-2 rounded-xl border border-emerald-400/25 bg-emerald-500/[0.06] px-3.5">
                <div className="min-w-0">
                  <p className="truncate font-display text-sm font-semibold text-zinc-100">
                    {sessionUser.displayName}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="mono-tabular font-mono text-xs font-bold text-emerald-300">
                    {formatUsd(sessionUser.wallet?.balanceCents ?? "0")}
                  </span>
                  <Link
                    href="/dashboard"
                    className="rounded-md border border-emerald-400/30 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-emerald-200 hover:bg-emerald-500/25"
                  >
                    + Load
                  </Link>
                </div>
              </div>
            ) : devAuthEnabled ? (
              <select
                className="arena-select arena-input font-medium"
                value={devUserId}
                onChange={(e) => {
                  setDevUserId(e.target.value);
                  storeUserId(e.target.value);
                  playSfx("click");
                }}
              >
                {devUsers.length === 0 ? <option value="">No users</option> : null}
                {devUsers.map((u) => (
                  <option key={u.id} value={u.id} className="bg-[#141417]">
                    {u.displayName} · {formatUsd(u.wallet?.balanceCents ?? "0")}
                  </option>
                ))}
              </select>
            ) : (
              <div className="flex h-11 items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/30 px-3">
                <span className="text-xs text-zinc-400">Sign in to stake</span>
                <div className="flex items-center gap-1.5">
                  <Link
                    href="/login?next=/"
                    className="rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-200 hover:bg-white/[0.12]"
                  >
                    Sign in
                  </Link>
                  <Link
                    href="/register"
                    className="rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-emerald-200 hover:bg-emerald-500/25"
                  >
                    Join
                  </Link>
                </div>
              </div>
            )}
          </div>

          <div>
            <span className="hud-label mb-2 block">Format</span>
            <div className="flex items-center gap-1 rounded-xl border border-white/[0.07] bg-black/30 p-1">
              {(
                [
                  { value: "BO1" as const, label: "Best of 1", pips: 1 },
                  { value: "BO3" as const, label: "Best of 3", pips: 2 },
                ]
              ).map((option) => {
                const active = format === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setFormat(option.value);
                      playSfx("click");
                    }}
                    className={`flex h-9 flex-1 cursor-pointer items-center justify-center gap-2 rounded-[10px] font-mono text-[10px] font-semibold uppercase tracking-[0.12em] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/50 ${
                      active
                        ? "bg-emerald-500/20 text-emerald-200 shadow-[inset_0_0_0_1px_rgba(16,185,129,0.38)]"
                        : "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200"
                    }`}
                  >
                    {option.label}
                    <span className="flex items-center gap-0.5">
                      {Array.from({ length: option.pips }).map((_, index) => (
                        <span
                          key={index}
                          className={`h-1.5 w-1.5 rounded-full ${
                            active ? "bg-emerald-400" : "bg-zinc-600"
                          }`}
                        />
                      ))}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* wager */}
        <div className="grid content-start gap-2">
          <label className="block">
            <span className="hud-label mb-2 flex items-center justify-between">
              <span>Wager (USD)</span>
              {potPreview ? (
                <span className="normal-case tracking-normal text-amber-200/80">
                  pot {potPreview}
                </span>
              ) : null}
            </span>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm text-zinc-500">
                $
              </span>
              <input
                className="arena-input mono-tabular pl-7 font-mono font-semibold"
                value={wager}
                onChange={(e) => setWager(e.target.value)}
                inputMode="decimal"
                aria-label="Wager in US dollars"
              />
            </div>
          </label>
          <div className="grid grid-cols-4 gap-1.5">
            {WAGER_PRESETS.map((preset) => {
              const active = wager === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setWager(preset);
                    playSfx("click");
                  }}
                  className={`h-8 cursor-pointer rounded-lg border font-mono text-[10px] font-semibold tracking-[0.04em] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/50 ${
                    active
                      ? "border-amber-400/50 bg-amber-400/15 text-amber-200"
                      : "border-white/[0.08] bg-white/[0.02] text-zinc-400 hover:border-white/20 hover:text-zinc-200"
                  }`}
                >
                  ${Number(preset).toFixed(0)}
                </button>
              );
            })}
          </div>
        </div>
        </div>
      </div>

      <div className="flex flex-col gap-3 border-t border-white/[0.06] bg-black/20 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="min-w-0">
          <p className="text-xs leading-relaxed text-zinc-400">
            The wager is locked from{" "}
            <span className="font-semibold text-zinc-200">
              {activeUser ? activeUser.displayName : "your"}
            </span>{" "}
            wallet immediately. Cancel for a full refund while the table is still open.
          </p>
          {error ? (
            <p role="alert" className="mt-1.5 text-xs text-rose-300">
              {error}
            </p>
          ) : null}
        </div>
        <button
          type="submit"
          disabled={busy || !activeUser}
          className="btn-shine inline-flex h-11 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl border border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 px-5 font-display text-sm font-bold text-emerald-950 shadow-[0_12px_34px_-12px_rgba(16,185,129,0.75)] transition hover:from-emerald-300 hover:to-emerald-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300/60 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? <SpinnerIcon className="h-4 w-4 animate-spin" /> : <LockIcon className="h-4 w-4" />}
          {busy ? "Locking stake…" : "Open table"}
        </button>
      </div>
    </form>
  );
}
