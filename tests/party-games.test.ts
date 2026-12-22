import { beforeEach, describe, expect, it } from "vitest";
import { createTable, joinTable } from "@/server/table-service";
import { getVerification, revealMove, submitCommit } from "@/server/game-service";
import { computeMoveHash, computeRoundOutcome, resolveRoundOutcome } from "@/server/fairness";
import { assertInvariants } from "@/server/invariants";
import { GAME_CATALOG, allowedMovesForGame, evaluateGameRound, parseMysteryBoxes } from "@/lib/games";
import type { GameType, Move } from "@/types/domain";
import { makeUser, resetDb, walletOf } from "./helpers/db";

beforeEach(resetDb);

async function playOneRound(args: {
  tableId: string;
  hostId: string;
  oppId: string;
  roundNumber: number;
  hostMove: Move;
  oppMove: Move;
}) {
  const hostNonce = `host-nonce-${args.roundNumber}-abcdef`;
  const oppNonce = `opp-nonce-${args.roundNumber}-123456`;
  await submitCommit({
    tableId: args.tableId,
    userId: args.hostId,
    roundNumber: args.roundNumber,
    moveHash: computeMoveHash(args.hostMove, hostNonce, args.hostId),
  });
  await submitCommit({
    tableId: args.tableId,
    userId: args.oppId,
    roundNumber: args.roundNumber,
    moveHash: computeMoveHash(args.oppMove, oppNonce, args.oppId),
  });
  await revealMove({
    tableId: args.tableId,
    userId: args.hostId,
    roundNumber: args.roundNumber,
    move: args.hostMove,
    nonce: hostNonce,
  });
  return revealMove({
    tableId: args.tableId,
    userId: args.oppId,
    roundNumber: args.roundNumber,
    move: args.oppMove,
    nonce: oppNonce,
  });
}

describe("new non-casino party & mind games", () => {
  it("registers all 10 games with exact 50/50 symmetry on non-random games", () => {
    expect(GAME_CATALOG).toHaveLength(10);

    // Verify exact 50/50 win balance across all move pairs for every pure-skill game
    for (const gameType of ["RPS", "RPSLS", "MORRA", "GOLIATH", "MIND_READ"] as const) {
      const moves = allowedMovesForGame(gameType);
      let hostWins = 0;
      let oppWins = 0;
      for (const h of moves) {
        for (const o of moves) {
          const out = resolveRoundOutcome({ gameType, hostMove: h, opponentMove: o });
          if (out.winner === "HOST") hostWins += 1;
          if (out.winner === "OPPONENT") oppWins += 1;
        }
      }
      expect(hostWins, `${gameType} must be symmetric`).toBe(oppWins);
      expect(hostWins).toBeGreaterThan(0);
    }
  });

  it("enforces David vs. Goliath (1 slays 5, higher otherwise) and RPSLS rules", () => {
    expect(evaluateGameRound({ gameType: "GOLIATH", hostMove: "NUM_1", opponentMove: "NUM_5" }).winner).toBe("HOST");
    expect(evaluateGameRound({ gameType: "GOLIATH", hostMove: "NUM_5", opponentMove: "NUM_1" }).winner).toBe("OPPONENT");
    expect(evaluateGameRound({ gameType: "GOLIATH", hostMove: "NUM_4", opponentMove: "NUM_1" }).winner).toBe("HOST");
    expect(evaluateGameRound({ gameType: "GOLIATH", hostMove: "NUM_5", opponentMove: "NUM_4" }).winner).toBe("HOST");

    expect(evaluateGameRound({ gameType: "RPSLS", hostMove: "LIZARD", opponentMove: "SPOCK" }).winner).toBe("HOST");
    expect(evaluateGameRound({ gameType: "RPSLS", hostMove: "SPOCK", opponentMove: "ROCK" }).winner).toBe("HOST");
    expect(evaluateGameRound({ gameType: "RPSLS", hostMove: "SCISSORS", opponentMove: "LIZARD" }).winner).toBe("HOST");
  });

  it("evaluates seed-derived games (Bullseye, Cup Shuffle, Bomb Wire, Mystery Box)", () => {
    // Bullseye: target 5, host guesses 4 (±1) vs opp guesses 2 (±3) -> HOST
    expect(
      evaluateGameRound({ gameType: "BULLSEYE", hostMove: "NUM_4", opponentMove: "NUM_2", roundOutcome: "5" }).winner,
    ).toBe("HOST");
    // Equal distance -> draw
    expect(
      evaluateGameRound({ gameType: "BULLSEYE", hostMove: "NUM_4", opponentMove: "NUM_6", roundOutcome: "5" }).winner,
    ).toBeNull();

    // Cup Shuffle: ball under CUP_2
    expect(
      evaluateGameRound({ gameType: "SHELL_GAME", hostMove: "CUP_2", opponentMove: "CUP_1", roundOutcome: "CUP_2" })
        .winner,
    ).toBe("HOST");
    expect(
      evaluateGameRound({ gameType: "SHELL_GAME", hostMove: "CUP_1", opponentMove: "CUP_3", roundOutcome: "CUP_2" })
        .void,
    ).toBe(true);

    // Bomb Wire: WIRE_RED is live -> whoever cuts it loses
    expect(
      evaluateGameRound({
        gameType: "BOMB_WIRE",
        hostMove: "WIRE_BLUE",
        opponentMove: "WIRE_RED",
        roundOutcome: "WIRE_RED",
      }).winner,
    ).toBe("HOST");
    expect(
      evaluateGameRound({
        gameType: "BOMB_WIRE",
        hostMove: "WIRE_BLUE",
        opponentMove: "WIRE_GREEN",
        roundOutcome: "WIRE_RED",
      }).void,
    ).toBe(true);

    // Mystery Box: deterministic shuffle yields all 4 distinct prizes
    const outcome = computeRoundOutcome({
      gameType: "MYSTERY_BOX",
      serverSeed: "a".repeat(64),
      clientSeedHost: "host-seed",
      clientSeedOpponent: "opp-seed",
      roundNumber: 1,
    });
    const parsed = parseMysteryBoxes(outcome);
    expect(Object.values(parsed).sort((a, b) => a - b)).toEqual([10, 25, 50, 100]);
  });

  it("completes full end-to-end DB matches and fairness records across all 8 new games", async () => {
    const scenarios: { gameType: GameType; hostMove: Move; oppMove: Move }[] = [
      { gameType: "RPSLS", hostMove: "LIZARD", oppMove: "SPOCK" },
      { gameType: "MORRA", hostMove: "NUM_2", oppMove: "NUM_4" }, // sum 6 even -> host wins
      { gameType: "GOLIATH", hostMove: "NUM_1", oppMove: "NUM_5" }, // David slays Goliath
      { gameType: "MIND_READ", hostMove: "LEFT", oppMove: "LEFT" }, // Host matches
      { gameType: "BULLSEYE", hostMove: "NUM_3", oppMove: "NUM_6" },
      { gameType: "SHELL_GAME", hostMove: "CUP_1", oppMove: "CUP_2" },
      { gameType: "BOMB_WIRE", hostMove: "WIRE_RED", oppMove: "WIRE_BLUE" },
      { gameType: "MYSTERY_BOX", hostMove: "BOX_A", oppMove: "BOX_B" },
    ];

    for (const s of scenarios) {
      const host = await makeUser(`host-${s.gameType}`, 5_000n);
      const opp = await makeUser(`opp-${s.gameType}`, 5_000n);

      const table = await createTable({
        hostId: host.id,
        gameType: s.gameType,
        format: "BO1",
        wagerCents: 1_000n,
      });
      await joinTable({ tableId: table.id, userId: opp.id });

      let state = await playOneRound({
        tableId: table.id,
        hostId: host.id,
        oppId: opp.id,
        roundNumber: 1,
        hostMove: s.hostMove,
        oppMove: s.oppMove,
      });

      // For seed-derived games that might void/draw on round 1, replay until terminal (max 3 rounds for BO1)
      let roundNum = 2;
      while (state.table.state === "IN_PROGRESS" && roundNum <= 3) {
        state = await playOneRound({
          tableId: table.id,
          hostId: host.id,
          oppId: opp.id,
          roundNumber: roundNum,
          hostMove: s.hostMove,
          oppMove: s.oppMove,
        });
        roundNum += 1;
      }

      expect(state.table.state).toBe("COMPLETED");

      const verify = await getVerification(table.id);
      expect(verify.table.serverSeedValid).toBe(true);
      expect(verify.rounds[0]?.host.commitValid).toBe(true);
      expect(verify.rounds[0]?.opponent.commitValid).toBe(true);

      const hostWallet = await walletOf(host.id);
      const oppWallet = await walletOf(opp.id);
      expect(hostWallet.lockedCents).toBe(0n);
      expect(oppWallet.lockedCents).toBe(0n);
    }

    await assertInvariants();
  });
});
