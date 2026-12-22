import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { createTable, joinTable } from "@/server/table-service";
import { assertInvariants } from "@/server/invariants";
import { AppError } from "@/lib/errors";
import { makeUser, resetDb, walletOf } from "./helpers/db";

/**
 * The headline test: N players click "Join" on the same table at the same
 * instant. Exactly one must win; everyone else must be rejected with
 * TABLE_UNAVAILABLE and have their wallet untouched.
 *
 * Override the number of repetitions with RACE_RUNS (default 5).
 */
const RUNS = Number(process.env.RACE_RUNS ?? 5);
const JOINERS = 20;
const WAGER = 500n;
const START = 10_000n;

beforeEach(resetDb);

describe(`join race — ${JOINERS} simultaneous joiners, ${RUNS} runs`, () => {
  for (let run = 1; run <= RUNS; run += 1) {
    it(`run ${run}: one winner, nineteen TABLE_UNAVAILABLE, no orphaned debits`, async () => {
      const host = await makeUser("host", START);
      const joiners = await Promise.all(
        Array.from({ length: JOINERS }, (_, i) => makeUser(`joiner-${i}`, START)),
      );

      const table = await createTable({
        hostId: host.id,
        gameType: "RPS",
        format: "BO1",
        wagerCents: WAGER,
      });
      expect(await walletOf(host.id)).toEqual({ balanceCents: START - WAGER, lockedCents: WAGER });

      const results = await Promise.allSettled(
        joiners.map((joiner) => joinTable({ tableId: table.id, userId: joiner.id })),
      );

      const winners = results.filter(
        (r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof joinTable>>> =>
          r.status === "fulfilled",
      );
      const losers = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");

      expect(winners).toHaveLength(1);
      expect(losers).toHaveLength(JOINERS - 1);
      for (const loser of losers) {
        expect(loser.reason).toBeInstanceOf(AppError);
        expect((loser.reason as AppError).code).toBe("TABLE_UNAVAILABLE");
      }

      const winner = winners[0].value;
      expect(winner.replayed).toBe(false);
      expect(winner.match.potCents).toBe(WAGER * 2n);
      const winnerId = winner.table.opponentId;

      const final = await prisma.table.findUniqueOrThrow({
        where: { id: table.id },
        include: { escrows: true, match: { include: { rounds: true } } },
      });
      expect(final.state).toBe("IN_PROGRESS");
      expect(final.opponentId).toBe(winnerId);
      expect(final.escrows).toHaveLength(2);
      expect(final.escrows.every((e) => e.state === "HELD" && e.amountCents === WAGER)).toBe(true);
      expect(final.match?.potCents).toBe(WAGER * 2n);
      expect(final.match?.rounds).toHaveLength(1);

      // Only the winner was debited. Every loser is byte-for-byte untouched.
      for (const joiner of joiners) {
        const wallet = await walletOf(joiner.id);
        if (joiner.id === winnerId) {
          expect(wallet).toEqual({ balanceCents: START - WAGER, lockedCents: WAGER });
        } else {
          expect(wallet).toEqual({ balanceCents: START, lockedCents: 0n });
        }
      }

      // Exactly two money movements: host hold + winner hold.
      expect(await prisma.ledgerTransaction.count()).toBe(2);
      expect(await prisma.escrow.count({ where: { state: "HELD" } })).toBe(2);
      await assertInvariants();
    });
  }
});
