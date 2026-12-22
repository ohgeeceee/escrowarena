import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { resolveGameTimeouts, revealMove, submitCommit } from "@/server/game-service";
import { getConfig } from "@/server/config";
import { assertInvariants } from "@/server/invariants";
import type { AppError } from "@/lib/errors";
import { resetDb, walletOf } from "./helpers/db";
import { commitBoth, commitmentFor, expireRound, roundOf, startMatch } from "./helpers/game";

beforeEach(async () => {
  await resetDb();
  process.env.PLATFORM_RAKE_BPS = "0";
});

function fulfilled<T>(results: PromiseSettledResult<T>[]): T[] {
  return results.map((result) => {
    expect(result.status).toBe("fulfilled");
    if (result.status !== "fulfilled") throw new Error("Expected a fulfilled promise");
    return result.value;
  });
}

describe("gameplay races", () => {
  it("simultaneous reveals from both players resolve a round exactly once", async () => {
    const ITERATIONS = 5;
    for (let i = 0; i < ITERATIONS; i += 1) {
      const { host, joiner, tableId } = await startMatch({
        gameType: "RPS",
        format: "BO3",
        wagerCents: 500n,
      });
      const c = commitmentFor({
        tableId,
        host,
        joiner,
        roundNumber: 1,
        hostMove: "ROCK",
        joinerMove: "SCISSORS",
      });
      await commitBoth(c);

      // Both reveals are in flight at the same instant.
      const results = fulfilled(
        await Promise.allSettled([
          revealMove({ tableId, userId: host.id, roundNumber: 1, move: "ROCK", nonce: c.hostNonce }),
          revealMove({
            tableId,
            userId: joiner.id,
            roundNumber: 1,
            move: "SCISSORS",
            nonce: c.joinerNonce,
          }),
        ]),
      );
      expect(results.every((r) => r.replayed === false)).toBe(true);

      const match = await prisma.match.findUniqueOrThrow({
        where: { tableId },
        include: { rounds: { orderBy: { roundNumber: "asc" } } },
      });
      // Scored once, never twice.
      expect(match).toMatchObject({ hostScore: 1, opponentScore: 0, winnerId: null });
      // Exactly one "next round" was created.
      expect(match.rounds.map((r) => r.roundNumber)).toEqual([1, 2]);
      expect(match.rounds[0]).toMatchObject({
        state: "REVEALED",
        winnerId: host.id,
        hostMove: "ROCK",
        opponentMove: "SCISSORS",
      });
      expect(match.rounds[1]).toMatchObject({
        state: "AWAITING_MOVES",
        hostMoveHash: null,
        opponentMoveHash: null,
      });
      expect(await prisma.tableEvent.count({ where: { tableId, type: "ROUND_RESOLVED" } })).toBe(1);
      expect(await prisma.tableEvent.count({ where: { tableId, type: "ROUND_STARTED" } })).toBe(1);
      expect(await prisma.ledgerTransaction.count({ where: { tableId, type: "PAYOUT" } })).toBe(0);
      await assertInvariants();
    }
  });

  it("concurrent duplicate reveals of the final round settle exactly once", async () => {
    const ITERATIONS = 3;
    for (let i = 0; i < ITERATIONS; i += 1) {
      const { host, joiner, tableId, matchId } = await startMatch({
        gameType: "RPS",
        format: "BO1",
      });
      const c = commitmentFor({
        tableId,
        host,
        joiner,
        roundNumber: 1,
        hostMove: "PAPER",
        joinerMove: "ROCK",
      });
      await commitBoth(c);

      const hostReveal = () =>
        revealMove({ tableId, userId: host.id, roundNumber: 1, move: "PAPER", nonce: c.hostNonce });
      const joinerReveal = () =>
        revealMove({ tableId, userId: joiner.id, roundNumber: 1, move: "ROCK", nonce: c.joinerNonce });

      // Three retries from each player, all at once.
      const results = fulfilled(
        await Promise.allSettled([
          hostReveal(),
          hostReveal(),
          hostReveal(),
          joinerReveal(),
          joinerReveal(),
          joinerReveal(),
        ]),
      );
      // One fresh reveal per player; every other call replayed the stored one.
      expect(results.filter((r) => !r.replayed)).toHaveLength(2);
      expect(results.filter((r) => r.replayed)).toHaveLength(4);

      const table = await prisma.table.findUniqueOrThrow({ where: { id: tableId } });
      expect(table.state).toBe("COMPLETED");
      const match = await prisma.match.findUniqueOrThrow({
        where: { id: matchId },
        include: { rounds: true },
      });
      expect(match).toMatchObject({ winnerId: host.id, hostScore: 1, opponentScore: 0 });
      expect(match.rounds).toHaveLength(1);
      expect(match.rounds[0]).toMatchObject({ state: "REVEALED", winnerId: host.id });

      // Paid exactly once.
      expect(await prisma.ledgerTransaction.count({ where: { tableId, type: "PAYOUT" } })).toBe(1);
      const escrows = await prisma.escrow.findMany({ where: { tableId } });
      expect(escrows.filter((e) => e.state === "RELEASED")).toHaveLength(1);
      expect(escrows.filter((e) => e.state === "FORFEITED")).toHaveLength(1);
      expect(await walletOf(host.id)).toEqual({ balanceCents: 10_500n, lockedCents: 0n });
      expect(await walletOf(joiner.id)).toEqual({ balanceCents: 9_500n, lockedCents: 0n });
      expect(await prisma.tableEvent.count({ where: { tableId, type: "MOVE_REVEALED" } })).toBe(2);
      expect(await prisma.tableEvent.count({ where: { tableId, type: "ROUND_RESOLVED" } })).toBe(1);
      expect(await prisma.tableEvent.count({ where: { tableId, type: "MATCH_SETTLED" } })).toBe(1);
      await assertInvariants();
    }
  });

  it("concurrent duplicate commitments land once per player and open the reveal phase once", async () => {
    const ITERATIONS = 3;
    const revealWindowMs = getConfig().revealWindowSeconds * 1000;
    for (let i = 0; i < ITERATIONS; i += 1) {
      const { host, joiner, tableId } = await startMatch({
        gameType: "COINFLIP",
        format: "BO1",
      });
      const c = commitmentFor({
        tableId,
        host,
        joiner,
        roundNumber: 1,
        hostMove: "HEADS",
        joinerMove: "TAILS",
      });
      const commit = (userId: string, moveHash: string) =>
        submitCommit({ tableId, userId, roundNumber: 1, moveHash });

      const before = Date.now();
      const results = fulfilled(
        await Promise.allSettled([
          commit(host.id, c.hostHash),
          commit(host.id, c.hostHash),
          commit(joiner.id, c.joinerHash),
          commit(joiner.id, c.joinerHash),
        ]),
      );
      expect(results.filter((r) => !r.replayed)).toHaveLength(2);
      expect(results.filter((r) => r.replayed)).toHaveLength(2);

      const round = await roundOf(tableId, 1);
      expect(round.hostMoveHash).toBe(c.hostHash);
      expect(round.opponentMoveHash).toBe(c.joinerHash);
      expect(round.hostMove).toBeNull();
      expect(round.opponentMove).toBeNull();
      expect(round.hostSubmittedAt).toBeInstanceOf(Date);
      expect(round.opponentSubmittedAt).toBeInstanceOf(Date);
      // Deadline was moved out exactly once, to the reveal window.
      expect(round.deadlineAt.getTime()).toBeGreaterThanOrEqual(before + revealWindowMs - 2_000);
      expect(round.deadlineAt.getTime()).toBeLessThanOrEqual(Date.now() + revealWindowMs + 1_000);
      expect(await prisma.tableEvent.count({ where: { tableId, type: "MOVE_COMMITTED" } })).toBe(2);
      expect(await prisma.tableEvent.count({ where: { tableId, type: "REVEAL_PHASE_STARTED" } })).toBe(1);
      await assertInvariants();
    }
  });

  it("concurrent timeout sweepers forfeit a no-show match exactly once", async () => {
    const ITERATIONS = 3;
    for (let i = 0; i < ITERATIONS; i += 1) {
      const { host, joiner, tableId, matchId } = await startMatch({
        gameType: "RPS",
        format: "BO1",
      });
      const c = commitmentFor({
        tableId,
        host,
        joiner,
        roundNumber: 1,
        hostMove: "ROCK",
        joinerMove: "PAPER",
      });
      // Only the host shows up before the commit deadline.
      await submitCommit({ tableId, userId: host.id, roundNumber: 1, moveHash: c.hostHash });
      await expireRound((await roundOf(tableId, 1)).id);

      // Four workers sweep the same due round at once.
      const sweeps = await Promise.all([
        resolveGameTimeouts(),
        resolveGameTimeouts(),
        resolveGameTimeouts(),
        resolveGameTimeouts(),
      ]);
      expect(sweeps.reduce((n, s) => n + s.resolved, 0)).toBe(1);
      expect(sweeps.reduce((n, s) => n + s.forfeits, 0)).toBe(1);
      expect(sweeps.reduce((n, s) => n + s.voids, 0)).toBe(0);

      expect(await prisma.ledgerTransaction.count({ where: { tableId, type: "PAYOUT" } })).toBe(1);
      expect(await prisma.tableEvent.count({ where: { tableId, type: "ROUND_TIMED_OUT" } })).toBe(1);
      expect(await prisma.tableEvent.count({ where: { tableId, type: "MATCH_SETTLED" } })).toBe(1);
      expect(await prisma.match.findUniqueOrThrow({ where: { id: matchId } })).toMatchObject({
        winnerId: host.id,
        endReason: "FORFEIT",
      });
      expect(await walletOf(host.id)).toEqual({ balanceCents: 10_500n, lockedCents: 0n });
      expect(await walletOf(joiner.id)).toEqual({ balanceCents: 9_500n, lockedCents: 0n });
      await assertInvariants();
    }
  });

  it("a reveal arriving after the deadline cannot beat the sweep or double-settle", async () => {
    const ITERATIONS = 3;
    for (let i = 0; i < ITERATIONS; i += 1) {
      const { host, joiner, tableId, matchId } = await startMatch({
        gameType: "RPS",
        format: "BO1",
      });
      const c = commitmentFor({
        tableId,
        host,
        joiner,
        roundNumber: 1,
        hostMove: "ROCK",
        joinerMove: "PAPER",
      });
      await commitBoth(c);
      await revealMove({ tableId, userId: host.id, roundNumber: 1, move: "ROCK", nonce: c.hostNonce });
      // The reveal deadline passes before the opponent reveals.
      await expireRound((await roundOf(tableId, 1)).id);

      const reveal = () =>
        revealMove({ tableId, userId: joiner.id, roundNumber: 1, move: "PAPER", nonce: c.joinerNonce });
      const [revealResults, sweeps] = await Promise.all([
        Promise.allSettled([reveal(), reveal(), reveal()]),
        Promise.all([resolveGameTimeouts(), resolveGameTimeouts(), resolveGameTimeouts()]),
      ]);

      // Every late reveal is refused, whether or not the sweep finished first.
      for (const result of revealResults) {
        expect(result.status).toBe("rejected");
        if (result.status === "rejected") {
          expect(["ROUND_EXPIRED", "ROUND_CLOSED"]).toContain((result.reason as AppError).code);
        }
      }
      expect(sweeps.reduce((n, s) => n + s.resolved, 0)).toBe(1);
      expect(sweeps.reduce((n, s) => n + s.forfeits, 0)).toBe(1);
      expect(sweeps.reduce((n, s) => n + s.voids, 0)).toBe(0);

      const match = await prisma.match.findUniqueOrThrow({
        where: { id: matchId },
        include: { rounds: true },
      });
      // The forfeit stands: the host's earlier reveal is the only one that counts.
      expect(match).toMatchObject({
        winnerId: host.id,
        endReason: "FORFEIT",
        hostScore: 0,
        opponentScore: 0,
      });
      expect(match.rounds[0]).toMatchObject({
        state: "TIMED_OUT",
        winnerId: host.id,
        hostMove: "ROCK",
        opponentMove: null,
      });
      expect(await prisma.ledgerTransaction.count({ where: { tableId, type: "PAYOUT" } })).toBe(1);
      expect(await prisma.tableEvent.count({ where: { tableId, type: "ROUND_RESOLVED" } })).toBe(0);
      expect(await prisma.tableEvent.count({ where: { tableId, type: "ROUND_TIMED_OUT" } })).toBe(1);
      expect(await prisma.tableEvent.count({ where: { tableId, type: "MATCH_SETTLED" } })).toBe(1);
      expect(await walletOf(host.id)).toEqual({ balanceCents: 10_500n, lockedCents: 0n });
      expect(await walletOf(joiner.id)).toEqual({ balanceCents: 9_500n, lockedCents: 0n });
      await assertInvariants();
    }
  });
});
