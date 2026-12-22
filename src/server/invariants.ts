import { prisma } from "./db";

/**
 * Invariants that must hold after EVERY committed operation. Tests assert
 * them, and a nightly job should alert on any non-empty result.
 *
 * Split in two layers:
 *  - ledger invariants: hold for any use of the ledger primitive alone.
 *  - escrow invariants: hold once the table/escrow service is in the picture
 *    (locked balance <-> HELD escrow rows <-> match pot).
 */

export type InvariantViolation = { check: string; rows: unknown[] };

type Queryable = Pick<typeof prisma, "$queryRaw">;

export async function checkLedgerInvariants(db: Queryable = prisma): Promise<InvariantViolation[]> {
  const violations: InvariantViolation[] = [];
  const record = (check: string, rows: unknown[]) => {
    if (rows.length > 0) violations.push({ check, rows });
  };

  // 1. Every ledger transaction balances to zero.
  record(
    "ledger_entries_sum_to_zero",
    await db.$queryRaw`
      SELECT "transactionId"::text AS id, SUM("amountCents")::text AS net
        FROM "LedgerEntry"
       GROUP BY "transactionId"
      HAVING SUM("amountCents") <> 0
    `,
  );

  // 2. No wallet is ever negative.
  record(
    "wallets_never_negative",
    await db.$queryRaw`
      SELECT id::text AS id, "balanceCents"::text AS balance, "lockedCents"::text AS locked
        FROM "Wallet"
       WHERE "balanceCents" < 0 OR "lockedCents" < 0
    `,
  );

  // 3. Global conservation: the sum of every entry in the system is zero.
  const [total] = await db.$queryRaw<{ net: string }[]>`
    SELECT COALESCE(SUM("amountCents"), 0)::text AS net FROM "LedgerEntry"
  `;
  if (total?.net !== "0") {
    violations.push({ check: "ledger_global_conservation", rows: [total] });
  }

  return violations;
}

export async function checkEscrowInvariants(db: Queryable = prisma): Promise<InvariantViolation[]> {
  const violations: InvariantViolation[] = [];
  const record = (check: string, rows: unknown[]) => {
    if (rows.length > 0) violations.push({ check, rows });
  };

  // 4. A wallet's locked balance equals the sum of its HELD escrows.
  record(
    "locked_matches_held_escrow",
    await db.$queryRaw`
      SELECT w.id::text AS id, w."lockedCents"::text AS locked,
             COALESCE(SUM(e."amountCents"), 0)::text AS held
        FROM "Wallet" w
        LEFT JOIN "Escrow" e ON e."userId" = w."userId" AND e.state = 'HELD'
       GROUP BY w.id
      HAVING w."lockedCents" <> COALESCE(SUM(e."amountCents"), 0)
    `,
  );

  // 5. OPEN tables hold exactly the host stake; live matches hold both stakes.
  record(
    "active_tables_hold_exact_stakes",
    await db.$queryRaw`
      SELECT t.id::text AS id, t.state::text AS state,
             t."wagerCents"::text AS wager,
             COALESCE(SUM(CASE WHEN e.state = 'HELD' THEN e."amountCents" ELSE 0 END), 0)::text AS held
        FROM "Table" t
        LEFT JOIN "Escrow" e ON e."tableId" = t.id
       WHERE t.state IN ('OPEN', 'IN_PROGRESS', 'SETTLING')
       GROUP BY t.id, t.state, t."wagerCents"
      HAVING COALESCE(SUM(CASE WHEN e.state = 'HELD' THEN e."amountCents" ELSE 0 END), 0)
             <> CASE WHEN t.state = 'OPEN' THEN t."wagerCents" ELSE t."wagerCents" * 2 END
    `,
  );

  // 6. A live match's pot equals what is actually locked in escrow.
  record(
    "match_pot_equals_locked_escrow",
    await db.$queryRaw`
      SELECT m.id::text AS id, m."potCents"::text AS pot, COALESCE(SUM(e."amountCents"), 0)::text AS held
        FROM "Match" m
        JOIN "Table" t ON t.id = m."tableId"
        LEFT JOIN "Escrow" e ON e."tableId" = m."tableId" AND e.state = 'HELD'
       WHERE t.state IN ('IN_PROGRESS', 'SETTLING')
       GROUP BY m.id, m."potCents"
      HAVING m."potCents" <> COALESCE(SUM(e."amountCents"), 0)
    `,
  );

  // 7. Once a table is closed (settled, voided, cancelled, expired) nothing
  //    may still be sitting in escrow for it. Every held stake was paid out or
  //    refunded.
  record(
    "closed_tables_leave_no_held_escrow",
    await db.$queryRaw`
      SELECT e.id::text AS escrow_id, t.id::text AS table_id,
             t.state::text AS table_state, e.state::text AS escrow_state
        FROM "Escrow" e
        JOIN "Table" t ON t.id = e."tableId"
       WHERE e.state = 'HELD'
         AND t.state IN ('COMPLETED', 'CANCELLED', 'EXPIRED')
    `,
  );

  // 8. A completed match has no round still waiting for moves.
  record(
    "completed_matches_have_no_open_round",
    await db.$queryRaw`
      SELECT m.id::text AS match_id, r.id::text AS round_id
        FROM "Match" m
        JOIN "Table" t ON t.id = m."tableId"
        JOIN "Round" r ON r."matchId" = m.id
       WHERE t.state = 'COMPLETED' AND r.state = 'AWAITING_MOVES'
    `,
  );

  // 9. A live match has exactly one round awaiting moves. (Zero = stuck
  //    escrow; more than one = a double "next round" race.)
  record(
    "live_matches_have_exactly_one_open_round",
    await db.$queryRaw`
      SELECT t.id::text AS table_id
        FROM "Table" t
       WHERE t.state = 'IN_PROGRESS'
         AND (
           SELECT COUNT(*)
             FROM "Round" r
             JOIN "Match" m ON m.id = r."matchId"
            WHERE m."tableId" = t.id AND r.state = 'AWAITING_MOVES'
         ) <> 1
    `,
  );

  return violations;
}

export async function checkInvariants(db: Queryable = prisma): Promise<InvariantViolation[]> {
  return [...(await checkLedgerInvariants(db)), ...(await checkEscrowInvariants(db))];
}


export async function assertLedgerInvariants(db: Queryable = prisma): Promise<void> {
  const violations = await checkLedgerInvariants(db);
  if (violations.length > 0) {
    throw new Error(`Ledger invariants violated:\n${JSON.stringify(violations, null, 2)}`);
  }
}

export async function assertInvariants(db: Queryable = prisma): Promise<void> {
  const violations = await checkInvariants(db);
  if (violations.length > 0) {
    throw new Error(`Ledger invariants violated:\n${JSON.stringify(violations, null, 2)}`);
  }
}
