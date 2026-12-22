import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { cancelTable, createTable, expireOpenTables, joinTable } from "@/server/table-service";
import { assertInvariants, checkInvariants } from "@/server/invariants";
import { makeUser, resetDb } from "./helpers/db";

beforeEach(resetDb);

describe("invariants under a mixed workload", () => {
  it("holds after creates, joins, cancels, expiry, and rejected requests", async () => {
    const users = await Promise.all(
      Array.from({ length: 6 }, (_, i) => makeUser(`user-${i}`, 3_000n)),
    );
    const initialTotal = 6n * 3_000n;

    // 3 tables get joined (varying formats / games / wagers).
    const joinedTables = [];
    for (let i = 0; i < 3; i += 1) {
      const host = users[i];
      const joiner = users[i + 3];
      const wager = 100n * BigInt(i + 1);
      const table = await createTable({
        hostId: host.id,
        gameType: i % 2 === 0 ? "RPS" : "COINFLIP",
        format: i === 2 ? "BO3" : "BO1",
        wagerCents: wager,
      });
      joinedTables.push(table);
      await joinTable({ tableId: table.id, userId: joiner.id });
      // A late third player must be rejected without side effects.
      await joinTable({ tableId: table.id, userId: users[(i + 1) % 3].id }).catch(() => undefined);
    }

    // 1 table is created and cancelled by its host.
    const cancelled = await createTable({ hostId: users[0].id, gameType: "RPS", format: "BO1", wagerCents: 400n });
    await cancelTable({ tableId: cancelled.id, userId: users[0].id });

    // 1 table expires without a joiner.
    await createTable({ hostId: users[1].id, gameType: "COINFLIP", format: "BO3", wagerCents: 250n, ttlSeconds: -1 });
    expect(await expireOpenTables()).toBe(1);

    // No invariant violations at all.
    expect(await checkInvariants()).toEqual([]);
    await assertInvariants();

    // Money is conserved: every wallet's (available + locked) still sums to
    // the starting total, because nothing has settled yet.
    const wallets = await prisma.wallet.findMany();
    const total = wallets.reduce((sum, w) => sum + w.balanceCents + w.lockedCents, 0n);
    expect(total).toBe(initialTotal);

    // And the joined tables really do have both stakes locked.
    for (const table of joinedTables) {
      const escrows = await prisma.escrow.findMany({ where: { tableId: table.id, state: "HELD" } });
      expect(escrows.reduce((sum, e) => sum + e.amountCents, 0n)).toBe(table.wagerCents * 2n);
    }
  });
});
