import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { cancelTable, createTable, expireOpenTables, getLobby, joinTable } from "@/server/table-service";
import { assertInvariants } from "@/server/invariants";
import { makeUser, resetDb, walletOf } from "./helpers/db";

beforeEach(resetDb);

describe("table lifecycle", () => {
  it("creating a table locks the host's wager and publishes only the seed hash", async () => {
    const alice = await makeUser("alice", 2_000n);

    const table = await createTable({ hostId: alice.id, gameType: "RPS", format: "BO3", wagerCents: 500n });

    expect(table.state).toBe("OPEN");
    expect(table.serverSeed).toHaveLength(64);
    expect(table.serverSeedHash).toHaveLength(64);
    expect(table.serverSeedHash).not.toBe(table.serverSeed);
    expect(await walletOf(alice.id)).toEqual({ balanceCents: 1_500n, lockedCents: 500n });

    const escrows = await prisma.escrow.findMany({ where: { tableId: table.id } });
    expect(escrows).toHaveLength(1);
    expect(escrows[0]).toMatchObject({ userId: alice.id, amountCents: 500n, state: "HELD" });

    const lobby = await getLobby({ gameType: "RPS", format: "BO3", minWagerCents: 500n, maxWagerCents: 500n });
    expect(lobby.map((t) => t.id)).toEqual([table.id]);
    await assertInvariants();
  });

  it("rejects wagers outside configured bounds and a second open table for the same host", async () => {
    const alice = await makeUser("alice", 10_000n);

    await expect(
      createTable({ hostId: alice.id, gameType: "RPS", format: "BO1", wagerCents: 99n }),
    ).rejects.toMatchObject({ code: "INVALID_WAGER" });
    await expect(
      createTable({ hostId: alice.id, gameType: "RPS", format: "BO1", wagerCents: 5_000_001n }),
    ).rejects.toMatchObject({ code: "INVALID_WAGER" });

    await createTable({ hostId: alice.id, gameType: "RPS", format: "BO1", wagerCents: 500n });
    await expect(
      createTable({ hostId: alice.id, gameType: "COINFLIP", format: "BO1", wagerCents: 500n }),
    ).rejects.toMatchObject({ code: "TABLE_ALREADY_OPEN" });

    expect(await prisma.table.count()).toBe(1);
    await assertInvariants();
  });

  it("refuses a host with insufficient funds without leaving a table behind", async () => {
    const broke = await makeUser("broke", 100n);

    await expect(
      createTable({ hostId: broke.id, gameType: "RPS", format: "BO1", wagerCents: 500n }),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_FUNDS" });

    expect(await prisma.table.count()).toBe(0);
    expect(await prisma.escrow.count()).toBe(0);
    expect(await walletOf(broke.id)).toEqual({ balanceCents: 100n, lockedCents: 0n });
  });

  it("host cannot join their own table", async () => {
    const alice = await makeUser("alice", 2_000n);
    const table = await createTable({ hostId: alice.id, gameType: "RPS", format: "BO1", wagerCents: 500n });

    await expect(joinTable({ tableId: table.id, userId: alice.id })).rejects.toMatchObject({
      code: "CANNOT_JOIN_OWN_TABLE",
    });
    expect((await prisma.table.findUniqueOrThrow({ where: { id: table.id } })).state).toBe("OPEN");
  });

  it("cancel refunds immediately, and cancelling twice does not refund twice", async () => {
    const alice = await makeUser("alice", 2_000n);
    const table = await createTable({ hostId: alice.id, gameType: "RPS", format: "BO1", wagerCents: 500n });

    const first = await cancelTable({ tableId: table.id, userId: alice.id });
    expect(first.replayed).toBe(false);
    expect(first.table.state).toBe("CANCELLED");
    expect(await walletOf(alice.id)).toEqual({ balanceCents: 2_000n, lockedCents: 0n });

    const second = await cancelTable({ tableId: table.id, userId: alice.id });
    expect(second.replayed).toBe(true);
    expect(await walletOf(alice.id)).toEqual({ balanceCents: 2_000n, lockedCents: 0n });

    const escrow = await prisma.escrow.findFirstOrThrow({ where: { tableId: table.id } });
    expect(escrow.state).toBe("REFUNDED");
    expect(await prisma.ledgerTransaction.count({ where: { tableId: table.id, type: "REFUND" } })).toBe(1);
    expect(await getLobby()).toHaveLength(0);
    await assertInvariants();
  });

  it("only the host can cancel, and a joined table cannot be cancelled", async () => {
    const alice = await makeUser("alice", 2_000n);
    const bob = await makeUser("bob", 2_000n);
    const carol = await makeUser("carol", 2_000n);
    const table = await createTable({ hostId: alice.id, gameType: "RPS", format: "BO1", wagerCents: 500n });

    await expect(cancelTable({ tableId: table.id, userId: bob.id })).rejects.toMatchObject({ code: "FORBIDDEN" });

    await joinTable({ tableId: table.id, userId: bob.id });
    await expect(cancelTable({ tableId: table.id, userId: alice.id })).rejects.toMatchObject({
      code: "TABLE_NOT_CANCELLABLE",
    });
    await expect(cancelTable({ tableId: table.id, userId: carol.id })).rejects.toMatchObject({ code: "FORBIDDEN" });

    expect((await prisma.table.findUniqueOrThrow({ where: { id: table.id } })).state).toBe("IN_PROGRESS");
    expect(await walletOf(alice.id)).toEqual({ balanceCents: 1_500n, lockedCents: 500n });
    expect(await walletOf(bob.id)).toEqual({ balanceCents: 1_500n, lockedCents: 500n });
    await assertInvariants();
  });

  it("a retried join by the same player replays instead of double-charging", async () => {
    const alice = await makeUser("alice", 2_000n);
    const bob = await makeUser("bob", 2_000n);
    const table = await createTable({ hostId: alice.id, gameType: "RPS", format: "BO1", wagerCents: 500n });

    const first = await joinTable({ tableId: table.id, userId: bob.id });
    const retry = await joinTable({ tableId: table.id, userId: bob.id });

    expect(first.replayed).toBe(false);
    expect(retry.replayed).toBe(true);
    expect(retry.match.id).toBe(first.match.id);
    expect(await walletOf(bob.id)).toEqual({ balanceCents: 1_500n, lockedCents: 500n });
    expect(await prisma.escrow.count({ where: { tableId: table.id } })).toBe(2);
    expect(await prisma.ledgerTransaction.count({ where: { tableId: table.id } })).toBe(2);
    await assertInvariants();
  });

  it("a third player cannot join a table that is already in progress", async () => {
    const alice = await makeUser("alice", 2_000n);
    const bob = await makeUser("bob", 2_000n);
    const carol = await makeUser("carol", 2_000n);
    const table = await createTable({ hostId: alice.id, gameType: "RPS", format: "BO1", wagerCents: 500n });
    await joinTable({ tableId: table.id, userId: bob.id });

    await expect(joinTable({ tableId: table.id, userId: carol.id })).rejects.toMatchObject({
      code: "TABLE_UNAVAILABLE",
    });
    expect(await walletOf(carol.id)).toEqual({ balanceCents: 2_000n, lockedCents: 0n });
  });

  it("expired tables are refunded by the sweep and can no longer be joined", async () => {
    const alice = await makeUser("alice", 2_000n);
    const bob = await makeUser("bob", 2_000n);
    const table = await createTable({
      hostId: alice.id,
      gameType: "COINFLIP",
      format: "BO1",
      wagerCents: 500n,
      ttlSeconds: -1,
    });

    await expect(joinTable({ tableId: table.id, userId: bob.id })).rejects.toMatchObject({
      code: "TABLE_UNAVAILABLE",
    });

    expect(await expireOpenTables()).toBe(1);
    expect(await expireOpenTables()).toBe(0); // idempotent sweep

    const expired = await prisma.table.findUniqueOrThrow({ where: { id: table.id } });
    expect(expired.state).toBe("EXPIRED");
    expect(await walletOf(alice.id)).toEqual({ balanceCents: 2_000n, lockedCents: 0n });
    expect(await prisma.escrow.findFirstOrThrow({ where: { tableId: table.id } })).toMatchObject({
      state: "REFUNDED",
      amountCents: 500n,
    });
    await assertInvariants();
  });
});
