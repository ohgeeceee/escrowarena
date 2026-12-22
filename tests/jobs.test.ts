import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { getTableGame, submitCommit } from "@/server/game-service";
import {
  handleGameTimeoutJob,
  jobsAreRunning,
  scheduleGameTimeout,
  startJobs,
  stopJobs,
} from "@/server/jobs";
import { resetDb, walletOf } from "./helpers/db";
import { commitmentFor, expireRound, startMatch } from "./helpers/game";

beforeEach(async () => {
  await resetDb();
  process.env.PLATFORM_RAKE_BPS = "0";
});

afterAll(async () => {
  await stopJobs();
});

describe("timeout job handler", () => {
  it("does nothing when the deadline has not passed (early timer)", async () => {
    const { tableId, joiner } = await startMatch({ gameType: "RPS", format: "BO1" });
    const round = await prisma.round.findFirstOrThrow({ where: { match: { tableId } } });

    const result = await handleGameTimeoutJob({
      tableId,
      roundId: round.id,
      deadlineAt: round.deadlineAt.toISOString(),
    });

    expect(result).toEqual({ resolved: 0, forfeits: 0, voids: 0 });
    const game = await getTableGame(tableId);
    expect(game.state).toBe("IN_PROGRESS");
    expect(game.match?.rounds[0].state).toBe("AWAITING_MOVES");
    // Sanity: the joiner's stake is still escrowed.
    expect((await walletOf(joiner.id)).lockedCents).toBe(500n);
  });

  it("voids and refunds a round with no commits once due", async () => {
    const { host, joiner, tableId } = await startMatch({ gameType: "RPS", format: "BO1" });
    const round = await prisma.round.findFirstOrThrow({ where: { match: { tableId } } });
    await expireRound(round.id);

    const result = await handleGameTimeoutJob({
      tableId,
      roundId: round.id,
      deadlineAt: round.deadlineAt.toISOString(),
    });

    expect(result).toEqual({ resolved: 1, forfeits: 0, voids: 1 });
    const game = await getTableGame(tableId);
    expect(game.state).toBe("COMPLETED");
    expect(game.match).toMatchObject({ endReason: "VOID", winnerId: null });
    expect(game.match?.rounds[0]).toMatchObject({ state: "TIMED_OUT" });
    expect(await walletOf(host.id)).toEqual({ balanceCents: 10_000n, lockedCents: 0n });
    expect(await walletOf(joiner.id)).toEqual({ balanceCents: 10_000n, lockedCents: 0n });
  });
});

describe("pg-boss worker", () => {
  it("starts, registers a delayed deadline, and settles it without any request", async () => {
    const handle = await startJobs({
      connectionString: process.env.DATABASE_URL,
      pollingIntervalSeconds: 1,
      logger: () => {},
    });
    expect(handle).not.toBeNull();
    expect(jobsAreRunning()).toBe(true);

    // Case 1: nobody commits -> void + refunds, automatically.
    const voided = await startMatch({ gameType: "RPS", format: "BO1" });
    const voidRound = await prisma.round.findFirstOrThrow({ where: { match: { tableId: voided.tableId } } });
    const voidDeadline = new Date(Date.now() + 1_500);
    await prisma.round.update({ where: { id: voidRound.id }, data: { deadlineAt: voidDeadline } });
    await scheduleGameTimeout({
      tableId: voided.tableId,
      roundId: voidRound.id,
      deadlineAt: voidDeadline,
    });

    const voidGame = await waitFor(async () => {
      const game = await getTableGame(voided.tableId);
      return game.state === "COMPLETED" ? game : null;
    }, 20_000);
    expect(voidGame.match).toMatchObject({ endReason: "VOID", winnerId: null });
    expect(await walletOf(voided.host.id)).toEqual({ balanceCents: 10_000n, lockedCents: 0n });
    expect(await walletOf(voided.joiner.id)).toEqual({ balanceCents: 10_000n, lockedCents: 0n });

    // Case 2: only the host commits -> host wins by forfeit, automatically.
    const forfeited = await startMatch({ gameType: "RPS", format: "BO1" });
    const c = commitmentFor({
      tableId: forfeited.tableId,
      host: forfeited.host,
      joiner: forfeited.joiner,
      hostMove: "ROCK",
      joinerMove: "PAPER",
    });
    await submitCommit({
      tableId: forfeited.tableId,
      userId: forfeited.host.id,
      roundNumber: 1,
      moveHash: c.hostHash,
    });
    const forfeitRound = await prisma.round.findFirstOrThrow({
      where: { match: { tableId: forfeited.tableId } },
    });
    const forfeitDeadline = new Date(Date.now() + 1_500);
    await prisma.round.update({
      where: { id: forfeitRound.id },
      data: { deadlineAt: forfeitDeadline },
    });
    await scheduleGameTimeout({
      tableId: forfeited.tableId,
      roundId: forfeitRound.id,
      deadlineAt: forfeitDeadline,
    });

    const forfeitGame = await waitFor(async () => {
      const game = await getTableGame(forfeited.tableId);
      return game.state === "COMPLETED" ? game : null;
    }, 20_000);
    expect(forfeitGame.match).toMatchObject({
      endReason: "FORFEIT",
      winnerId: forfeited.host.id,
    });
    expect(await walletOf(forfeited.host.id)).toEqual({ balanceCents: 10_500n, lockedCents: 0n });
    expect(await walletOf(forfeited.joiner.id)).toEqual({ balanceCents: 9_500n, lockedCents: 0n });
  }, 30_000);
});

async function waitFor<T>(read: () => Promise<T | null>, timeoutMs: number): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error("timed out waiting for the worker");
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}
