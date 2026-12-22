import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { createTable } from "@/server/table-service";
import { getVerification, resolveGameTimeouts, revealMove, submitCommit } from "@/server/game-service";
import { computeCoinFlip, computeMoveHash } from "@/server/fairness";
import { getConfig } from "@/server/config";
import { assertInvariants } from "@/server/invariants";
import { publicTable } from "@/server/views";
import { makeUser, resetDb, walletOf } from "./helpers/db";
import {
  commitBoth,
  commitmentFor,
  expireRound,
  newNonce,
  playRound,
  roundOf,
  startMatch,
} from "./helpers/game";

beforeEach(async () => {
  await resetDb();
  process.env.PLATFORM_RAKE_BPS = "0";
});

describe("RPS gameplay", () => {
  it("Bo1: commit–reveal, settlement, and a verifiable fairness record", async () => {
    const { host, joiner, tableId, matchId } = await startMatch({ gameType: "RPS", format: "BO1" });
    const hostNonce = newNonce();
    const joinerNonce = newNonce();
    const hostHash = computeMoveHash("PAPER", hostNonce, host.id);
    const joinerHash = computeMoveHash("ROCK", joinerNonce, joiner.id);

    // Host commits first: only the hash is stored, the move is nowhere yet.
    const afterHostCommit = await submitCommit({
      tableId,
      userId: host.id,
      roundNumber: 1,
      moveHash: hostHash,
    });
    expect(afterHostCommit.replayed).toBe(false);
    expect(afterHostCommit.activeRound).toMatchObject({
      roundNumber: 1,
      state: "AWAITING_MOVES",
      hostMoveHash: hostHash,
      hostMove: null,
      hostNonce: null,
      opponentMoveHash: null,
    });
    // Public view hides the server seed while the match is live.
    expect(publicTable(afterHostCommit.table)).not.toHaveProperty("serverSeed");

    // Nobody can reveal until both commitments are in.
    await expect(
      revealMove({ tableId, userId: host.id, roundNumber: 1, move: "PAPER", nonce: hostNonce }),
    ).rejects.toMatchObject({ code: "REVEAL_NOT_OPEN" });

    // The second commitment opens the reveal phase and extends the deadline.
    const revealWindowMs = getConfig().revealWindowSeconds * 1000;
    const beforeJoinerCommit = Date.now();
    const afterJoinerCommit = await submitCommit({
      tableId,
      userId: joiner.id,
      roundNumber: 1,
      moveHash: joinerHash,
    });
    const revealDeadline = afterJoinerCommit.activeRound!.deadlineAt.getTime();
    expect(revealDeadline).toBeGreaterThanOrEqual(beforeJoinerCommit + revealWindowMs - 2_000);
    expect(revealDeadline).toBeLessThanOrEqual(Date.now() + revealWindowMs + 1_000);
    expect(await prisma.tableEvent.count({ where: { tableId, type: "MOVE_COMMITTED" } })).toBe(2);
    expect(await prisma.tableEvent.count({ where: { tableId, type: "REVEAL_PHASE_STARTED" } })).toBe(1);

    // First reveal alone resolves nothing.
    const firstReveal = await revealMove({
      tableId,
      userId: host.id,
      roundNumber: 1,
      move: "PAPER",
      nonce: hostNonce,
    });
    expect(firstReveal.replayed).toBe(false);
    expect(firstReveal.table.state).toBe("IN_PROGRESS");
    expect(firstReveal.activeRound).toMatchObject({ hostMove: "PAPER", opponentMove: null });
    expect(firstReveal.match.winnerId).toBeNull();
    expect(await prisma.ledgerTransaction.count({ where: { tableId, type: "PAYOUT" } })).toBe(0);

    // Second reveal resolves the round and the match: PAPER beats ROCK.
    const final = await revealMove({
      tableId,
      userId: joiner.id,
      roundNumber: 1,
      move: "ROCK",
      nonce: joinerNonce,
    });
    expect(final.replayed).toBe(false);
    expect(final.table.state).toBe("COMPLETED");
    expect(final.activeRound).toBeNull();
    expect(final.rounds).toHaveLength(1);
    expect(final.rounds[0]).toMatchObject({
      roundNumber: 1,
      state: "REVEALED",
      winnerId: host.id,
      hostMove: "PAPER",
      opponentMove: "ROCK",
    });
    expect(final.rounds[0].revealedAt).toBeInstanceOf(Date);
    expect(final.match).toMatchObject({
      winnerId: host.id,
      hostScore: 1,
      opponentScore: 0,
      rakeCents: 0n,
      endReason: "SCORE",
    });
    expect(final.match.settledAt).toBeInstanceOf(Date);
    expect(final.match.voidedAt).toBeNull();

    // Both stakes were locked at join; the winner received the whole pot.
    expect(await walletOf(host.id)).toEqual({ balanceCents: 10_500n, lockedCents: 0n });
    expect(await walletOf(joiner.id)).toEqual({ balanceCents: 9_500n, lockedCents: 0n });
    const escrows = await prisma.escrow.findMany({ where: { tableId } });
    expect(escrows.find((e) => e.userId === host.id)).toMatchObject({ state: "RELEASED", amountCents: 500n });
    expect(escrows.find((e) => e.userId === joiner.id)).toMatchObject({ state: "FORFEITED", amountCents: 500n });

    const payout = await prisma.ledgerTransaction.findUniqueOrThrow({
      where: { idempotencyKey: `settle:${matchId}` },
      include: { entries: true },
    });
    expect(payout.type).toBe("PAYOUT");
    expect(payout.entries.reduce((sum, e) => sum + e.amountCents, 0n)).toBe(0n);
    expect(payout.entries.filter((e) => e.account === "USER_LOCKED").map((e) => e.amountCents)).toEqual([
      -500n,
      -500n,
    ]);
    expect(payout.entries.find((e) => e.account === "USER_AVAILABLE")).toMatchObject({
      userId: host.id,
      amountCents: 1_000n,
      balanceAfterCents: 10_500n,
    });
    await assertInvariants();

    // Fairness record: everything a player needs to recompute the result.
    const record = await getVerification(tableId);
    expect(record.table.serverSeedValid).toBe(true);
    expect(record.table.serverSeed).toBe(final.table.serverSeed);
    expect(record.table.serverSeedHash).toHaveLength(64);
    expect(record.match).toMatchObject({
      winnerId: host.id,
      payoutCents: 1_000n,
      rakeCents: 0n,
      endReason: "SCORE",
    });
    expect(record.rounds).toHaveLength(1);
    expect(record.rounds[0].coin).toBeNull();
    expect(record.rounds[0].winnerId).toBe(host.id);
    expect(record.rounds[0].host).toMatchObject({ move: "PAPER", nonce: hostNonce, commitValid: true });
    expect(record.rounds[0].opponent).toMatchObject({ move: "ROCK", nonce: joinerNonce, commitValid: true });
    expect(record.transactions).toHaveLength(3);
    expect(record.transactions.filter((tx) => tx.type === "PAYOUT")).toHaveLength(1);
  });

  it("Bo3: first to two wins; draws are replayed without scoring", async () => {
    const { host, joiner, tableId } = await startMatch({
      gameType: "RPS",
      format: "BO3",
      wagerCents: 300n,
      hostBalance: 2_000n,
      joinerBalance: 2_000n,
    });

    // Round 1: host ROCK beats SCISSORS.
    const r1 = await playRound({ tableId, host, joiner, roundNumber: 1, hostMove: "ROCK", joinerMove: "SCISSORS" });
    expect(r1.joiner.table.state).toBe("IN_PROGRESS");
    expect(r1.joiner.match).toMatchObject({ hostScore: 1, opponentScore: 0, winnerId: null });
    expect(r1.joiner.activeRound?.roundNumber).toBe(2);
    expect(r1.joiner.rounds.map((r) => r.state)).toEqual(["REVEALED", "AWAITING_MOVES"]);

    // Round 2: PAPER beats ROCK, so the opponent levels the match.
    const r2 = await playRound({ tableId, host, joiner, roundNumber: 2, hostMove: "ROCK", joinerMove: "PAPER" });
    expect(r2.joiner.table.state).toBe("IN_PROGRESS");
    expect(r2.joiner.match).toMatchObject({ hostScore: 1, opponentScore: 1, winnerId: null });
    expect(r2.joiner.activeRound?.roundNumber).toBe(3);

    // Round 3: a draw. No score, no win; a fourth round is created.
    const r3 = await playRound({ tableId, host, joiner, roundNumber: 3, hostMove: "PAPER", joinerMove: "PAPER" });
    expect(r3.joiner.table.state).toBe("IN_PROGRESS");
    expect(r3.joiner.match).toMatchObject({ hostScore: 1, opponentScore: 1, winnerId: null });
    const drawnRound = r3.joiner.rounds.find((r) => r.roundNumber === 3)!;
    expect(drawnRound).toMatchObject({ state: "REVEALED", winnerId: null });
    expect(r3.joiner.activeRound?.roundNumber).toBe(4);

    // Round 4: host SCISSORS beats PAPER and takes the match 2–1.
    const r4 = await playRound({ tableId, host, joiner, roundNumber: 4, hostMove: "SCISSORS", joinerMove: "PAPER" });
    expect(r4.joiner.table.state).toBe("COMPLETED");
    expect(r4.joiner.activeRound).toBeNull();
    expect(r4.joiner.match).toMatchObject({
      winnerId: host.id,
      hostScore: 2,
      opponentScore: 1,
      endReason: "SCORE",
      potCents: 600n,
      rakeCents: 0n,
    });
    expect(r4.joiner.rounds).toHaveLength(4);
    expect(r4.joiner.rounds.filter((r) => r.state === "REVEALED" && r.winnerId === null)).toHaveLength(1);

    expect(await walletOf(host.id)).toEqual({ balanceCents: 2_300n, lockedCents: 0n });
    expect(await walletOf(joiner.id)).toEqual({ balanceCents: 1_700n, lockedCents: 0n });
    const record = await getVerification(tableId);
    expect(record.rounds).toHaveLength(4);
    expect(record.rounds.every((r) => r.host.commitValid === true && r.opponent.commitValid === true)).toBe(true);
    await assertInvariants();
  });
});

describe("COINFLIP gameplay", () => {
  it("opposite calls are decided by the provably fair coin", async () => {
    const { host, joiner, tableId } = await startMatch({
      gameType: "COINFLIP",
      format: "BO1",
      clientSeedHost: "alice-seed",
      clientSeedJoiner: "bob-seed",
    });
    const row = await prisma.table.findUniqueOrThrow({ where: { id: tableId } });
    expect(row.clientSeedHost).toBe("alice-seed");
    expect(row.clientSeedOpponent).toBe("bob-seed");

    const expectedCoin = computeCoinFlip({
      serverSeed: row.serverSeed,
      clientSeedHost: "alice-seed",
      clientSeedOpponent: "bob-seed",
      roundNumber: 1,
    });
    const winner = expectedCoin === "HEADS" ? host : joiner;
    const loser = expectedCoin === "HEADS" ? joiner : host;

    const result = await playRound({
      tableId,
      host,
      joiner,
      roundNumber: 1,
      hostMove: "HEADS",
      joinerMove: "TAILS",
    });
    const final = result.joiner;
    expect(final.table.state).toBe("COMPLETED");
    expect(final.match).toMatchObject({
      winnerId: winner.id,
      hostScore: winner.id === host.id ? 1 : 0,
      opponentScore: winner.id === joiner.id ? 1 : 0,
      endReason: "SCORE",
    });
    expect(await walletOf(winner.id)).toEqual({ balanceCents: 10_500n, lockedCents: 0n });
    expect(await walletOf(loser.id)).toEqual({ balanceCents: 9_500n, lockedCents: 0n });

    const record = await getVerification(tableId);
    expect(record.rounds).toHaveLength(1);
    expect(record.rounds[0].coin).toBe(expectedCoin);
    expect(record.rounds[0].winnerId).toBe(winner.id);
    expect(record.rounds[0].host.commitValid).toBe(true);
    expect(record.rounds[0].opponent.commitValid).toBe(true);
    await assertInvariants();
  });

  it("same-side calls are a void round that is replayed without scoring", async () => {
    const { host, joiner, tableId } = await startMatch({
      gameType: "COINFLIP",
      format: "BO1",
      clientSeedHost: "carol-seed",
      clientSeedJoiner: "dave-seed",
    });
    const row = await prisma.table.findUniqueOrThrow({ where: { id: tableId } });

    // Round 1: both call HEADS. Nobody can win alone, so the round is void.
    const r1 = await playRound({ tableId, host, joiner, roundNumber: 1, hostMove: "HEADS", joinerMove: "HEADS" });
    expect(r1.joiner.table.state).toBe("IN_PROGRESS");
    expect(r1.joiner.match).toMatchObject({ hostScore: 0, opponentScore: 0, winnerId: null });
    expect(r1.joiner.rounds[0]).toMatchObject({ roundNumber: 1, state: "VOID", winnerId: null });
    expect(r1.joiner.activeRound?.roundNumber).toBe(2);
    expect(await prisma.ledgerTransaction.count({ where: { tableId, type: "PAYOUT" } })).toBe(0);

    // Round 2: opposite calls, so the coin decides the match.
    const coin2 = computeCoinFlip({
      serverSeed: row.serverSeed,
      clientSeedHost: "carol-seed",
      clientSeedOpponent: "dave-seed",
      roundNumber: 2,
    });
    const winner = coin2 === "HEADS" ? host : joiner;
    const r2 = await playRound({ tableId, host, joiner, roundNumber: 2, hostMove: "HEADS", joinerMove: "TAILS" });
    expect(r2.joiner.table.state).toBe("COMPLETED");
    expect(r2.joiner.match.winnerId).toBe(winner.id);
    expect(r2.joiner.match.hostScore + r2.joiner.match.opponentScore).toBe(1);
    expect(r2.joiner.rounds.map((r) => r.state)).toEqual(["VOID", "REVEALED"]);
    expect(await walletOf(winner.id)).toEqual({ balanceCents: 10_500n, lockedCents: 0n });
    expect(await walletOf(winner.id === host.id ? joiner.id : host.id)).toEqual({
      balanceCents: 9_500n,
      lockedCents: 0n,
    });

    const record = await getVerification(tableId);
    expect(record.rounds).toHaveLength(2);
    expect(record.rounds[0]).toMatchObject({ state: "VOID", winnerId: null, coin: record.rounds[0].coin });
    expect(record.rounds[1]).toMatchObject({ state: "REVEALED", winnerId: winner.id, coin: coin2 });
    await assertInvariants();
  });
});

describe("invalid and repeated gameplay requests", () => {
  it("rejects malformed or out-of-turn requests without changing state", async () => {
    const { host, joiner, tableId } = await startMatch({ gameType: "RPS", format: "BO1" });
    const outsider = await makeUser("outsider", 5_000n);
    const openHost = await makeUser("open-host", 5_000n);
    const openTable = await createTable({
      hostId: openHost.id,
      gameType: "RPS",
      format: "BO1",
      wagerCents: 500n,
    });

    const hostNonce = "nonce-12345678";
    const joinerNonce = "nonce-abcdefgh";
    const hostHash = computeMoveHash("ROCK", hostNonce, host.id);
    const joinerHash = computeMoveHash("PAPER", joinerNonce, joiner.id);

    await expect(
      submitCommit({ tableId: openTable.id, userId: openHost.id, roundNumber: 1, moveHash: hostHash }),
    ).rejects.toMatchObject({ code: "MATCH_NOT_ACTIVE" });
    await expect(
      submitCommit({ tableId: "not-a-uuid", userId: host.id, roundNumber: 1, moveHash: hostHash }),
    ).rejects.toMatchObject({ code: "TABLE_NOT_FOUND" });
    await expect(
      submitCommit({ tableId, userId: outsider.id, roundNumber: 1, moveHash: hostHash }),
    ).rejects.toMatchObject({ code: "NOT_A_PLAYER" });
    await expect(
      submitCommit({ tableId, userId: host.id, roundNumber: 1, moveHash: "not-a-hash" }),
    ).rejects.toMatchObject({ code: "INVALID_MOVE_HASH" });
    await expect(
      submitCommit({ tableId, userId: host.id, roundNumber: 2, moveHash: hostHash }),
    ).rejects.toMatchObject({ code: "ROUND_NOT_FOUND" });

    // Reveal before committing.
    await expect(
      revealMove({ tableId, userId: host.id, roundNumber: 1, move: "ROCK", nonce: hostNonce }),
    ).rejects.toMatchObject({ code: "COMMIT_REQUIRED" });

    // Host commits; reveal still waits for the opponent's commitment.
    await submitCommit({ tableId, userId: host.id, roundNumber: 1, moveHash: hostHash });
    await expect(
      revealMove({ tableId, userId: host.id, roundNumber: 1, move: "ROCK", nonce: hostNonce }),
    ).rejects.toMatchObject({ code: "REVEAL_NOT_OPEN" });

    await submitCommit({ tableId, userId: joiner.id, roundNumber: 1, moveHash: joinerHash });

    // Wrong game's move, bad nonce, wrong nonce, wrong move.
    await expect(
      revealMove({ tableId, userId: host.id, roundNumber: 1, move: "HEADS", nonce: hostNonce }),
    ).rejects.toMatchObject({ code: "INVALID_MOVE" });
    await expect(
      revealMove({ tableId, userId: host.id, roundNumber: 1, move: "ROCK", nonce: "short" }),
    ).rejects.toMatchObject({ code: "INVALID_NONCE" });
    await expect(
      revealMove({ tableId, userId: host.id, roundNumber: 1, move: "ROCK", nonce: "wrong-nonce-123" }),
    ).rejects.toMatchObject({ code: "INVALID_REVEAL" });
    await expect(
      revealMove({ tableId, userId: host.id, roundNumber: 1, move: "PAPER", nonce: joinerNonce }),
    ).rejects.toMatchObject({ code: "INVALID_REVEAL" });

    // None of the rejected calls left a move, a reveal, or a resolution behind.
    const round = await roundOf(tableId, 1);
    expect(round).toMatchObject({
      state: "AWAITING_MOVES",
      hostMove: null,
      opponentMove: null,
      winnerId: null,
    });
    expect(await prisma.tableEvent.count({ where: { tableId, type: "MOVE_REVEALED" } })).toBe(0);
    expect(await prisma.ledgerTransaction.count({ where: { tableId, type: "PAYOUT" } })).toBe(0);
    await assertInvariants();
  });

  it("identical retries replay; conflicting retries are rejected; nothing is paid twice", async () => {
    const { host, joiner, tableId } = await startMatch({ gameType: "RPS", format: "BO1" });
    const c = commitmentFor({ tableId, host, joiner, roundNumber: 1, hostMove: "SCISSORS", joinerMove: "ROCK" });

    const firstCommit = await submitCommit({
      tableId,
      userId: host.id,
      roundNumber: 1,
      moveHash: c.hostHash,
    });
    expect(firstCommit.replayed).toBe(false);
    // Uppercase hex is normalized, so this is the same commitment.
    const retryCommit = await submitCommit({
      tableId,
      userId: host.id,
      roundNumber: 1,
      moveHash: c.hostHash.toUpperCase(),
    });
    expect(retryCommit.replayed).toBe(true);
    await expect(
      submitCommit({
        tableId,
        userId: host.id,
        roundNumber: 1,
        moveHash: computeMoveHash("PAPER", c.hostNonce, host.id),
      }),
    ).rejects.toMatchObject({ code: "ALREADY_COMMITTED" });

    await submitCommit({ tableId, userId: joiner.id, roundNumber: 1, moveHash: c.joinerHash });

    const firstReveal = await revealMove({
      tableId,
      userId: host.id,
      roundNumber: 1,
      move: "SCISSORS",
      nonce: c.hostNonce,
    });
    expect(firstReveal.replayed).toBe(false);
    const retryReveal = await revealMove({
      tableId,
      userId: host.id,
      roundNumber: 1,
      move: "SCISSORS",
      nonce: c.hostNonce,
    });
    expect(retryReveal.replayed).toBe(true);
    await expect(
      revealMove({ tableId, userId: host.id, roundNumber: 1, move: "ROCK", nonce: c.hostNonce }),
    ).rejects.toMatchObject({ code: "ALREADY_REVEALED" });

    // Joiner's reveal resolves the match: ROCK beats SCISSORS.
    const resolved = await revealMove({
      tableId,
      userId: joiner.id,
      roundNumber: 1,
      move: "ROCK",
      nonce: c.joinerNonce,
    });
    expect(resolved.table.state).toBe("COMPLETED");
    expect(resolved.match.winnerId).toBe(joiner.id);

    // Retries after the match ended return the final state and pay nothing extra.
    const lateHostReveal = await revealMove({
      tableId,
      userId: host.id,
      roundNumber: 1,
      move: "SCISSORS",
      nonce: c.hostNonce,
    });
    expect(lateHostReveal).toMatchObject({ replayed: true });
    expect(lateHostReveal.table.state).toBe("COMPLETED");
    const lateJoinerReveal = await revealMove({
      tableId,
      userId: joiner.id,
      roundNumber: 1,
      move: "ROCK",
      nonce: c.joinerNonce,
    });
    expect(lateJoinerReveal.replayed).toBe(true);

    const lateCommit = await submitCommit({
      tableId,
      userId: host.id,
      roundNumber: 1,
      moveHash: c.hostHash,
    });
    expect(lateCommit.replayed).toBe(true);
    await expect(
      revealMove({ tableId, userId: host.id, roundNumber: 2, move: "ROCK", nonce: "nonce-12345678" }),
    ).rejects.toMatchObject({ code: "ROUND_NOT_FOUND" });

    expect(await prisma.ledgerTransaction.count({ where: { tableId, type: "PAYOUT" } })).toBe(1);
    expect(await prisma.tableEvent.count({ where: { tableId, type: "MOVE_COMMITTED" } })).toBe(2);
    expect(await prisma.tableEvent.count({ where: { tableId, type: "MOVE_REVEALED" } })).toBe(2);
    expect(await prisma.tableEvent.count({ where: { tableId, type: "ROUND_RESOLVED" } })).toBe(1);
    expect(await prisma.tableEvent.count({ where: { tableId, type: "MATCH_SETTLED" } })).toBe(1);
    expect(await walletOf(joiner.id)).toEqual({ balanceCents: 10_500n, lockedCents: 0n });
    expect(await walletOf(host.id)).toEqual({ balanceCents: 9_500n, lockedCents: 0n });
    await assertInvariants();
  });

  it("deadlines are hard stops: late commits and late reveals are refused", async () => {
    // Commit deadline passes with no commitments.
    const a = await startMatch({ gameType: "RPS", format: "BO1" });
    const ca = commitmentFor({ tableId: a.tableId, host: a.host, joiner: a.joiner, hostMove: "ROCK", joinerMove: "PAPER" });
    const roundA = await roundOf(a.tableId, 1);
    await expireRound(roundA.id);
    await expect(
      submitCommit({ tableId: a.tableId, userId: a.host.id, roundNumber: 1, moveHash: ca.hostHash }),
    ).rejects.toMatchObject({ code: "ROUND_EXPIRED" });
    expect((await roundOf(a.tableId, 1)).hostMoveHash).toBeNull();
    expect(await resolveGameTimeouts()).toEqual({ resolved: 1, forfeits: 0, voids: 1 });

    // Reveal deadline passes with both commitments in and no reveals.
    const b = await startMatch({ gameType: "RPS", format: "BO1" });
    const cb = commitmentFor({ tableId: b.tableId, host: b.host, joiner: b.joiner, hostMove: "ROCK", joinerMove: "PAPER" });
    await commitBoth(cb);
    await expireRound((await roundOf(b.tableId, 1)).id);
    await expect(
      revealMove({ tableId: b.tableId, userId: b.host.id, roundNumber: 1, move: "ROCK", nonce: cb.hostNonce }),
    ).rejects.toMatchObject({ code: "ROUND_EXPIRED" });
    expect((await roundOf(b.tableId, 1)).hostMove).toBeNull();
    expect(await resolveGameTimeouts()).toEqual({ resolved: 1, forfeits: 0, voids: 1 });
    await assertInvariants();
  });
});

describe("voids, round cap, and timeouts", () => {
  it("Bo1 with three draws hits the round cap and is voided with both stakes refunded", async () => {
    const { host, joiner, tableId, matchId } = await startMatch({ gameType: "RPS", format: "BO1" });

    const r1 = await playRound({ tableId, host, joiner, roundNumber: 1, hostMove: "ROCK", joinerMove: "ROCK" });
    expect(r1.joiner.table.state).toBe("IN_PROGRESS");
    expect(r1.joiner.activeRound?.roundNumber).toBe(2);

    const r2 = await playRound({ tableId, host, joiner, roundNumber: 2, hostMove: "PAPER", joinerMove: "PAPER" });
    expect(r2.joiner.table.state).toBe("IN_PROGRESS");
    expect(r2.joiner.activeRound?.roundNumber).toBe(3);

    // Third draw: cap (maxRoundsFor(1) = 3) reached with nobody at 1 win.
    const r3 = await playRound({ tableId, host, joiner, roundNumber: 3, hostMove: "SCISSORS", joinerMove: "SCISSORS" });
    const final = r3.joiner;
    expect(final.table.state).toBe("COMPLETED");
    expect(final.activeRound).toBeNull();
    expect(final.rounds).toHaveLength(3);
    expect(final.rounds.every((r) => r.state === "REVEALED" && r.winnerId === null)).toBe(true);
    expect(final.match).toMatchObject({
      winnerId: null,
      settledAt: null,
      endReason: "VOID",
      hostScore: 0,
      opponentScore: 0,
      rakeCents: 0n,
    });
    expect(final.match.voidedAt).toBeInstanceOf(Date);

    // Both players got their own stake back; the house took nothing.
    expect(await walletOf(host.id)).toEqual({ balanceCents: 10_000n, lockedCents: 0n });
    expect(await walletOf(joiner.id)).toEqual({ balanceCents: 10_000n, lockedCents: 0n });
    const escrows = await prisma.escrow.findMany({ where: { tableId } });
    expect(escrows.every((e) => e.state === "REFUNDED")).toBe(true);
    expect(await prisma.ledgerTransaction.count({ where: { tableId, type: "PAYOUT" } })).toBe(0);
    const voidTx = await prisma.ledgerTransaction.findUniqueOrThrow({
      where: { idempotencyKey: `void:${matchId}` },
      include: { entries: true },
    });
    expect(voidTx.type).toBe("REFUND");
    expect(voidTx.entries.reduce((sum, e) => sum + e.amountCents, 0n)).toBe(0n);
    expect(await prisma.tableEvent.count({ where: { tableId, type: "MATCH_VOIDED" } })).toBe(1);
    await assertInvariants();

    const record = await getVerification(tableId);
    expect(record.table.serverSeedValid).toBe(true);
    expect(record.match).toMatchObject({ endReason: "VOID", winnerId: null, payoutCents: 0n, rakeCents: 0n });
    expect(record.match.voidedAt).toBeInstanceOf(Date);
    expect(record.rounds).toHaveLength(3);
    expect(record.rounds.every((r) => r.host.commitValid === true && r.opponent.commitValid === true)).toBe(true);
  });

  it("timeout with no commitments voids the match and refunds both players", async () => {
    const { host, joiner, tableId, matchId } = await startMatch({ gameType: "RPS", format: "BO1" });
    const round = await roundOf(tableId, 1);

    // One millisecond before the deadline nothing is due.
    expect(await resolveGameTimeouts(new Date(round.deadlineAt.getTime() - 1))).toEqual({
      resolved: 0,
      forfeits: 0,
      voids: 0,
    });
    // At the deadline the sweep resolves it exactly once.
    expect(await resolveGameTimeouts(round.deadlineAt)).toEqual({ resolved: 1, forfeits: 0, voids: 1 });
    expect(await resolveGameTimeouts()).toEqual({ resolved: 0, forfeits: 0, voids: 0 });

    const final = await prisma.table.findUniqueOrThrow({
      where: { id: tableId },
      include: { match: { include: { rounds: true } }, escrows: true },
    });
    expect(final.state).toBe("COMPLETED");
    expect(final.match).toMatchObject({ winnerId: null, settledAt: null, endReason: "VOID" });
    expect(final.match?.voidedAt).toBeInstanceOf(Date);
    expect(final.match?.rounds).toHaveLength(1);
    expect(final.match?.rounds[0]).toMatchObject({ state: "TIMED_OUT", winnerId: null });
    expect(final.escrows.every((e) => e.state === "REFUNDED")).toBe(true);
    expect(await walletOf(host.id)).toEqual({ balanceCents: 10_000n, lockedCents: 0n });
    expect(await walletOf(joiner.id)).toEqual({ balanceCents: 10_000n, lockedCents: 0n });
    expect(await prisma.ledgerTransaction.count({ where: { idempotencyKey: `void:${matchId}` } })).toBe(1);
    await assertInvariants();
  });

  it("timeout with only one commitment: the non-committer forfeits the match", async () => {
    const { host, joiner, tableId } = await startMatch({ gameType: "RPS", format: "BO1" });
    const c = commitmentFor({ tableId, host, joiner, roundNumber: 1, hostMove: "ROCK", joinerMove: "PAPER" });
    await submitCommit({ tableId, userId: host.id, roundNumber: 1, moveHash: c.hostHash });
    await expireRound((await roundOf(tableId, 1)).id);

    expect(await resolveGameTimeouts()).toEqual({ resolved: 1, forfeits: 1, voids: 0 });

    const final = await prisma.table.findUniqueOrThrow({
      where: { id: tableId },
      include: { match: { include: { rounds: true } }, escrows: true },
    });
    expect(final.state).toBe("COMPLETED");
    expect(final.match).toMatchObject({ winnerId: host.id, endReason: "FORFEIT", hostScore: 0, opponentScore: 0 });
    expect(final.match?.settledAt).toBeInstanceOf(Date);
    expect(final.match?.voidedAt).toBeNull();
    expect(final.match?.rounds[0]).toMatchObject({
      state: "TIMED_OUT",
      winnerId: host.id,
      hostMoveHash: c.hostHash,
      hostMove: null,
      opponentMoveHash: null,
    });
    expect(final.escrows.find((e) => e.userId === host.id)?.state).toBe("RELEASED");
    expect(final.escrows.find((e) => e.userId === joiner.id)?.state).toBe("FORFEITED");
    expect(await walletOf(host.id)).toEqual({ balanceCents: 10_500n, lockedCents: 0n });
    expect(await walletOf(joiner.id)).toEqual({ balanceCents: 9_500n, lockedCents: 0n });
    await assertInvariants();

    const record = await getVerification(tableId);
    expect(record.match).toMatchObject({ winnerId: host.id, endReason: "FORFEIT", payoutCents: 1_000n });
    expect(record.rounds[0].host).toMatchObject({ move: null, nonce: null, commitValid: null });
    expect(record.rounds[0].host.commitHash).toBe(c.hostHash);
    expect(record.rounds[0].opponent).toMatchObject({ move: null, commitHash: null, commitValid: null });
  });

  it("timeout after both commit with one reveal: the non-revealer forfeits", async () => {
    const { host, joiner, tableId } = await startMatch({ gameType: "RPS", format: "BO1" });
    const c = commitmentFor({ tableId, host, joiner, roundNumber: 1, hostMove: "ROCK", joinerMove: "PAPER" });
    await commitBoth(c);
    await revealMove({ tableId, userId: host.id, roundNumber: 1, move: "ROCK", nonce: c.hostNonce });
    await expireRound((await roundOf(tableId, 1)).id);

    // The opponent's reveal is refused once the deadline has passed.
    await expect(
      revealMove({ tableId, userId: joiner.id, roundNumber: 1, move: "PAPER", nonce: c.joinerNonce }),
    ).rejects.toMatchObject({ code: "ROUND_EXPIRED" });

    expect(await resolveGameTimeouts()).toEqual({ resolved: 1, forfeits: 1, voids: 0 });

    const final = await prisma.table.findUniqueOrThrow({
      where: { id: tableId },
      include: { match: { include: { rounds: true } }, escrows: true },
    });
    expect(final.state).toBe("COMPLETED");
    // Host committed and revealed; the opponent never revealed, so the host
    // takes the pot even though PAPER would have beaten ROCK.
    expect(final.match).toMatchObject({ winnerId: host.id, endReason: "FORFEIT" });
    expect(final.match?.rounds[0]).toMatchObject({
      state: "TIMED_OUT",
      winnerId: host.id,
      hostMove: "ROCK",
      opponentMove: null,
    });
    expect(await walletOf(host.id)).toEqual({ balanceCents: 10_500n, lockedCents: 0n });
    expect(await walletOf(joiner.id)).toEqual({ balanceCents: 9_500n, lockedCents: 0n });
    await assertInvariants();

    const record = await getVerification(tableId);
    expect(record.rounds[0].host).toMatchObject({ move: "ROCK", nonce: c.hostNonce, commitValid: true });
    expect(record.rounds[0].opponent).toMatchObject({ move: null, nonce: null, commitValid: null });
  });

  it("timeout after both commit with no reveals: void and refund both", async () => {
    const { host, joiner, tableId, matchId } = await startMatch({ gameType: "RPS", format: "BO1" });
    const c = commitmentFor({ tableId, host, joiner, roundNumber: 1, hostMove: "ROCK", joinerMove: "PAPER" });
    await commitBoth(c);
    await expireRound((await roundOf(tableId, 1)).id);

    expect(await resolveGameTimeouts()).toEqual({ resolved: 1, forfeits: 0, voids: 1 });

    const final = await prisma.table.findUniqueOrThrow({
      where: { id: tableId },
      include: { match: { include: { rounds: true } }, escrows: true },
    });
    expect(final.state).toBe("COMPLETED");
    expect(final.match).toMatchObject({ winnerId: null, settledAt: null, endReason: "VOID" });
    expect(final.match?.rounds[0]).toMatchObject({
      state: "TIMED_OUT",
      winnerId: null,
      hostMoveHash: c.hostHash,
      opponentMoveHash: c.joinerHash,
    });
    expect(final.escrows.every((e) => e.state === "REFUNDED")).toBe(true);
    expect(await walletOf(host.id)).toEqual({ balanceCents: 10_000n, lockedCents: 0n });
    expect(await walletOf(joiner.id)).toEqual({ balanceCents: 10_000n, lockedCents: 0n });
    expect(await prisma.ledgerTransaction.count({ where: { idempotencyKey: `void:${matchId}` } })).toBe(1);
    await assertInvariants();
  });
});

describe("rake", () => {
  it("takes the configured basis points (floored) and conserves total money", async () => {
    process.env.PLATFORM_RAKE_BPS = "500"; // 5%

    // $10.00 pot -> $0.50 rake, $9.50 payout.
    const big = await startMatch({ gameType: "RPS", format: "BO1", wagerCents: 500n });
    const r1 = await playRound({
      tableId: big.tableId,
      host: big.host,
      joiner: big.joiner,
      roundNumber: 1,
      hostMove: "ROCK",
      joinerMove: "SCISSORS",
    });
    expect(r1.joiner.table.state).toBe("COMPLETED");
    expect(await prisma.match.findUniqueOrThrow({ where: { id: big.matchId } })).toMatchObject({
      winnerId: big.host.id,
      rakeCents: 50n,
    });
    expect(await walletOf(big.host.id)).toEqual({ balanceCents: 10_450n, lockedCents: 0n });
    expect(await walletOf(big.joiner.id)).toEqual({ balanceCents: 9_500n, lockedCents: 0n });

    const payout = await prisma.ledgerTransaction.findUniqueOrThrow({
      where: { idempotencyKey: `settle:${big.matchId}` },
      include: { entries: true },
    });
    expect(payout.entries.find((e) => e.account === "PLATFORM_RAKE")).toMatchObject({
      amountCents: 50n,
      userId: null,
      walletId: null,
    });
    expect(payout.entries.find((e) => e.account === "USER_AVAILABLE")).toMatchObject({
      userId: big.host.id,
      amountCents: 950n,
    });
    const bigRecord = await getVerification(big.tableId);
    expect(bigRecord.match).toMatchObject({ rakeCents: 50n, payoutCents: 950n });

    // Odd pot: $2.02 pot at 5% -> 10.1c floored to 10c rake, 192c payout.
    const odd = await startMatch({ gameType: "COINFLIP", format: "BO1", wagerCents: 101n });
    const row = await prisma.table.findUniqueOrThrow({ where: { id: odd.tableId } });
    const coin = computeCoinFlip({
      serverSeed: row.serverSeed,
      clientSeedHost: row.clientSeedHost ?? "",
      clientSeedOpponent: row.clientSeedOpponent ?? "",
      roundNumber: 1,
    });
    await playRound({
      tableId: odd.tableId,
      host: odd.host,
      joiner: odd.joiner,
      roundNumber: 1,
      hostMove: "HEADS",
      joinerMove: "TAILS",
    });
    const oddMatch = await prisma.match.findUniqueOrThrow({ where: { id: odd.matchId } });
    expect(oddMatch).toMatchObject({
      rakeCents: 10n,
      winnerId: coin === "HEADS" ? odd.host.id : odd.joiner.id,
    });
    const oddRecord = await getVerification(odd.tableId);
    expect(oddRecord.match).toMatchObject({ rakeCents: 10n, payoutCents: 192n });

    // 4 players x $100 = $400 = wallets + house rake.
    const wallets = await prisma.wallet.findMany();
    const walletTotal = wallets.reduce((sum, w) => sum + w.balanceCents + w.lockedCents, 0n);
    const rakeTotal =
      (
        await prisma.ledgerEntry.aggregate({
          where: { account: "PLATFORM_RAKE" },
          _sum: { amountCents: true },
        })
      )._sum.amountCents ?? 0n;
    expect(rakeTotal).toBe(60n);
    expect(walletTotal + rakeTotal).toBe(4n * 10_000n);
    await assertInvariants();
  });
});
