import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  computeCoinFlip,
  computeMoveHash,
  computeServerSeedHash,
  maxRoundsFor,
  resolveRoundOutcome,
  roundsToWin,
} from "@/server/fairness";
import type { Move } from "@/types/domain";

const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");

describe("provably fair primitives", () => {
  it("move hash is sha256(move:nonce:userId) and binds all three inputs", () => {
    const hash = computeMoveHash("ROCK", "nonce-12345678", "user-a");
    expect(hash).toBe(sha256("ROCK:nonce-12345678:user-a"));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);

    expect(computeMoveHash("PAPER", "nonce-12345678", "user-a")).not.toBe(hash);
    expect(computeMoveHash("ROCK", "nonce-87654321", "user-a")).not.toBe(hash);
    expect(computeMoveHash("ROCK", "nonce-12345678", "user-b")).not.toBe(hash);
  });

  it("server seed hash is sha256(serverSeed) and never equals the seed itself", () => {
    const seed = "a".repeat(64);
    expect(computeServerSeedHash(seed)).toBe(sha256(seed));
    expect(computeServerSeedHash(seed)).not.toBe(seed);

    const other = "b".repeat(64);
    expect(computeServerSeedHash(other)).not.toBe(computeServerSeedHash(seed));
  });

  it("coin flip is deterministic, follows the documented formula, and uses every input", () => {
    const base = {
      serverSeed: "s".repeat(64),
      clientSeedHost: "host-client-seed",
      clientSeedOpponent: "joiner-client-seed",
    };
    const expected = (input: typeof base & { roundNumber: number }) => {
      const digest = sha256(
        `${input.serverSeed}:${input.clientSeedHost}:${input.clientSeedOpponent}:${input.roundNumber}`,
      );
      return Number.parseInt(digest.slice(0, 2), 16) % 2 === 0 ? "HEADS" : "TAILS";
    };

    const coins: string[] = [];
    for (let roundNumber = 1; roundNumber <= 32; roundNumber += 1) {
      const input = { ...base, roundNumber };
      const coin = computeCoinFlip(input);
      expect(coin).toBe(expected(input));
      coins.push(coin);
    }
    // Over 32 rounds both sides appear (deterministic for these fixed seeds).
    expect(new Set(coins).size).toBe(2);

    // Changing any seed or the round changes the preimage (and here the result).
    const variants = [
      { ...base, roundNumber: 1, serverSeed: "t".repeat(64) },
      { ...base, roundNumber: 1, clientSeedHost: "other-host-seed" },
      { ...base, roundNumber: 1, clientSeedOpponent: "other-joiner-seed" },
      { ...base, roundNumber: 2 },
    ];
    for (const variant of variants) {
      expect(computeCoinFlip(variant)).toBe(expected(variant));
    }
  });

  it("RPS: each move beats exactly one other and equal moves are a draw (not void)", () => {
    const beats: [Move, Move][] = [
      ["ROCK", "SCISSORS"],
      ["PAPER", "ROCK"],
      ["SCISSORS", "PAPER"],
    ];
    for (const [winner, loser] of beats) {
      expect(resolveRoundOutcome({ gameType: "RPS", hostMove: winner, opponentMove: loser, coin: null })).toEqual({
        winner: "HOST",
        void: false,
      });
      expect(resolveRoundOutcome({ gameType: "RPS", hostMove: loser, opponentMove: winner, coin: null })).toEqual({
        winner: "OPPONENT",
        void: false,
      });
    }
    for (const move of ["ROCK", "PAPER", "SCISSORS"] as const) {
      expect(resolveRoundOutcome({ gameType: "RPS", hostMove: move, opponentMove: move, coin: null })).toEqual({
        winner: null,
        void: false,
      });
    }
  });

  it("COINFLIP: opposite calls are decided by the coin, same calls are void", () => {
    expect(resolveRoundOutcome({ gameType: "COINFLIP", hostMove: "HEADS", opponentMove: "TAILS", coin: "HEADS" })).toEqual({
      winner: "HOST",
      void: false,
    });
    expect(resolveRoundOutcome({ gameType: "COINFLIP", hostMove: "HEADS", opponentMove: "TAILS", coin: "TAILS" })).toEqual({
      winner: "OPPONENT",
      void: false,
    });
    expect(resolveRoundOutcome({ gameType: "COINFLIP", hostMove: "TAILS", opponentMove: "TAILS", coin: "TAILS" })).toEqual({
      winner: null,
      void: true,
    });
    expect(() =>
      resolveRoundOutcome({ gameType: "COINFLIP", hostMove: "HEADS", opponentMove: "TAILS", coin: null }),
    ).toThrow(/coin result/i);
  });

  it("match length helpers: Bo1 is first to 1 (max 3 rounds), Bo3 first to 2 (max 7 rounds)", () => {
    expect(roundsToWin(1)).toBe(1);
    expect(roundsToWin(3)).toBe(2);
    expect(maxRoundsFor(1)).toBe(3);
    expect(maxRoundsFor(3)).toBe(7);
  });
});
