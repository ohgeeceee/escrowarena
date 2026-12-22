import { createHash, randomBytes, randomUUID } from "node:crypto";
import { prisma } from "./db";
import { postTransaction, type Tx } from "./ledger";
import { getConfig } from "./config";
import { recordTableEvent } from "./events";
import { scheduleGameTimeout } from "./jobs";
import { AppError } from "@/lib/errors";
import { isUuid } from "@/lib/validate";
import { GAME_TYPES, MATCH_FORMATS, type GameType, type MatchFormat } from "@/types/domain";

/**
 * Table lifecycle + escrow. Every function that moves money does so inside a
 * single DB transaction and acquires locks in the same order: Table -> Wallet.
 */

export type CreateTableInput = {
  hostId: string;
  gameType: GameType;
  format: MatchFormat;
  wagerCents: bigint;
  /** High-entropy randomness from the host, mixed into the fairness record. */
  clientSeed?: string;
  /** Override the configured TTL (tests use a negative value to force expiry). */
  ttlSeconds?: number;
};

export type JoinTableInput = { tableId: string; userId: string; clientSeed?: string };
export type CancelTableInput = { tableId: string; userId: string };

export type LobbyFilters = {
  gameType?: GameType;
  format?: MatchFormat;
  minWagerCents?: bigint;
  maxWagerCents?: bigint;
  limit?: number;
};

const TX_OPTIONS = {
  isolationLevel: "ReadCommitted",
  timeout: 10_000,
  maxWait: 10_000,
} as const;

const holdKey = (tableId: string, userId: string) => `hold:${tableId}:${userId}`;
const refundKey = (tableId: string, userId: string) => `refund:${tableId}:${userId}`;

const isUniqueViolation = (error: unknown): boolean =>
  typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002";

const CLIENT_SEED_PATTERN = /^\S{1,128}$/;

/** A player-supplied client seed, or a random one when omitted. */
function resolveClientSeed(seed: string | undefined): string {
  if (seed === undefined) return randomBytes(16).toString("hex");
  if (!CLIENT_SEED_PATTERN.test(seed)) {
    throw new AppError("INVALID_CLIENT_SEED", 400, "clientSeed must be 1-128 non-whitespace characters");
  }
  return seed;
}

export async function createTable(input: CreateTableInput) {
  const { hostId, gameType, format } = input;
  const wagerCents = BigInt(input.wagerCents);
  const cfg = getConfig();

  if (!isUuid(hostId)) throw new AppError("USER_NOT_FOUND", 404, "User does not exist");
  if (!GAME_TYPES.includes(gameType)) throw new AppError("INVALID_GAME_TYPE", 400);
  if (!MATCH_FORMATS.includes(format)) throw new AppError("INVALID_FORMAT", 400);
  if (wagerCents < cfg.wagerMinCents || wagerCents > cfg.wagerMaxCents) {
    throw new AppError(
      "INVALID_WAGER",
      400,
      `Wager must be between ${cfg.wagerMinCents} and ${cfg.wagerMaxCents} cents`,
    );
  }

  const ttlSeconds = input.ttlSeconds ?? cfg.tableTtlSeconds;
  const tableId = randomUUID();
  const serverSeed = randomBytes(32).toString("hex");
  const serverSeedHash = createHash("sha256").update(serverSeed).digest("hex");
  const clientSeed = resolveClientSeed(input.clientSeed);
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000);

  try {
    return await prisma.$transaction(async (tx) => {
      const host = await tx.user.findUnique({ where: { id: hostId }, select: { id: true } });
      if (!host) throw new AppError("USER_NOT_FOUND", 404, "User does not exist");

      const table = await tx.table.create({
        data: {
          id: tableId,
          hostId,
          gameType,
          format,
          wagerCents,
          state: "OPEN",
          serverSeed,
          serverSeedHash,
          clientSeedHost: clientSeed,
          expiresAt,
        },
      });

      // Conditional debit happens inside postTransaction. If the host cannot
      // cover the wager this throws and the table insert rolls back with it.
      await postTransaction(tx, {
        type: "ESCROW_HOLD",
        idempotencyKey: holdKey(tableId, hostId),
        tableId,
        postings: [
          { account: "USER_AVAILABLE", userId: hostId, amountCents: -wagerCents },
          { account: "USER_LOCKED", userId: hostId, amountCents: wagerCents },
        ],
      });

      await tx.escrow.create({
        data: { tableId, userId: hostId, amountCents: wagerCents, state: "HELD" },
      });

      await recordTableEvent(tx, {
        data: {
          tableId,
          type: "TABLE_OPENED",
          actorId: hostId,
          payload: { wagerCents: wagerCents.toString(), gameType, format },
        },
      });

      return table;
    }, TX_OPTIONS);
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AppError("TABLE_ALREADY_OPEN", 409, "You already have an open table");
    }
    throw error;
  }
}

export async function joinTable({ tableId, userId, clientSeed: rawClientSeed }: JoinTableInput) {
  if (!isUuid(tableId)) throw new AppError("TABLE_NOT_FOUND", 404, "Table does not exist");
  if (!isUuid(userId)) throw new AppError("USER_NOT_FOUND", 404, "User does not exist");
  const clientSeed = resolveClientSeed(rawClientSeed);

  const result = await prisma.$transaction(async (tx) => {
    // Cheap pre-checks for useful errors and for replaying a retried join.
    const snapshot = await tx.table.findUnique({
      where: { id: tableId },
      include: { match: true },
    });
    if (!snapshot) throw new AppError("TABLE_NOT_FOUND", 404, "Table does not exist");
    if (snapshot.hostId === userId) throw new AppError("CANNOT_JOIN_OWN_TABLE", 400);
    if (snapshot.opponentId === userId && snapshot.match) {
      return { table: snapshot, match: snapshot.match, round: null, replayed: true };
    }

    // ── LINEARIZATION POINT ────────────────────────────────────────────────
    // One conditional UPDATE claims the table. Concurrent joiners serialize
    // on this row lock; once the winner commits, every loser re-evaluates
    // `state = 'OPEN'` against the new row version and matches zero rows.
    const claimed = await tx.$queryRaw<{ id: string }[]>`
      UPDATE "Table"
         SET state = 'MATCHED'::"TableState",
             "opponentId" = ${userId}::uuid,
             "clientSeedOpponent" = ${clientSeed},
             version = version + 1,
             "updatedAt" = now()
       WHERE id = ${tableId}::uuid
         AND state = 'OPEN'::"TableState"
         AND "hostId" <> ${userId}::uuid
         AND ("expiresAt" IS NULL OR "expiresAt" > now())
      RETURNING id
    `;
    if (claimed.length === 0) {
      throw new AppError("TABLE_UNAVAILABLE", 409, "Table is no longer open");
    }

    const table = await tx.table.findUniqueOrThrow({ where: { id: tableId } });
    const wagerCents = table.wagerCents;
    const cfg = getConfig();

    // If this throws (e.g. INSUFFICIENT_FUNDS) the claim above rolls back and
    // the table returns to OPEN for someone else.
    await postTransaction(tx, {
      type: "ESCROW_HOLD",
      idempotencyKey: holdKey(tableId, userId),
      tableId,
      postings: [
        { account: "USER_AVAILABLE", userId, amountCents: -wagerCents },
        { account: "USER_LOCKED", userId, amountCents: wagerCents },
      ],
    });

    await tx.escrow.create({
      data: { tableId, userId, amountCents: wagerCents, state: "HELD" },
    });

    const match = await tx.match.create({
      data: {
        tableId,
        bestOf: table.format === "BO3" ? 3 : 1,
        potCents: wagerCents * 2n,
        rounds: {
          create: {
            roundNumber: 1,
            deadlineAt: new Date(Date.now() + cfg.moveWindowSeconds * 1000),
          },
        },
      },
      include: { rounds: true },
    });
    const { rounds, ...matchRow } = match;

    const updated = await tx.table.update({
      where: { id: tableId },
      data: { state: "IN_PROGRESS" },
    });

    await recordTableEvent(tx, {
      data: { tableId, type: "PLAYER_JOINED", actorId: userId },
    });

    return { table: updated, match: matchRow, round: rounds[0], replayed: false };
  }, TX_OPTIONS);

  // Arm the delayed timeout sweep for round 1 (best-effort; the periodic
  // safety-net sweep catches the round even if this is skipped).
  if (!result.replayed && result.round) {
    await scheduleGameTimeout({
      tableId,
      roundId: result.round.id,
      deadlineAt: result.round.deadlineAt,
    });
  }
  return result;
}

async function refundHostEscrow(tx: Tx, tableId: string, hostId: string): Promise<void> {
  const escrow = await tx.escrow.findUnique({
    where: { tableId_userId: { tableId, userId: hostId } },
  });
  if (!escrow) throw new AppError("ESCROW_NOT_FOUND", 500, "Host escrow row is missing");
  if (escrow.state !== "HELD") return; // already returned; nothing to do

  await postTransaction(tx, {
    type: "REFUND",
    idempotencyKey: refundKey(tableId, hostId),
    tableId,
    postings: [
      { account: "USER_LOCKED", userId: hostId, amountCents: -escrow.amountCents },
      { account: "USER_AVAILABLE", userId: hostId, amountCents: escrow.amountCents },
    ],
  });

  await tx.escrow.update({
    where: { id: escrow.id },
    data: { state: "REFUNDED", releasedAt: new Date() },
  });
}

export async function cancelTable({ tableId, userId }: CancelTableInput) {
  if (!isUuid(tableId)) throw new AppError("TABLE_NOT_FOUND", 404, "Table does not exist");
  return prisma.$transaction(async (tx) => {
    const snapshot = await tx.table.findUnique({ where: { id: tableId } });
    if (!snapshot) throw new AppError("TABLE_NOT_FOUND", 404, "Table does not exist");
    if (snapshot.hostId !== userId) {
      throw new AppError("FORBIDDEN", 403, "Only the host can cancel this table");
    }
    if (snapshot.state === "CANCELLED") {
      return { table: snapshot, replayed: true };
    }

    const cancelled = await tx.$queryRaw<{ id: string }[]>`
      UPDATE "Table"
         SET state = 'CANCELLED'::"TableState", version = version + 1, "updatedAt" = now()
       WHERE id = ${tableId}::uuid
         AND state = 'OPEN'::"TableState"
         AND "hostId" = ${userId}::uuid
      RETURNING id
    `;

    if (cancelled.length === 0) {
      // Lost a race with another cancel or with a join.
      const current = await tx.table.findUniqueOrThrow({ where: { id: tableId } });
      if (current.state === "CANCELLED") return { table: current, replayed: true };
      throw new AppError("TABLE_NOT_CANCELLABLE", 409, `Table is ${current.state}`);
    }

    await refundHostEscrow(tx, tableId, userId);

    const table = await tx.table.findUniqueOrThrow({ where: { id: tableId } });
    await recordTableEvent(tx, {
      data: { tableId, type: "TABLE_CANCELLED", actorId: userId },
    });
    return { table, replayed: false };
  }, TX_OPTIONS);
}

/**
 * Job entry point: cancels + refunds every OPEN table past its expiresAt.
 * Safe to run concurrently from multiple workers (each row is claimed by a
 * guarded UPDATE).
 */
export async function expireOpenTables(now: Date = new Date()): Promise<number> {
  const due = await prisma.table.findMany({
    where: { state: "OPEN", expiresAt: { lte: now } },
    select: { id: true, hostId: true },
    orderBy: { expiresAt: "asc" },
  });

  let expired = 0;
  for (const candidate of due) {
    const didExpire = await prisma.$transaction(async (tx) => {
      const claimed = await tx.$queryRaw<{ id: string }[]>`
        UPDATE "Table"
           SET state = 'EXPIRED'::"TableState", version = version + 1, "updatedAt" = now()
         WHERE id = ${candidate.id}::uuid
           AND state = 'OPEN'::"TableState"
           AND "expiresAt" <= now()
        RETURNING id
      `;
      if (claimed.length === 0) return false;

      await refundHostEscrow(tx, candidate.id, candidate.hostId);
      await recordTableEvent(tx, { data: { tableId: candidate.id, type: "TABLE_EXPIRED" } });
      return true;
    }, TX_OPTIONS);
    if (didExpire) expired += 1;
  }
  return expired;
}

export async function getLobby(filters: LobbyFilters = {}) {
  const wagerFilter =
    filters.minWagerCents !== undefined || filters.maxWagerCents !== undefined
      ? {
          wagerCents: {
            ...(filters.minWagerCents !== undefined ? { gte: filters.minWagerCents } : {}),
            ...(filters.maxWagerCents !== undefined ? { lte: filters.maxWagerCents } : {}),
          },
        }
      : {};

  return prisma.table.findMany({
    where: {
      state: "OPEN",
      ...(filters.gameType ? { gameType: filters.gameType } : {}),
      ...(filters.format ? { format: filters.format } : {}),
      ...wagerFilter,
    },
    include: { host: { select: { id: true, displayName: true } } },
    orderBy: { createdAt: "desc" },
    take: filters.limit ?? 50,
  });
}
