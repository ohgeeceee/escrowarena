import { createHash } from "node:crypto";
import {
  allowedMovesForGame,
  deriveRoundOutcomeFromDigest,
  evaluateGameRound,
  getGameDef,
} from "@/lib/games";
import type { GameType, Move } from "@/types/domain";

/**
 * Provably-fair primitives. Pure functions, shared by the game service, the
 * verification record, and the tests — so a player can recompute every value
 * on the /verify/[tableId] page from the published seeds, moves, and nonces.
 *
 * Recipes (exact strings, SHA-256, lowercase hex output):
 *   move commit   sha256(`${move}:${nonce}:${userId}`)
 *   server seed   sha256(serverSeed)
 *   round digest  sha256(`${serverSeed}:${clientSeedHost}:${clientSeedOpponent}:${roundNumber}`)
 */

export const MOVE_HASH_PATTERN = /^[0-9a-f]{64}$/;
/** 8–128 non-whitespace characters. Should be random per move in real clients. */
export const NONCE_PATTERN = /^\S{8,128}$/;
/** 1–128 non-whitespace characters. */
export const CLIENT_SEED_PATTERN = /^\S{1,128}$/;

export const RPS_MOVES: readonly Move[] = ["ROCK", "PAPER", "SCISSORS"];
export const COIN_MOVES: readonly Move[] = ["HEADS", "TAILS"];

export function allowedMovesFor(gameType: GameType): readonly Move[] {
  return allowedMovesForGame(gameType);
}

export function sha256Hex(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

export function computeMoveHash(move: string, nonce: string, userId: string): string {
  return sha256Hex(`${move}:${nonce}:${userId}`);
}

export function computeServerSeedHash(serverSeed: string): string {
  return sha256Hex(serverSeed);
}

export type CoinSide = "HEADS" | "TAILS";

export function computeRoundDigest(input: {
  serverSeed: string;
  clientSeedHost: string;
  clientSeedOpponent: string;
  roundNumber: number;
}): string {
  return sha256Hex(
    `${input.serverSeed}:${input.clientSeedHost}:${input.clientSeedOpponent}:${input.roundNumber}`,
  );
}

export function computeCoinFlip(input: {
  serverSeed: string;
  clientSeedHost: string;
  clientSeedOpponent: string;
  roundNumber: number;
}): CoinSide {
  const digest = computeRoundDigest(input);
  const firstByte = Number.parseInt(digest.slice(0, 2), 16);
  return firstByte % 2 === 0 ? "HEADS" : "TAILS";
}

/**
 * Computes the provably fair server-derived outcome for games that need one
 * (COINFLIP, BULLSEYE, SHELL_GAME, BOMB_WIRE, MYSTERY_BOX); returns null for
 * pure simultaneous-move games (RPS, RPSLS, MORRA, GOLIATH, MIND_READ).
 */
export function computeRoundOutcome(input: {
  gameType: GameType;
  serverSeed: string;
  clientSeedHost: string;
  clientSeedOpponent: string;
  roundNumber: number;
}): string | null {
  if (!getGameDef(input.gameType).usesSeedOutcome) return null;
  const digest = computeRoundDigest(input);
  return deriveRoundOutcomeFromDigest(input.gameType, digest);
}

export type RoundOutcome = {
  winner: "HOST" | "OPPONENT" | null;
  /** True when the round produced no contest (void & replay without scoring). */
  void: boolean;
};

export function resolveRoundOutcome(input: {
  gameType: GameType;
  hostMove: Move;
  opponentMove: Move;
  coin?: CoinSide | null;
  roundOutcome?: string | null;
}): RoundOutcome {
  const outcomeValue = input.roundOutcome ?? input.coin ?? null;
  const evaluated = evaluateGameRound({
    gameType: input.gameType,
    hostMove: input.hostMove,
    opponentMove: input.opponentMove,
    roundOutcome: outcomeValue,
  });
  return { winner: evaluated.winner, void: evaluated.void };
}

/** Rounds needed to win the match: Bo1 -> 1, Bo3 -> 2. */
export function roundsToWin(bestOf: number): number {
  return Math.floor(bestOf / 2) + 1;
}

/**
 * Cap on played rounds so endless draws/void rounds cannot lock escrow
 * forever. If nobody has a majority after this many rounds, the match is
 * voided and both stakes are refunded. Bo1 -> 3, Bo3 -> 7.
 */
export function maxRoundsFor(bestOf: number): number {
  return bestOf === 1 ? 3 : 7;
}
