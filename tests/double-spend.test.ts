import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { createTable, joinTable } from "@/server/table-service";
import { assertInvariants } from "@/server/invariants";
import { AppError } from "@/lib/errors";
import { makeUser, resetDb, walletOf } from "./helpers/db";

beforeEach(resetDb);

describe("one wallet, many tables — double-spend protection", () => {
  it("a balance covering exactly one wager can win at most one of 8 simultaneous joins", async () => {
    const player = await makeUser("player", 500n); // exactly one $5 wager

    const tables = [];
    for (let i = 0; i < 8; i += 1) {
      const host = await makeUser(`host-${i}`, 500n);
      tables.push(
        await createTable({ hostId: host.id, gameType: "COINFLIP", format: "BO1", wagerCents: 500n }),
      );
    }

    const results = await Promise.allSettled(
      tables.map((table) => joinTable({ tableId: table.id, userId: player.id })),
    );

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(7);
    for (const failure of rejected) {
      expect(failure.reason).toBeInstanceOf(AppError);
      expect((failure.reason as AppError).code).toBe("INSUFFICIENT_FUNDS");
    }

    expect(await walletOf(player.id)).toEqual({ balanceCents: 0n, lockedCents: 500n });
    expect(await prisma.escrow.count({ where: { userId: player.id, state: "HELD" } })).toBe(1);

    // The seven failed joins rolled back cleanly: their tables are still OPEN,
    // still hold only the host's stake, and can be joined by someone else.
    expect(await prisma.table.count({ where: { state: "OPEN" } })).toBe(7);
    expect(await prisma.escrow.count({ where: { state: "HELD" } })).toBe(9); // 8 hosts + the player
    await assertInvariants();
  });

  it("a joiner with exactly the wager succeeds and lands on zero available", async () => {
    const host = await makeUser("host", 500n);
    const joiner = await makeUser("joiner", 500n);
    const table = await createTable({ hostId: host.id, gameType: "RPS", format: "BO1", wagerCents: 500n });

    await joinTable({ tableId: table.id, userId: joiner.id });

    expect(await walletOf(joiner.id)).toEqual({ balanceCents: 0n, lockedCents: 500n });
    expect(await walletOf(host.id)).toEqual({ balanceCents: 0n, lockedCents: 500n });
    await assertInvariants();
  });

  it("a joiner one cent short is rejected and the table stays joinable", async () => {
    const host = await makeUser("host", 500n);
    const poor = await makeUser("poor", 499n);
    const rich = await makeUser("rich", 500n);
    const table = await createTable({ hostId: host.id, gameType: "RPS", format: "BO1", wagerCents: 500n });

    await expect(joinTable({ tableId: table.id, userId: poor.id })).rejects.toMatchObject({
      code: "INSUFFICIENT_FUNDS",
    });

    const afterFailure = await prisma.table.findUniqueOrThrow({ where: { id: table.id } });
    expect(afterFailure.state).toBe("OPEN");
    expect(afterFailure.opponentId).toBeNull();
    expect(await walletOf(poor.id)).toEqual({ balanceCents: 499n, lockedCents: 0n });

    // The claim rolled back, so a funded player can still take the table.
    const joined = await joinTable({ tableId: table.id, userId: rich.id });
    expect(joined.replayed).toBe(false);
    expect(await walletOf(rich.id)).toEqual({ balanceCents: 0n, lockedCents: 500n });
    await assertInvariants();
  });
});
