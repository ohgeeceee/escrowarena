import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { postTransactionStandalone } from "@/server/ledger";
import { assertLedgerInvariants } from "@/server/invariants";
import { AppError } from "@/lib/errors";
import { makeUser, resetDb, walletOf } from "./helpers/db";

beforeEach(resetDb);

describe("ledger primitive", () => {
  it("rejects unbalanced postings and writes nothing", async () => {
    const alice = await makeUser("alice", 1_000n);

    await expect(
      postTransactionStandalone({
        type: "ADJUSTMENT",
        idempotencyKey: "unbalanced-1",
        postings: [
          { account: "USER_AVAILABLE", userId: alice.id, amountCents: -100n },
          { account: "PLATFORM_TREASURY", amountCents: 99n },
        ],
      }),
    ).rejects.toMatchObject({ code: "LEDGER_UNBALANCED" });

    expect(await walletOf(alice.id)).toEqual({ balanceCents: 1_000n, lockedCents: 0n });
    expect(await prisma.ledgerTransaction.count()).toBe(0);
  });

  it("rejects postings that mix up user and platform accounts", async () => {
    const alice = await makeUser("alice", 1_000n);

    await expect(
      postTransactionStandalone({
        type: "ADJUSTMENT",
        idempotencyKey: "bad-account-1",
        postings: [
          { account: "USER_AVAILABLE", amountCents: -100n }, // missing userId
          { account: "PLATFORM_TREASURY", amountCents: 100n },
        ],
      }),
    ).rejects.toMatchObject({ code: "LEDGER_INVALID" });
    expect(await walletOf(alice.id)).toEqual({ balanceCents: 1_000n, lockedCents: 0n });
  });

  it("moves funds available -> locked with balanced double-entry", async () => {
    const alice = await makeUser("alice", 1_000n);

    const { transaction, replayed } = await postTransactionStandalone({
      type: "ESCROW_HOLD",
      idempotencyKey: "hold-1",
      postings: [
        { account: "USER_AVAILABLE", userId: alice.id, amountCents: -250n },
        { account: "USER_LOCKED", userId: alice.id, amountCents: 250n },
      ],
    });

    expect(replayed).toBe(false);
    expect(transaction.entries).toHaveLength(2);
    expect(transaction.entries.reduce((sum, e) => sum + e.amountCents, 0n)).toBe(0n);

    const available = transaction.entries.find((e) => e.account === "USER_AVAILABLE");
    const locked = transaction.entries.find((e) => e.account === "USER_LOCKED");
    expect(available?.amountCents).toBe(-250n);
    expect(available?.balanceAfterCents).toBe(750n);
    expect(locked?.amountCents).toBe(250n);
    expect(locked?.balanceAfterCents).toBe(250n);
    expect(available?.walletId).toBe(locked?.walletId);

    expect(await walletOf(alice.id)).toEqual({ balanceCents: 750n, lockedCents: 250n });
    await assertLedgerInvariants();
  });

  it("refuses to overdraw and leaves no trace", async () => {
    const bob = await makeUser("bob", 100n);

    await expect(
      postTransactionStandalone({
        type: "ESCROW_HOLD",
        idempotencyKey: "hold-too-big",
        postings: [
          { account: "USER_AVAILABLE", userId: bob.id, amountCents: -101n },
          { account: "USER_LOCKED", userId: bob.id, amountCents: 101n },
        ],
      }),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_FUNDS" });

    expect(await walletOf(bob.id)).toEqual({ balanceCents: 100n, lockedCents: 0n });
    expect(await prisma.ledgerTransaction.count()).toBe(0);
    expect(await prisma.ledgerEntry.count()).toBe(0);
  });

  it("is idempotent on idempotencyKey", async () => {
    const alice = await makeUser("alice", 1_000n);
    const input = {
      type: "ESCROW_HOLD" as const,
      idempotencyKey: "hold-same-key",
      postings: [
        { account: "USER_AVAILABLE" as const, userId: alice.id, amountCents: -400n },
        { account: "USER_LOCKED" as const, userId: alice.id, amountCents: 400n },
      ],
    };

    const first = await postTransactionStandalone(input);
    const second = await postTransactionStandalone(input);

    expect(first.replayed).toBe(false);
    expect(second.replayed).toBe(true);
    expect(second.transaction.id).toBe(first.transaction.id);
    expect(await prisma.ledgerTransaction.count()).toBe(1);
    expect(await walletOf(alice.id)).toEqual({ balanceCents: 600n, lockedCents: 400n });
  });

  it("never overdraws under 10 concurrent debits of 300 from a 1000 balance", async () => {
    const carol = await makeUser("carol", 1_000n);

    const results = await Promise.allSettled(
      Array.from({ length: 10 }, (_, i) =>
        postTransactionStandalone({
          type: "ESCROW_HOLD",
          idempotencyKey: `concurrent-hold-${i}`,
          postings: [
            { account: "USER_AVAILABLE", userId: carol.id, amountCents: -300n },
            { account: "USER_LOCKED", userId: carol.id, amountCents: 300n },
          ],
        }),
      ),
    );

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");

    expect(fulfilled).toHaveLength(3);
    expect(rejected).toHaveLength(7);
    for (const failure of rejected) {
      expect(failure.reason).toBeInstanceOf(AppError);
      expect((failure.reason as AppError).code).toBe("INSUFFICIENT_FUNDS");
    }

    expect(await walletOf(carol.id)).toEqual({ balanceCents: 100n, lockedCents: 900n });
    expect(await prisma.ledgerTransaction.count()).toBe(3);
    expect(await prisma.ledgerEntry.count()).toBe(6);
    await assertLedgerInvariants();
  });
});
