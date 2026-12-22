/**
 * Shared, backend-agnostic contract for the arena UI.
 *
 * The same `ArenaContainer` renders the local Play-vs-Bot demo and the live
 * Socket.IO table. A live adapter maps server state into these shapes; the demo
 * orchestrator drives them locally. Nothing here knows about Prisma, HTTP or
 * sockets.
 */

import type { GameType } from "@/types/domain";

export type ArenaSide = "host" | "opponent";
export type ArenaGameType = GameType;
export type ArenaFormat = "BO1" | "BO3";

export type ArenaPhase =
  | "idle"
  | "committing"
  | "arming"
  | "awaiting-reveal"
  | "flipping"
  | "resolving"
  | "round-complete"
  | "match-complete";

export type ArenaRoundWinner = "host" | "opponent" | "draw" | "void";

export type ArenaPlayerInfo = {
  id: string;
  name: string;
  /** Short flavour tag rendered beside the name, e.g. YOU / BOT / HOST. */
  tag?: string | null;
  isBot?: boolean;
  isYou?: boolean;
};

export type ArenaRevealedMoves = {
  host: string | null;
  opponent: string | null;
};

export type ArenaRoundResult = {
  roundNumber: number;
  /** Revealed moves/calls; null when a side never revealed (timeout/forfeit). */
  hostMove: string | null;
  opponentMove: string | null;
  /** COINFLIP only: the provably fair coin face that was flipped. */
  coin?: "HEADS" | "TAILS" | null;
  /** Seed-derived outcome for games like COINFLIP, BULLSEYE, SHELL_GAME, BOMB_WIRE, MYSTERY_BOX. */
  roundOutcome?: string | null;
  winner: ArenaRoundWinner;
  winnerSide: ArenaSide | null;
  /** SCORE / FORFEIT / TIMEOUT / NO_COMMITS / NO_REVEAL / NO_REVEALS / SAME_CALL / MAX_ROUNDS */
  reason?: string | null;
  matchOver?: boolean;
};

export type ArenaMatchState = {
  gameType: ArenaGameType;
  format: ArenaFormat;
  bestOf: number;
  roundNumber: number;
  hostScore: number;
  opponentScore: number;
  phase: ArenaPhase;
  winner: ArenaSide | null;
  endReason?: string | null;
  potCents: string;
  wagerCents: string;
  payoutCents?: string | null;
  rakeCents?: string | null;
  maxRounds?: number;
};

export const RPS_MOVES = ["ROCK", "PAPER", "SCISSORS"] as const;
export const COIN_CALLS = ["HEADS", "TAILS"] as const;

export type RpsMove = (typeof RPS_MOVES)[number];
export type CoinCall = (typeof COIN_CALLS)[number];

export function rpsWinner(host: RpsMove, opponent: RpsMove): ArenaRoundWinner {
  if (host === opponent) return "draw";
  const beats: Record<RpsMove, RpsMove> = {
    ROCK: "SCISSORS",
    PAPER: "ROCK",
    SCISSORS: "PAPER",
  };
  return beats[host] === opponent ? "host" : "opponent";
}

export function isRpsMove(value: string): value is RpsMove {
  return (RPS_MOVES as readonly string[]).includes(value);
}

export function isCoinCall(value: string): value is CoinCall {
  return (COIN_CALLS as readonly string[]).includes(value);
}

/** Number of round wins needed to take the match (Bo1 → 1, Bo3 → 2). */
export function roundsToWin(bestOf: number): number {
  return Math.floor(bestOf / 2) + 1;
}

/** Round cap mirroring the server so the demo can never loop forever. */
export function maxRoundsFor(format: ArenaFormat): number {
  return format === "BO3" ? 7 : 3;
}
