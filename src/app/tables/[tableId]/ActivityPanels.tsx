"use client";

import type { ApiMatch, ApiPlayer, ApiRound, ApiTable, ApiTableEvent } from "@/lib/client-types";
import { formatMoveLabel, formatOutcomeBadge } from "@/lib/games";
import { formatUsd } from "@/lib/money";

type RealtimeMode = "connecting" | "live" | "polling";

const EVENT_TONES: Record<string, string> = {
  ROUND_RESOLVED: "text-emerald-300",
  MATCH_SETTLED: "text-emerald-300",
  MOVE_REVEALED: "text-sky-300",
  MOVE_COMMITTED: "text-zinc-300",
  REVEAL_PHASE_STARTED: "text-amber-300",
  ROUND_STARTED: "text-zinc-400",
  ROUND_TIMED_OUT: "text-amber-300",
  MATCH_VOIDED: "text-amber-300",
  PLAYER_JOINED: "text-emerald-300",
  TABLE_OPENED: "text-zinc-400",
  TABLE_CANCELLED: "text-rose-300",
  TABLE_EXPIRED: "text-rose-300",
};

function shortHash(hash: string | null | undefined): string {
  return hash ? `${hash.slice(0, 12)}…` : "—";
}

function describeEvent(event: ApiTableEvent): string {
  const p = (event.payload ?? {}) as Record<string, unknown>;
  const side = p.side === "HOST" ? "host" : p.side === "OPPONENT" ? "opponent" : "player";
  switch (event.type) {
    case "MOVE_COMMITTED":
      return `Round ${p.roundNumber}: ${side} committed ${shortHash(String(p.moveHash ?? ""))}`;
    case "REVEAL_PHASE_STARTED":
      return `Round ${p.roundNumber}: both committed — reveal phase open`;
    case "MOVE_REVEALED":
      return `Round ${p.roundNumber}: ${side} revealed ${String(p.move ?? "?")}`;
    case "ROUND_RESOLVED": {
      const moves = p.hostMove ? ` (${String(p.hostMove)} vs ${String(p.opponentMove)})` : "";
      const outcomeStr = p.roundOutcome
        ? ` · ${String(p.roundOutcome)}`
        : p.coin
          ? ` · coin ${String(p.coin)}`
          : "";
      const verdict =
        p.winnerId === null || p.winnerId === undefined
          ? p.void
            ? " void — replay"
            : " draw"
          : " — winner decided";
      return `Round ${p.roundNumber} resolved${moves}${outcomeStr}${verdict}`;
    }
    case "ROUND_STARTED":
      return `Round ${p.roundNumber} started — commit your move`;
    case "ROUND_TIMED_OUT":
      return `Round ${p.roundNumber} timed out (${String(p.reason ?? p.outcome ?? "timeout")})`;
    case "MATCH_SETTLED":
      return `Match settled (${String(p.endReason ?? "SCORE")}) — pot ${formatUsd(String(p.potCents ?? "0"))}`;
    case "MATCH_VOIDED":
      return `Match voided (${String(p.reason ?? "VOID")}) — stakes refunded`;
    case "PLAYER_JOINED":
      return "Opponent joined the table";
    case "TABLE_OPENED":
      return "Table opened";
    case "TABLE_CANCELLED":
      return "Table cancelled by host";
    case "TABLE_EXPIRED":
      return "Table expired — host refunded";
    default:
      return event.type;
  }
}

function MoveCell({
  gameType,
  round,
  side,
}: {
  gameType: ApiTable["gameType"];
  round: ApiRound;
  side: "HOST" | "OPPONENT";
}) {
  const move = side === "HOST" ? round.hostMove : round.opponentMove;
  const hash = side === "HOST" ? round.hostMoveHash : round.opponentMoveHash;
  if (move) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <span className="font-display text-[13px] font-bold tracking-[0.04em] text-zinc-100">
          {formatMoveLabel(gameType, move)}
        </span>
        {hash ? (
          <span className="hidden font-mono text-[10px] text-zinc-600 lg:inline" title={hash}>
            {shortHash(hash)}
          </span>
        ) : null}
      </span>
    );
  }
  if (hash) {
    return (
      <span className="font-mono text-[11px] text-amber-300/90" title={hash}>
        {shortHash(hash)}
      </span>
    );
  }
  return <span className="text-zinc-600">—</span>;
}

function statePill(round: ApiRound, isActive: boolean): { label: string; tone: string } {
  if (round.state === "AWAITING_MOVES") {
    return isActive
      ? { label: "live", tone: "border-emerald-400/35 bg-emerald-500/10 text-emerald-300" }
      : { label: "open", tone: "border-white/10 bg-white/[0.04] text-zinc-400" };
  }
  if (round.state === "REVEALED") {
    return { label: "resolved", tone: "border-white/10 bg-white/[0.04] text-zinc-300" };
  }
  if (round.state === "VOID") {
    return { label: "void", tone: "border-amber-400/35 bg-amber-400/10 text-amber-300" };
  }
  return { label: "timed out", tone: "border-amber-400/35 bg-amber-400/10 text-amber-300" };
}

export default function ActivityPanels({
  table,
  players,
  match,
  events,
  realtime,
}: {
  table: ApiTable;
  players: { host: ApiPlayer | null; opponent: ApiPlayer | null };
  match: ApiMatch | null;
  events: ApiTableEvent[];
  realtime: RealtimeMode;
}) {
  const hostName = players.host?.displayName ?? "Host";
  const opponentName = players.opponent?.displayName ?? "Opponent";
  const nameOf = (id: string | null | undefined): string => {
    if (!id) return "—";
    if (id === table.hostId) return hostName;
    if (id === table.opponentId) return opponentName;
    return id.slice(0, 8);
  };

  return (
    <div className="mt-3 grid gap-3 lg:grid-cols-[1.45fr_1fr]">
      {/* round history */}
      <section className="glass-panel-soft overflow-hidden rounded-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-3 sm:px-5">
          <div>
            <h2 className="font-display text-sm font-semibold text-zinc-100">Round history</h2>
            <p className="mt-0.5 font-mono text-[9px] uppercase tracking-[0.16em] text-zinc-500">
              commit hash → revealed move → ruling
            </p>
          </div>
          {match ? (
            <span className="mono-tabular shrink-0 rounded-lg border border-white/10 bg-black/30 px-2.5 py-1 text-[11px] text-zinc-300">
              {match.hostScore} – {match.opponentScore}
            </span>
          ) : null}
        </div>

        {match && match.rounds.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead>
                <tr className="border-b border-white/[0.05] font-mono text-[9px] uppercase tracking-[0.16em] text-zinc-500">
                  <th className="px-4 py-2.5 font-medium sm:px-5">#</th>
                  <th className="px-2 py-2.5 font-medium">Status</th>
                  <th className="px-2 py-2.5 font-medium">{hostName} · host</th>
                  <th className="px-2 py-2.5 font-medium">{opponentName} · opp</th>
                  <th className="px-4 py-2.5 text-right font-medium sm:px-5">Ruling</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.045]">
                {match.rounds.map((round) => {
                  const isActive = round.state === "AWAITING_MOVES" && table.state === "IN_PROGRESS";
                  const pill = statePill(round, isActive);
                  return (
                    <tr key={round.id} className={isActive ? "bg-emerald-500/[0.045]" : undefined}>
                      <td className="mono-tabular px-4 py-2.5 text-xs text-zinc-400 sm:px-5">
                        {String(round.roundNumber).padStart(2, "0")}
                      </td>
                      <td className="px-2 py-2.5">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-md border px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-[0.12em] ${pill.tone}`}
                        >
                          {isActive ? <span className="pulse-dot h-1 w-1 rounded-full bg-emerald-400" /> : null}
                          {pill.label}
                        </span>
                      </td>
                      <td className="px-2 py-2.5">
                        <MoveCell gameType={table.gameType} round={round} side="HOST" />
                      </td>
                      <td className="px-2 py-2.5">
                        <MoveCell gameType={table.gameType} round={round} side="OPPONENT" />
                      </td>
                      <td className="px-4 py-2.5 text-right text-xs sm:px-5">
                        {round.roundOutcome ? (
                          <span className="mr-2 font-mono text-[10px] text-amber-200/80">
                            {formatOutcomeBadge(table.gameType, round.roundOutcome)}
                          </span>
                        ) : null}
                        {round.winnerId ? (
                          <span className="font-medium text-emerald-300">{nameOf(round.winnerId)}</span>
                        ) : round.state === "REVEALED" ? (
                          <span className="text-zinc-500">draw · replay</span>
                        ) : round.state === "VOID" ? (
                          <span className="text-amber-300">void · replay</span>
                        ) : round.state === "TIMED_OUT" ? (
                          <span className="text-amber-300">void · refunded</span>
                        ) : (
                          <span className="text-zinc-600">in play</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="px-4 py-5 text-xs text-zinc-500 sm:px-5">
            No rounds yet. The first round starts the moment an opponent joins.
          </p>
        )}
      </section>

      {/* live event feed */}
      <section className="glass-panel-soft flex min-h-[220px] flex-col rounded-2xl px-4 py-3.5 sm:px-5">
        <div className="flex items-start justify-between gap-3 border-b border-white/[0.06] pb-3">
          <div>
            <h2 className="font-display text-sm font-semibold text-zinc-100">Live feed</h2>
            <p className="mt-0.5 font-mono text-[9px] uppercase tracking-[0.16em] text-zinc-500">
              {realtime === "live"
                ? "Socket.IO · table room"
                : realtime === "polling"
                  ? "Polling fallback · 2s"
                  : realtime === "connecting"
                    ? "Connecting to realtime…"
                    : "Waiting"}
            </p>
          </div>
          <span
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-[0.14em] ${
              realtime === "live"
                ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-300"
                : realtime === "polling"
                  ? "border-amber-400/30 bg-amber-500/10 text-amber-300"
                  : "border-white/10 bg-white/[0.03] text-zinc-400"
            }`}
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
        </div>

        {events.length === 0 ? (
          <p className="py-4 text-xs leading-relaxed text-zinc-500">
            Events land here the instant they are committed — open this table in a second tab or as
            another player to watch them stream in.
          </p>
        ) : (
          <ul className="mt-2.5 max-h-[280px] space-y-1.5 overflow-y-auto pr-1">
            {events.map((event) => (
              <li key={event.id} className="flex items-start gap-2.5 text-[11px] leading-relaxed">
                <span className="mono-tabular mt-px shrink-0 font-mono text-[10px] text-zinc-600">
                  {new Date(event.createdAt).toLocaleTimeString([], { hour12: false })}
                </span>
                <span className={`min-w-0 break-words ${EVENT_TONES[event.type] ?? "text-zinc-300"}`}>
                  {describeEvent(event)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
