"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import ArenaContainer from "@/components/arena/ArenaContainer";
import { TableShareCard, TableShareMenu } from "@/components/TableShareControls";
import { SpinnerIcon } from "@/components/arena/icons";
import type {
  ArenaMatchState,
  ArenaPhase,
  ArenaPlayerInfo,
  ArenaRoundResult,
  ArenaRoundWinner,
  ArenaSide,
} from "@/lib/arena/types";
import { roundsToWin } from "@/lib/arena/types";
import type {
  ApiPlayer,
  ApiRound,
  ApiTable,
  ApiTableEvent,
  ApiTableState,
  ApiUser,
} from "@/lib/client-types";
import { formatMoveLabel, getGameDef } from "@/lib/games";
import { readStoredUserId, storeUserId } from "@/lib/identity";
import { formatUsd } from "@/lib/money";
import ActivityPanels from "./ActivityPanels";
import WaitingRoom from "./WaitingRoom";

/**
 * Live P2P table screen.
 *
 * - State comes from GET /api/tables/:id (the authoritative snapshot).
 * - Socket.IO pushes `table:event` for every committed TableEvent; each one
 *   triggers a state refetch. If Socket.IO is not reachable (for example a
 *   plain `next start` without the custom server) the screen falls back to
 *   polling every 2 seconds.
 * - Commit and reveal happen in the browser: the nonce is random, the hash is
 *   sha256(`${move}:${nonce}:${userId}`) via Web Crypto, and the (move, nonce)
 *   pair is kept in localStorage until reveal so a refresh doesn't lose it.
 * - Server state is mapped onto the same backend-agnostic `ArenaContainer`
 *   contract that powers the local Play-vs-Bot demo. A round that resolves
 *   while this tab is watching is handed to the stage as `roundResult`; the
 *   next round is already open on the server and appears once the reveal
 *   animation calls `onRevealComplete`.
 */

type RealtimeMode = "connecting" | "live" | "polling";
type PendingCommit = { roundNumber: number; move: string; nonce: string; hash: string };

const POLL_INTERVAL_MS = 2_000;
const EVENT_LOG_LIMIT = 24;
const CLOCK_INTERVAL_MS = 200;

/* ── browser-held commit secrets ─────────────────────────────────────────── */

function pendingKey(tableId: string, userId: string, roundNumber: number): string {
  return `wager-arena:pending:${tableId}:${userId}:${roundNumber}`;
}

function loadPending(tableId: string, userId: string, roundNumber: number): PendingCommit | null {
  try {
    const raw = window.localStorage.getItem(pendingKey(tableId, userId, roundNumber));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingCommit>;
    if (
      parsed.roundNumber === roundNumber &&
      typeof parsed.move === "string" &&
      typeof parsed.nonce === "string" &&
      typeof parsed.hash === "string"
    ) {
      return parsed as PendingCommit;
    }
  } catch {
    /* ignore corrupt storage */
  }
  return null;
}

function savePending(tableId: string, userId: string, pending: PendingCommit): void {
  try {
    window.localStorage.setItem(pendingKey(tableId, userId, pending.roundNumber), JSON.stringify(pending));
  } catch {
    /* storage unavailable */
  }
}

function clearPending(tableId: string, userId: string, roundNumber: number): void {
  try {
    window.localStorage.removeItem(pendingKey(tableId, userId, roundNumber));
  } catch {
    /* storage unavailable */
  }
}

function randomNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(value: string): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error("Web Crypto is unavailable — open the app on localhost or over HTTPS.");
  }
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/* ── server → arena mapping ──────────────────────────────────────────────── */

function sideOf(table: ApiTable, userId: string | null): ArenaSide | null {
  if (!userId) return null;
  if (table.hostId === userId) return "host";
  if (table.opponentId === userId) return "opponent";
  return null;
}

function buildRoundResult(
  round: ApiRound,
  table: ApiTable,
  timeoutReason: string | null,
): ArenaRoundResult {
  const winnerSide: ArenaSide | null =
    round.winnerId === null
      ? null
      : round.winnerId === table.hostId
        ? "host"
        : round.winnerId === table.opponentId
          ? "opponent"
          : null;

  let winner: ArenaRoundWinner;
  if (round.state === "REVEALED") winner = winnerSide ?? "draw";
  else if (round.state === "VOID") winner = "void";
  else winner = winnerSide ?? "void"; // TIMED_OUT: forfeit winner, or void when nobody is at fault

  let reason: string | null;
  if (round.state === "TIMED_OUT") reason = timeoutReason ?? (winnerSide ? "FORFEIT" : "NO_COMMITS");
  else if (round.state === "VOID") reason = "SAME_CALL";
  else if (winnerSide) reason = "SCORE";
  else reason = "DRAW";

  return {
    roundNumber: round.roundNumber,
    hostMove: round.hostMove,
    opponentMove: round.opponentMove,
    coin: round.coin ?? null,
    roundOutcome: round.roundOutcome ?? round.coin ?? null,
    winner,
    winnerSide,
    reason,
  };
}

/* ── small chrome pieces ─────────────────────────────────────────────────── */

function ShellMessage({
  title,
  tone = "info",
  children,
}: {
  title: string;
  tone?: "info" | "error";
  children: React.ReactNode;
}) {
  return (
    <main className="mx-auto flex min-h-[70vh] w-full max-w-2xl flex-col justify-center px-4 py-10">
      <div className="glass-panel rounded-3xl px-6 py-8 text-center sm:px-10">
        <span
          className={`mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border ${
            tone === "error"
              ? "border-rose-500/40 bg-rose-500/10 text-rose-300"
              : "border-emerald-400/30 bg-emerald-500/10 text-emerald-300"
          }`}
        >
          {tone === "info" ? <SpinnerIcon className="h-5 w-5 animate-spin" /> : <span className="text-lg font-bold">!</span>}
        </span>
        <h1 className="mt-4 font-display text-xl font-bold text-white">{title}</h1>
        <div className="mt-2 text-sm leading-relaxed text-zinc-400">{children}</div>
        <Link
          href="/"
          className="mt-6 inline-flex h-11 items-center justify-center rounded-xl border border-white/12 bg-white/[0.04] px-5 font-display text-sm font-bold text-zinc-200 transition hover:border-white/25 hover:bg-white/[0.08]"
        >
          ← Back to lobby
        </Link>
      </div>
    </main>
  );
}

function IdentityPicker({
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
        Sign in
      </Link>
    );
  }
  return (
    <label className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/10 bg-black/30 px-3">
      <span className="hud-label hidden lg:inline">Acting as</span>
      <select
        aria-label="Acting as"
        className="max-w-[110px] cursor-pointer bg-transparent font-mono text-[11px] font-medium text-zinc-100 outline-none sm:max-w-[160px]"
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

/* ── TableRoom ───────────────────────────────────────────────────────────── */

export default function TableRoom({ tableId }: { tableId: string }) {
  const router = useRouter();
  const [state, setState] = useState<ApiTableState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sessionUser, setSessionUser] = useState<ApiUser | null>(null);
  const [devAuthEnabled, setDevAuthEnabled] = useState(false);
  const [users, setUsers] = useState<ApiUser[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  const [realtime, setRealtime] = useState<RealtimeMode>("connecting");
  const [events, setEvents] = useState<ApiTableEvent[]>([]);
  const [nowMs, setNowMs] = useState(0);
  const [pending, setPending] = useState<PendingCommit | null>(null);
  const [featuredRoundNumber, setFeaturedRoundNumber] = useState<number | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const busyRef = useRef(false);
  const stateRef = useRef<ApiTableState | null>(null);
  stateRef.current = state;
  const userIdRef = useRef<string | null>(null);
  userIdRef.current = userId;
  const timeoutReasonRef = useRef<Map<number, string>>(new Map());
  const resolvedSeenRef = useRef<{ matchId: string | null; rounds: Set<number> }>({
    matchId: null,
    rounds: new Set(),
  });

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`/api/tables/${tableId}`, { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setLoadError(data?.error?.message ?? `Could not load table (${res.status})`);
        return;
      }
      setLoadError(null);
      setState(data as ApiTableState);
    } catch {
      setLoadError("Network error while loading the table.");
    }
  }, [tableId]);

  // Identity: real session user first; fall back to dev directory only when dev auth is enabled.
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
        if (me) {
          setUserId(me.id);
          return;
        }
        if (devAllowed) {
          setUserId(readStoredUserId());
          fetch("/api/dev/users", { cache: "no-store" })
            .then((res) => (res.ok ? res.json() : null))
            .then((uData: { users?: ApiUser[] } | null) => {
              if (!active) return;
              const list = uData?.users ?? [];
              setUsers(list);
              setUserId((current) => current ?? list[0]?.id ?? null);
            })
            .catch(() => undefined);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  // Ticking clock for the countdown (starts at 0 to keep SSR/client markup equal).
  useEffect(() => {
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), CLOCK_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, []);

  // Socket.IO subscription; polling fallback covers a missing custom server.
  useEffect(() => {
    let cancelled = false;
    const socket = io({
      path: process.env.NEXT_PUBLIC_SOCKET_IO_PATH ?? "/socket.io",
      auth: { userId: userId ?? undefined },
      transports: ["websocket", "polling"],
      reconnectionDelayMax: 5_000,
    });
    socketRef.current = socket;

    socket.on("connect", () => {
      if (cancelled) return;
      setRealtime("live");
      socket.emit("subscribe", { tableId });
      void refresh();
    });
    socket.on("disconnect", () => {
      if (!cancelled) setRealtime("connecting");
    });
    socket.on("connect_error", () => {
      if (!cancelled) setRealtime((current) => (current === "live" ? "connecting" : "polling"));
    });
    socket.on("server:resync", () => {
      if (!cancelled) void refresh();
    });
    socket.on("table:event", (event: ApiTableEvent) => {
      if (cancelled || event.tableId !== tableId) return;
      setRealtime("live");
      const payload = (event.payload ?? {}) as Record<string, unknown>;
      if (
        event.type === "ROUND_TIMED_OUT" &&
        typeof payload.roundNumber === "number" &&
        typeof payload.reason === "string"
      ) {
        timeoutReasonRef.current.set(payload.roundNumber, payload.reason);
      }
      setEvents((prev) => [event, ...prev.filter((e) => e.id !== event.id)].slice(0, EVENT_LOG_LIMIT));
      void refresh();
    });

    return () => {
      cancelled = true;
      socket.removeAllListeners();
      socket.disconnect();
      if (socketRef.current === socket) socketRef.current = null;
    };
  }, [tableId, userId, refresh]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      if (!socketRef.current?.connected) void refresh();
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [refresh]);

  /* ── surface a freshly resolved round to the stage ───────────────────── */

  useEffect(() => {
    const match = state?.match;
    if (!match) return;
    const resolved = match.rounds.filter((round) => round.state !== "AWAITING_MOVES");
    const seen = resolvedSeenRef.current;
    if (seen.matchId !== match.id) {
      // First snapshot for this match: whatever is already resolved is history.
      resolvedSeenRef.current = {
        matchId: match.id,
        rounds: new Set(resolved.map((round) => round.roundNumber)),
      };
      return;
    }
    const fresh = resolved.filter((round) => !seen.rounds.has(round.roundNumber));
    if (fresh.length === 0) return;
    for (const round of fresh) seen.rounds.add(round.roundNumber);
    const latest = fresh.reduce((a, b) => (a.roundNumber > b.roundNumber ? a : b));
    setFeaturedRoundNumber(latest.roundNumber);
  }, [state]);

  const table = state?.table ?? null;
  const match = state?.match ?? null;
  const activeRound = useMemo(
    () => match?.rounds.find((round) => round.state === "AWAITING_MOVES") ?? null,
    [match],
  );
  const activeRoundNumber = activeRound?.roundNumber ?? null;

  // Load the browser-held secret for the active round, if any.
  useEffect(() => {
    if (!userId || activeRoundNumber === null) {
      setPending(null);
      return;
    }
    setPending(loadPending(tableId, userId, activeRoundNumber));
  }, [tableId, userId, activeRoundNumber]);

  const mySide = table && userId ? sideOf(table, userId) : null;
  const localSide: ArenaSide = mySide ?? "host";

  async function postJson(
    path: string,
    body: unknown,
  ): Promise<{ ok: boolean; data: Record<string, unknown> | null }> {
    const res = await fetch(path, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(!sessionUser && devAuthEnabled && userId ? { "x-user-id": userId } : {}),
      },
      body: JSON.stringify(body ?? {}),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const err = data?.error as { code?: string; message?: string } | undefined;
      setActionError(err?.message ?? `Request failed (${res.status})`);
      return { ok: false, data: null };
    }
    return { ok: true, data };
  }

  async function handleJoin() {
    if (!userId || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setActionError(null);
    try {
      storeUserId(userId);
      await postJson(`/api/tables/${tableId}/join`, {});
      await refresh();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function handleCancel() {
    if (!userId || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setActionError(null);
    try {
      await postJson(`/api/tables/${tableId}/cancel`, {});
      await refresh();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function handleCommit(move: string) {
    const snapshot = stateRef.current;
    const activeUser = userIdRef.current;
    const round = snapshot?.match?.rounds.find((r) => r.state === "AWAITING_MOVES") ?? null;
    if (!snapshot || !activeUser || !round || busyRef.current || featuredRoundNumber !== null) return;
    const side = sideOf(snapshot.table, activeUser);
    if (!side) return;
    const existing = side === "host" ? round.hostMoveHash : round.opponentMoveHash;
    if (existing) return;
    if (new Date(round.deadlineAt).getTime() <= Date.now()) {
      setActionError("The commit deadline has passed — waiting for the round to settle.");
      void refresh();
      return;
    }

    busyRef.current = true;
    setBusy(true);
    setActionError(null);
    try {
      storeUserId(activeUser);
      const nonce = randomNonce();
      const hash = await sha256Hex(`${move}:${nonce}:${activeUser}`);
      const secret: PendingCommit = { roundNumber: round.roundNumber, move, nonce, hash };
      // Persist before the request: even if the response is lost, the reveal
      // still works from this browser.
      savePending(tableId, activeUser, secret);
      setPending(secret);
      await postJson(`/api/tables/${tableId}/commit`, {
        roundNumber: round.roundNumber,
        moveHash: hash,
      });
      await refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function handleReveal() {
    const snapshot = stateRef.current;
    const activeUser = userIdRef.current;
    const round = snapshot?.match?.rounds.find((r) => r.state === "AWAITING_MOVES") ?? null;
    if (
      !snapshot ||
      !activeUser ||
      !round ||
      !pending ||
      pending.roundNumber !== round.roundNumber ||
      busyRef.current
    ) {
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setActionError(null);
    try {
      const { ok } = await postJson(`/api/tables/${tableId}/reveal`, {
        roundNumber: round.roundNumber,
        move: pending.move,
        nonce: pending.nonce,
      });
      if (ok) {
        clearPending(tableId, activeUser, round.roundNumber);
        setPending(null);
      }
      await refresh();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const handleRevealComplete = useCallback(() => {
    setFeaturedRoundNumber(null);
  }, []);

  function chooseIdentity(id: string) {
    setUserId(id);
    if (id) storeUserId(id);
    setActionError(null);
  }

  /* ── guards: loading / error / non-arena states ──────────────────────── */

  if (loadError && !state) {
    return (
      <ShellMessage title="Table unavailable" tone="error">
        <p>{loadError}</p>
        <p className="mt-2 break-all font-mono text-[11px] text-zinc-500">{tableId}</p>
      </ShellMessage>
    );
  }

  if (!state || !table) {
    return (
      <ShellMessage title="Loading table…">
        <p>Fetching the latest snapshot from the arena server.</p>
      </ShellMessage>
    );
  }

  if (table.state === "OPEN" || table.state === "CANCELLED" || table.state === "EXPIRED") {
    return (
      <WaitingRoom
        table={table}
        players={state.players}
        sessionUser={sessionUser}
        devAuthEnabled={devAuthEnabled}
        users={users}
        userId={userId}
        onChangeUser={chooseIdentity}
        mySide={mySide === "host" ? "HOST" : mySide === "opponent" ? "OPPONENT" : null}
        realtime={realtime}
        busy={busy}
        nowMs={nowMs}
        error={actionError}
        onJoin={handleJoin}
        onCancel={handleCancel}
        onDemo={() => router.push("/arena")}
      />
    );
  }

  if (!match) {
    return (
      <ShellMessage title="Table is starting…">
        <p>The match record is being created. This page refreshes itself automatically.</p>
      </ShellMessage>
    );
  }

  /* ── live arena mapping ──────────────────────────────────────────────── */

  const featuredRound =
    featuredRoundNumber !== null
      ? (match.rounds.find((round) => round.roundNumber === featuredRoundNumber) ?? null)
      : null;
  const featuredActive = featuredRound !== null;
  const lastResolved = match.rounds
    .filter((round) => round.state !== "AWAITING_MOVES")
    .reduce<ApiRound | null>((acc, round) => (!acc || round.roundNumber > acc.roundNumber ? round : acc), null);

  const displayRoundNumber = featuredRound?.roundNumber ?? activeRound?.roundNumber ?? lastResolved?.roundNumber ?? 1;
  const tableFinished = table.state === "COMPLETED";
  const spectator = mySide === null;

  const hostInfo: ArenaPlayerInfo = {
    id: table.hostId,
    name: state.players.host?.displayName ?? "Host",
    tag: "HOST",
    isYou: mySide === "host",
  };
  const opponentInfo: ArenaPlayerInfo = {
    id: table.opponentId ?? "opponent",
    name: state.players.opponent?.displayName ?? "Opponent",
    tag: "OPP",
    isYou: mySide === "opponent",
  };

  const myHash = activeRound && mySide ? (mySide === "host" ? activeRound.hostMoveHash : activeRound.opponentMoveHash) : null;
  const oppHash = activeRound && mySide ? (mySide === "host" ? activeRound.opponentMoveHash : activeRound.hostMoveHash) : null;
  const myRevealed = activeRound && mySide ? (mySide === "host" ? activeRound.hostMove : activeRound.opponentMove) : null;
  const oppRevealed = activeRound && mySide ? (mySide === "host" ? activeRound.opponentMove : activeRound.hostMove) : null;
  const bothCommitted =
    activeRound !== null && activeRound.hostMoveHash !== null && activeRound.opponentMoveHash !== null;
  const localLocked = myHash !== null;
  const opponentLocked = oppHash !== null;
  const pendingForActive =
    pending && activeRound && pending.roundNumber === activeRound.roundNumber ? pending : null;
  const localMove = myRevealed ?? pendingForActive?.move ?? null;

  const timerActive = table.state === "IN_PROGRESS" && activeRound !== null && !featuredActive;
  const remainingMs =
    timerActive && activeRound && nowMs > 0
      ? Math.max(0, new Date(activeRound.deadlineAt).getTime() - nowMs)
      : null;
  const expired = remainingMs === 0;

  const roundResult = featuredRound
    ? buildRoundResult(featuredRound, table, timeoutReasonRef.current.get(featuredRound.roundNumber) ?? null)
    : null;

  let phase: ArenaPhase;
  if (featuredActive) phase = "resolving";
  else if (tableFinished) phase = "match-complete";
  else if (activeRound) phase = bothCommitted ? "awaiting-reveal" : localLocked ? "committing" : "idle";
  else phase = "resolving";

  const matchWinner: ArenaSide | null =
    tableFinished && match.winnerId
      ? match.winnerId === table.hostId
        ? "host"
        : match.winnerId === table.opponentId
          ? "opponent"
          : null
      : null;
  const payoutCents = match.winnerId
    ? (BigInt(match.potCents) - BigInt(match.rakeCents)).toString()
    : null;

  const arenaMatch: ArenaMatchState = {
    gameType: table.gameType,
    format: table.format,
    bestOf: match.bestOf,
    roundNumber: displayRoundNumber,
    hostScore: match.hostScore,
    opponentScore: match.opponentScore,
    phase,
    winner: matchWinner,
    endReason: match.endReason,
    potCents: match.potCents,
    wagerCents: table.wagerCents,
    payoutCents,
    rakeCents: match.rakeCents,
    maxRounds: table.format === "BO3" ? 7 : 3,
  };

  // While the featured round plays its reveal, keep the locked rail describing
  // that round rather than the already-open next one.
  const stageLocalLocked = featuredActive ? true : localLocked;
  const stageOpponentLocked = featuredActive ? true : opponentLocked;
  const stageLocalMove = featuredActive
    ? ((localSide === "host" ? featuredRound.hostMove : featuredRound.opponentMove) ?? localMove)
    : localMove;

  let hint: string | undefined;
  if (featuredActive || tableFinished) {
    hint = undefined;
  } else if (spectator) {
    hint = "Spectating live — pick a player identity above to take a seat.";
  } else if (expired) {
    hint = "Deadline passed — the timeout worker is settling this round.";
  } else if (bothCommitted && !myRevealed) {
    hint = pendingForActive
      ? oppRevealed
        ? `${opponentInfo.name} revealed ${oppRevealed}. Your move is still secret — reveal it now.`
        : `Both hashes are locked (${myHash ? `${myHash.slice(0, 12)}…` : "yours"}). Reveal your move — it cannot change their committed move.`
      : `This browser doesn't hold your move + nonce for round ${activeRound?.roundNumber}. Reveal from the device that committed, or the round will time out.`;
  } else if (myRevealed && !oppRevealed) {
    hint = `You revealed ${myRevealed}. Waiting for ${opponentInfo.name} to reveal before the round resolves…`;
  } else if (myRevealed && oppRevealed) {
    hint = "Both moves revealed — resolving the round…";
  } else if (!localLocked && opponentLocked) {
    hint = `${opponentInfo.name} has already sealed a move — lock yours in before the clock runs out.`;
  }

  const canReveal = timerActive && !spectator && !expired && bothCommitted && !myRevealed && pendingForActive !== null;
  const primaryAction = canReveal
    ? {
        label: `Reveal ${formatMoveLabel(table.gameType, pendingForActive.move)}`,
        onClick: handleReveal,
        busy,
        tone: "amber" as const,
      }
    : null;

  const fairnessStatus = tableFinished
    ? match.endReason === "VOID"
      ? "Match void · stakes refunded"
      : `Settled · ${(match.endReason ?? "SCORE").toLowerCase()}${match.rakeCents && match.rakeCents !== "0" ? ` · rake ${formatUsd(match.rakeCents)}` : ""}`
    : featuredActive && featuredRound
      ? `Round ${featuredRound.roundNumber} · resolving showdown`
      : activeRound
        ? bothCommitted
          ? `Round ${activeRound.roundNumber} · reveal phase`
          : localLocked
            ? `Round ${activeRound.roundNumber} · your move sealed`
            : `Round ${activeRound.roundNumber} · commit phase`
        : "Syncing round…";
  const fairnessTone: "emerald" | "amber" | "crimson" | "zinc" = tableFinished
    ? match.endReason === "VOID"
      ? "amber"
      : "emerald"
    : bothCommitted || localLocked || (activeRound !== null && opponentLocked)
      ? "amber"
      : "emerald";

  const notice = actionError
    ? { tone: "error" as const, text: actionError }
    : loadError
      ? { tone: "warn" as const, text: `Connection hiccup: ${loadError}` }
      : null;

  const gameLabel = getGameDef(table.gameType).name;
  const shareContext = {
    tableId: table.id,
    gameType: table.gameType,
    format: table.format,
    wagerCents: table.wagerCents,
    hostName: hostInfo.name,
    opponentName: opponentInfo.name,
    state: table.state,
    hostScore: match.hostScore,
    opponentScore: match.opponentScore,
    isHost: mySide === "host",
  };

  return (
    <ArenaContainer
      match={arenaMatch}
      host={hostInfo}
      opponent={opponentInfo}
      localSide={localSide}
      spectator={spectator}
      localLocked={stageLocalLocked}
      opponentLocked={stageOpponentLocked}
      localMove={stageLocalMove}
      revealedMoves={
        activeRound
          ? { host: activeRound.hostMove, opponent: activeRound.opponentMove }
          : null
      }
      roundResult={roundResult}
      timeRemaining={remainingMs}
      timeTotal={30_000}
      timerLabel={bothCommitted ? "Reveal window" : "Commit window"}
      hint={hint}
      lockNotice={
        localLocked && !opponentLocked && !featuredActive && !expired
          ? `Hash ${myHash ? `${myHash.slice(0, 14)}…` : "sealed"} sent — waiting for ${opponentInfo.name} to commit`
          : null
      }
      disabled={busy || tableFinished || featuredActive || table.state !== "IN_PROGRESS"}
      onCommitMove={(move) => void handleCommit(move)}
      onRevealComplete={handleRevealComplete}
      primaryAction={primaryAction}
      demo={false}
      onDemoChange={(next) => {
        if (next) router.push("/arena");
      }}
      topControls={
        <>
          <TableShareMenu context={shareContext} size="md" />
          <IdentityPicker
            sessionUser={sessionUser}
            devAuthEnabled={devAuthEnabled}
            users={users}
            userId={userId}
            tableId={tableId}
            onChange={chooseIdentity}
          />
        </>
      }
      fairness={{
        serverSeedHash: table.serverSeedHash,
        serverSeed: table.serverSeed ?? null,
        clientSeedHost: table.clientSeedHost,
        clientSeedOpponent: table.clientSeedOpponent,
        gameType: table.gameType,
        statusLabel: fairnessStatus,
        statusTone: fairnessTone,
        isDemo: false,
        verifyHref: `/verify/${tableId}`,
      }}
      exitAction={{ label: "Back to lobby", onClick: () => router.push("/") }}
      notice={notice}
      title="Live P2P table"
      subtitle={`${gameLabel} · Best of ${match.bestOf} · ${formatUsd(table.wagerCents)} each`}
    >
      {tableFinished ? (
        <div className="mt-3">
          <TableShareCard context={shareContext} compact heading="Share Match Result & Fairness Link" />
        </div>
      ) : null}
      <ActivityPanels
        table={table}
        players={state.players}
        match={match}
        events={events}
        realtime={realtime}
      />
      <p className="mt-4 break-all px-1 font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-600">
        table {table.id} · server seed hash {table.serverSeedHash.slice(0, 20)}… · seed stays secret
        until the match is final
      </p>
    </ArenaContainer>
  );
}

export type { ApiPlayer };
