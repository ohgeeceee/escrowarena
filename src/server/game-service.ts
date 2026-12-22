import { prisma } from "./db";
import { postTransaction, type Posting, type Tx } from "./ledger";
import { getConfig } from "./config";
import { recordTableEvent } from "./events";
import { scheduleGameTimeout } from "./jobs";
import {
  computeEffectiveRakeBpsInTx,
  processReferralMatchCommissionsInTx,
} from "./referral-service";
import { AppError } from "@/lib/errors";
import { isUuid } from "@/lib/validate";
import {
  MOVE_HASH_PATTERN,
  NONCE_PATTERN,
  allowedMovesFor,
  computeMoveHash,
  computeRoundOutcome,
  computeServerSeedHash,
  maxRoundsFor,
  resolveRoundOutcome,
  roundsToWin,
} from "./fairness";
import type { Match, Move, Prisma, Round, Table } from "@/generated/prisma/client";

/**
 * Gameplay: commit–reveal rounds, round resolution, settlement, timeout sweep,
 * and the public fairness record.
 *
 * Concurrency model:
 *  - Every gameplay action runs in ONE READ COMMITTED transaction that first
 *    locks the table row with SELECT ... FOR UPDATE. All commits, reveals,
 *    settlements and timeout sweeps for a table therefore serialize, and the
 *    lock order stays Table -> Match/Round/Escrow -> Wallet (same as the join
 *    and cancel paths), so there are no deadlocks.
 *  - Money only moves through postTransaction with a unique idempotency key
 *    (`settle:<matchId>` for a payout, `void:<matchId>` for refunds).
 *  - CHECK constraints and partial unique indexes are the last line of defence
 *    (one active round per match, settled iff winner, void exclusive, ...).
 *
 * Round phases: deadlineAt is the commit deadline while a round is open. As
 * soon as the second commitment lands, it is pushed out to now +
 * REVEAL_WINDOW_SECONDS, and from then on it is the reveal deadline.
 */

export type Side = "HOST" | "OPPONENT";

export type GameActionResult = {
  table: Table;
  match: Match;
  rounds: Round[];
  activeRound: Round | null;
  replayed: boolean;
};

export type SubmitCommitInput = {
  tableId: string;
  userId: string;
  roundNumber: number;
  /** sha256(`${move}:${nonce}:${userId}`) as 64 hex characters. */
  moveHash: string;
};

export type RevealMoveInput = {
  tableId: string;
  userId: string;
  roundNumber: number;
  move: string;
  nonce: string;
};

export type TimeoutSweepResult = {
  /** Number of matches finalized (forfeit + void) by this sweep. */
  resolved: number;
  forfeits: number;
  voids: number;
};

const TX_OPTIONS = {
  isolationLevel: "ReadCommitted",
  timeout: 10_000,
  maxWait: 10_000,
} as const;

type MatchWithRounds = Match & { rounds: Round[] };

function normalizeMoveHash(raw: string): string {
  const value = raw.trim().toLowerCase();
  if (!MOVE_HASH_PATTERN.test(value)) {
    throw new AppError("INVALID_MOVE_HASH", 400, "moveHash must be a 64-character hex SHA-256 digest");
  }
  return value;
}

function assertRoundNumber(roundNumber: number): void {
  if (!Number.isInteger(roundNumber) || roundNumber < 1) {
    throw new AppError("VALIDATION_ERROR", 400, "roundNumber must be a positive integer");
  }
}

function sideOf(table: Table, userId: string): Side {
  if (table.hostId === userId) return "HOST";
  if (table.opponentId === userId) return "OPPONENT";
  throw new AppError("NOT_A_PLAYER", 403, "You are not a player at this table");
}

function splitMatch(match: MatchWithRounds): {
  match: Match;
  rounds: Round[];
  activeRound: Round | null;
} {
  const { rounds, ...matchRow } = match;
  const sorted = [...rounds].sort((a, b) => a.roundNumber - b.roundNumber);
  return {
    match: matchRow,
    rounds: sorted,
    activeRound: sorted.find((r) => r.state === "AWAITING_MOVES") ?? null,
  };
}

/** Locks the Table row, then reads the table and its match (if any). */
async function lockTableForGame(tx: Tx, tableId: string) {
  if (!isUuid(tableId)) throw new AppError("TABLE_NOT_FOUND", 404, "Table does not exist");
  const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Table" WHERE id = ${tableId}::uuid FOR UPDATE
  `;
  if (locked.length === 0) throw new AppError("TABLE_NOT_FOUND", 404, "Table does not exist");
  const table = await tx.table.findUniqueOrThrow({ where: { id: tableId } });
  const match = await tx.match.findUnique({ where: { tableId }, include: { rounds: true } });
  return { table, match };
}

async function snapshot(tx: Tx, tableId: string, replayed: boolean): Promise<GameActionResult> {
  const table = await tx.table.findUniqueOrThrow({ where: { id: tableId } });
  const match = await tx.match.findUniqueOrThrow({ where: { tableId }, include: { rounds: true } });
  return { table, ...splitMatch(match), replayed };
}

async function loadHeldEscrows(tx: Tx, tableId: string) {
  const escrows = await tx.escrow.findMany({
    where: { tableId, state: "HELD" },
    orderBy: { userId: "asc" },
  });
  if (escrows.length !== 2) {
    throw new AppError("ESCROW_MISMATCH", 500, `Expected 2 held escrows for table, found ${escrows.length}`);
  }
  return escrows;
}

// ────────────────────────────────────────────────────────────────────────────
// Settlement / void (must be called inside a tx that holds the Table row lock)
// ────────────────────────────────────────────────────────────────────────────

async function settleMatchInTx(
  tx: Tx,
  args: { table: Table; match: Match; winnerId: string; endReason: "SCORE" | "FORFEIT"; now: Date },
): Promise<void> {
  const { table, match, winnerId, endReason, now } = args;
  const escrows = await loadHeldEscrows(tx, table.id);
  const potCents = escrows.reduce((sum, e) => sum + e.amountCents, 0n);
  if (escrows.some((e) => e.amountCents !== table.wagerCents) || potCents !== match.potCents) {
    throw new AppError("ESCROW_MISMATCH", 500, "Held escrows do not match the match pot");
  }
  const winnerEscrow = escrows.find((e) => e.userId === winnerId);
  if (!winnerEscrow) throw new AppError("INVALID_WINNER", 500, "Winner has no held escrow");
  const loserEscrow = escrows.find((e) => e.userId !== winnerId)!;

  const cfg = getConfig();
  if (cfg.rakeBps < 0n || cfg.rakeBps >= 10_000n) {
    throw new AppError("CONFIG_INVALID", 500, "PLATFORM_RAKE_BPS must be between 0 and 9999");
  }
  const { effectiveRakeBps, discountBps, tierKey } = await computeEffectiveRakeBpsInTx(
    tx,
    winnerId,
    cfg.rakeBps,
  );
  const rakeCents = (potCents * effectiveRakeBps) / 10_000n;
  const payoutCents = potCents - rakeCents;

  const settling = await tx.table.updateMany({
    where: { id: table.id, state: "IN_PROGRESS" },
    data: { state: "SETTLING", version: { increment: 1 } },
  });
  if (settling.count !== 1) {
    throw new AppError("INVALID_STATE", 409, "Table is not in progress");
  }

  // Release both stakes from USER_LOCKED; pay the winner and the house.
  const postings: Posting[] = [
    { account: "USER_LOCKED", userId: winnerEscrow.userId, amountCents: -winnerEscrow.amountCents },
    { account: "USER_LOCKED", userId: loserEscrow.userId, amountCents: -loserEscrow.amountCents },
  ];
  if (payoutCents > 0n) {
    postings.push({ account: "USER_AVAILABLE", userId: winnerId, amountCents: payoutCents });
  }
  if (rakeCents > 0n) {
    postings.push({ account: "PLATFORM_RAKE", amountCents: rakeCents });
  }

  await postTransaction(tx, {
    type: "PAYOUT",
    idempotencyKey: `settle:${match.id}`,
    tableId: table.id,
    matchId: match.id,
    postings,
    metadata: {
      winnerId,
      endReason,
      potCents: potCents.toString(),
      rakeCents: rakeCents.toString(),
      payoutCents: payoutCents.toString(),
      ...(discountBps > 0n
        ? { vipRakeDiscountBps: discountBps.toString(), vipTierKey: tierKey }
        : {}),
    },
  });

  const released = await tx.escrow.updateMany({
    where: { tableId: table.id, userId: winnerId, state: "HELD" },
    data: { state: "RELEASED", releasedAt: now },
  });
  const forfeited = await tx.escrow.updateMany({
    where: { tableId: table.id, userId: loserEscrow.userId, state: "HELD" },
    data: { state: "FORFEITED", releasedAt: now },
  });
  if (released.count !== 1 || forfeited.count !== 1) {
    throw new AppError("ESCROW_MISMATCH", 500, "Escrow release conflicted");
  }

  await tx.match.update({
    where: { id: match.id },
    data: { winnerId, rakeCents, settledAt: now, endReason },
  });
  await tx.table.update({
    where: { id: table.id },
    data: { state: "COMPLETED", version: { increment: 1 } },
  });

  // Lifetime Syndicate referral commissions (non-void settled matches only; excludes referrer vs invitee).
  await processReferralMatchCommissionsInTx(tx, { table, match });

  await recordTableEvent(tx, {
    data: {
      tableId: table.id,
      type: "MATCH_SETTLED",
      payload: {
        winnerId,
        endReason,
        potCents: potCents.toString(),
        rakeCents: rakeCents.toString(),
        payoutCents: payoutCents.toString(),
      },
    },
  });
}

async function voidMatchInTx(
  tx: Tx,
  args: { table: Table; match: Match; now: Date; reason: string },
): Promise<void> {
  const { table, match, now, reason } = args;
  const escrows = await loadHeldEscrows(tx, table.id);
  const potCents = escrows.reduce((sum, e) => sum + e.amountCents, 0n);
  if (escrows.some((e) => e.amountCents !== table.wagerCents) || potCents !== match.potCents) {
    throw new AppError("ESCROW_MISMATCH", 500, "Held escrows do not match the match pot");
  }

  const settling = await tx.table.updateMany({
    where: { id: table.id, state: "IN_PROGRESS" },
    data: { state: "SETTLING", version: { increment: 1 } },
  });
  if (settling.count !== 1) {
    throw new AppError("INVALID_STATE", 409, "Table is not in progress");
  }

  // Give both players their own stake back. Nothing changes hands.
  const postings: Posting[] = escrows.flatMap((escrow) => [
    { account: "USER_LOCKED" as const, userId: escrow.userId, amountCents: -escrow.amountCents },
    { account: "USER_AVAILABLE" as const, userId: escrow.userId, amountCents: escrow.amountCents },
  ]);

  await postTransaction(tx, {
    type: "REFUND",
    idempotencyKey: `void:${match.id}`,
    tableId: table.id,
    matchId: match.id,
    postings,
    metadata: { reason, refundedCents: potCents.toString() },
  });

  const refunded = await tx.escrow.updateMany({
    where: { tableId: table.id, state: "HELD" },
    data: { state: "REFUNDED", releasedAt: now },
  });
  if (refunded.count !== 2) {
    throw new AppError("ESCROW_MISMATCH", 500, "Escrow refund conflicted");
  }

  await tx.match.update({
    where: { id: match.id },
    data: { winnerId: null, rakeCents: 0n, settledAt: null, voidedAt: now, endReason: "VOID" },
  });
  await tx.table.update({
    where: { id: table.id },
    data: { state: "COMPLETED", version: { increment: 1 } },
  });
  await recordTableEvent(tx, {
    data: {
      tableId: table.id,
      type: "MATCH_VOIDED",
      payload: { reason, refundedCents: potCents.toString() },
    },
  });
}

// ────────────────────────────────────────────────────────────────────────────
// Round resolution
// ────────────────────────────────────────────────────────────────────────────

async function resolveRevealedRound(
  tx: Tx,
  args: { table: Table; match: Match; round: Round; now: Date },
): Promise<void> {
  const { table, match, round, now } = args;
  const hostMove = round.hostMove as Move | null;
  const opponentMove = round.opponentMove as Move | null;
  if (!hostMove || !opponentMove) {
    throw new AppError("INVALID_STATE", 500, "Both moves must be revealed before resolving a round");
  }

  const roundOutcome = computeRoundOutcome({
    gameType: table.gameType,
    serverSeed: table.serverSeed,
    clientSeedHost: table.clientSeedHost ?? "",
    clientSeedOpponent: table.clientSeedOpponent ?? "",
    roundNumber: round.roundNumber,
  });
  const coin = table.gameType === "COINFLIP" ? (roundOutcome as "HEADS" | "TAILS" | null) : null;
  const outcome = resolveRoundOutcome({
    gameType: table.gameType,
    hostMove,
    opponentMove,
    coin,
    roundOutcome,
  });
  const winnerId =
    outcome.winner === "HOST" ? table.hostId : outcome.winner === "OPPONENT" ? table.opponentId : null;
  const hostScore = match.hostScore + (outcome.winner === "HOST" ? 1 : 0);
  const opponentScore = match.opponentScore + (outcome.winner === "OPPONENT" ? 1 : 0);

  // Close the round first: this frees the "one active round per match" slot.
  await tx.round.update({
    where: { id: round.id },
    data: { state: outcome.void ? "VOID" : "REVEALED", winnerId, revealedAt: now },
  });
  const updatedMatch = await tx.match.update({
    where: { id: match.id },
    data: { hostScore, opponentScore },
  });
  await recordTableEvent(tx, {
    data: {
      tableId: table.id,
      type: "ROUND_RESOLVED",
      payload: {
        roundNumber: round.roundNumber,
        hostMove,
        opponentMove,
        coin,
        roundOutcome,
        winnerId,
        void: outcome.void,
        hostScore,
        opponentScore,
      },
    },
  });

  const target = roundsToWin(match.bestOf);
  if (hostScore >= target || opponentScore >= target) {
    if (!winnerId) throw new AppError("MATCH_CORRUPT", 500, "Match target reached without a winner");
    await settleMatchInTx(tx, { table, match: updatedMatch, winnerId, endReason: "SCORE", now });
    return;
  }

  if (round.roundNumber >= maxRoundsFor(match.bestOf)) {
    await voidMatchInTx(tx, { table, match: updatedMatch, now, reason: "MAX_ROUNDS" });
    return;
  }

  const cfg = getConfig();
  const nextRoundNumber = round.roundNumber + 1;
  const deadlineAt = new Date(now.getTime() + cfg.moveWindowSeconds * 1000);
  await tx.round.create({
    data: { matchId: match.id, roundNumber: nextRoundNumber, deadlineAt },
  });
  await recordTableEvent(tx, {
    data: {
      tableId: table.id,
      type: "ROUND_STARTED",
      payload: { roundNumber: nextRoundNumber, deadlineAt: deadlineAt.toISOString() },
    },
  });
}

// ────────────────────────────────────────────────────────────────────────────
// Public operations
// ────────────────────────────────────────────────────────────────────────────

/**
 * Commit phase. Only the SHA-256 hash of `${move}:${nonce}:${userId}` reaches
 * the server; the move and nonce stay with the player until reveal. The second
 * commitment switches the round to the reveal phase and extends deadlineAt.
 */
export async function submitCommit(input: SubmitCommitInput): Promise<GameActionResult> {
  const moveHash = normalizeMoveHash(input.moveHash);
  assertRoundNumber(input.roundNumber);

  const result = await prisma.$transaction(async (tx) => {
    const { table, match } = await lockTableForGame(tx, input.tableId);
    if (!match || table.state === "OPEN" || table.state === "MATCHED") {
      throw new AppError("MATCH_NOT_ACTIVE", 409, "Table has no active match");
    }
    const side = sideOf(table, input.userId);
    const round = match.rounds.find((r) => r.roundNumber === input.roundNumber);
    if (!round) throw new AppError("ROUND_NOT_FOUND", 404, `Round ${input.roundNumber} does not exist`);

    const existingHash = side === "HOST" ? round.hostMoveHash : round.opponentMoveHash;
    if (existingHash !== null) {
      // Retry of the exact same commitment, even after the round/match ended.
      if (existingHash === moveHash) return snapshot(tx, table.id, true);
      throw new AppError("ALREADY_COMMITTED", 409, "A different move hash was already committed for this round");
    }

    if (table.state !== "IN_PROGRESS" || round.state !== "AWAITING_MOVES") {
      throw new AppError("ROUND_CLOSED", 409, "This round is no longer accepting commits");
    }
    const now = new Date();
    if (round.deadlineAt.getTime() <= now.getTime()) {
      throw new AppError("ROUND_EXPIRED", 409, "The round deadline has passed");
    }

    const otherHash = side === "HOST" ? round.opponentMoveHash : round.hostMoveHash;
    const bothCommitted = otherHash !== null;
    const cfg = getConfig();
    const revealDeadline = new Date(now.getTime() + cfg.revealWindowSeconds * 1000);

    await tx.round.update({
      where: { id: round.id },
      data: {
        ...(side === "HOST"
          ? { hostMoveHash: moveHash, hostSubmittedAt: now }
          : { opponentMoveHash: moveHash, opponentSubmittedAt: now }),
        ...(bothCommitted ? { deadlineAt: revealDeadline } : {}),
      },
    });
    await recordTableEvent(tx, {
      data: {
        tableId: table.id,
        type: "MOVE_COMMITTED",
        actorId: input.userId,
        payload: { roundNumber: round.roundNumber, side, moveHash },
      },
    });
    if (bothCommitted) {
      await recordTableEvent(tx, {
        data: {
          tableId: table.id,
          type: "REVEAL_PHASE_STARTED",
          payload: { roundNumber: round.roundNumber, deadlineAt: revealDeadline.toISOString() },
        },
      });
    }

    return snapshot(tx, table.id, false);
  }, TX_OPTIONS);

  // If this commit was the second one, the reveal phase just opened and the
  // round deadline moved out: arm the timeout sweep for the new deadline.
  const active = result.activeRound;
  if (
    !result.replayed &&
    active &&
    active.hostMoveHash !== null &&
    active.opponentMoveHash !== null &&
    active.hostMove === null &&
    active.opponentMove === null
  ) {
    await scheduleGameTimeout({
      tableId: input.tableId,
      roundId: active.id,
      deadlineAt: active.deadlineAt,
    });
  }
  return result;
}

/**
 * Reveal phase. A reveal is accepted only when BOTH commits are in (so nobody
 * can adapt their move after seeing the opponent's), before the reveal
 * deadline, and when hash(move:nonce:userId) equals the player's commitment.
 * The second valid reveal resolves the round, advances the score, and either
 * starts the next round, settles the match, or voids it at the round cap.
 */
export async function revealMove(input: RevealMoveInput): Promise<GameActionResult> {
  assertRoundNumber(input.roundNumber);

  const result = await prisma.$transaction(async (tx) => {
    const { table, match } = await lockTableForGame(tx, input.tableId);
    if (!match) throw new AppError("MATCH_NOT_ACTIVE", 409, "Table has no match");
    const side = sideOf(table, input.userId);
    const round = match.rounds.find((r) => r.roundNumber === input.roundNumber);
    if (!round) throw new AppError("ROUND_NOT_FOUND", 404, `Round ${input.roundNumber} does not exist`);

    const storedMove = side === "HOST" ? round.hostMove : round.opponentMove;
    const storedNonce = side === "HOST" ? round.hostNonce : round.opponentNonce;
    if (storedMove !== null) {
      // Retry of the exact same reveal (including after the round/match ended).
      if (storedMove === input.move && storedNonce === input.nonce) {
        return snapshot(tx, table.id, true);
      }
      throw new AppError("ALREADY_REVEALED", 409, "A different move was already revealed for this round");
    }

    if (table.state !== "IN_PROGRESS" || round.state !== "AWAITING_MOVES") {
      throw new AppError("ROUND_CLOSED", 409, "This round is closed");
    }

    const allowed = allowedMovesFor(table.gameType);
    if (!allowed.includes(input.move as Move)) {
      throw new AppError("INVALID_MOVE", 400, `Move must be one of ${allowed.join(", ")}`);
    }
    if (!NONCE_PATTERN.test(input.nonce)) {
      throw new AppError("INVALID_NONCE", 400, "nonce must be 8-128 non-whitespace characters");
    }

    const now = new Date();
    if (round.deadlineAt.getTime() <= now.getTime()) {
      throw new AppError("ROUND_EXPIRED", 409, "The round deadline has passed");
    }

    const ownHash = side === "HOST" ? round.hostMoveHash : round.opponentMoveHash;
    const otherHash = side === "HOST" ? round.opponentMoveHash : round.hostMoveHash;
    if (ownHash === null) {
      throw new AppError("COMMIT_REQUIRED", 409, "Commit a move hash before revealing");
    }
    if (otherHash === null) {
      throw new AppError("REVEAL_NOT_OPEN", 409, "Both players must commit before reveals open");
    }
    if (computeMoveHash(input.move, input.nonce, input.userId) !== ownHash) {
      throw new AppError("INVALID_REVEAL", 400, "Move and nonce do not match your commit hash");
    }

    const updatedRound = await tx.round.update({
      where: { id: round.id },
      data:
        side === "HOST"
          ? { hostMove: input.move as Move, hostNonce: input.nonce }
          : { opponentMove: input.move as Move, opponentNonce: input.nonce },
    });
    await recordTableEvent(tx, {
      data: {
        tableId: table.id,
        type: "MOVE_REVEALED",
        actorId: input.userId,
        payload: { roundNumber: round.roundNumber, side, move: input.move },
      },
    });

    const opponentMove = side === "HOST" ? updatedRound.opponentMove : updatedRound.hostMove;
    if (opponentMove !== null) {
      const { rounds: _rounds, ...matchRow } = match;
      await resolveRevealedRound(tx, { table, match: matchRow, round: updatedRound, now });
    }

    return snapshot(tx, table.id, false);
  }, TX_OPTIONS);

  // The resolving reveal may have started the next round: arm its deadline.
  if (
    !result.replayed &&
    result.activeRound &&
    result.activeRound.roundNumber > input.roundNumber
  ) {
    await scheduleGameTimeout({
      tableId: input.tableId,
      roundId: result.activeRound.id,
      deadlineAt: result.activeRound.deadlineAt,
    });
  }
  return result;
}

/**
 * Timeout sweep. Resolves every open round whose deadline has passed:
 *
 *   commits        reveals          outcome
 *   none           -                void (both refunded)          NO_COMMITS
 *   exactly one    -                non-committer forfeits        NO_COMMIT
 *   both           exactly one      non-revealer forfeits         NO_REVEAL
 *   both           none             void (both refunded)          NO_REVEALS
 *
 * Safe to call concurrently from many workers: each table is resolved inside
 * its own transaction holding the Table row lock, so only the first worker
 * to lock a table sees it as IN_PROGRESS.
 */
export async function resolveGameTimeouts(now: Date = new Date()): Promise<TimeoutSweepResult> {
  const due = await prisma.round.findMany({
    where: {
      state: "AWAITING_MOVES",
      deadlineAt: { lte: now },
      match: { table: { state: "IN_PROGRESS" } },
    },
    select: { id: true, match: { select: { tableId: true } } },
    orderBy: [{ deadlineAt: "asc" }, { id: "asc" }],
  });

  const summary: TimeoutSweepResult = { resolved: 0, forfeits: 0, voids: 0 };

  for (const candidate of due) {
    const kind = await prisma.$transaction(async (tx): Promise<"forfeits" | "voids" | null> => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "Table" WHERE id = ${candidate.match.tableId}::uuid FOR UPDATE
      `;
      if (locked.length === 0) return null;

      const table = await tx.table.findUniqueOrThrow({ where: { id: candidate.match.tableId } });
      if (table.state !== "IN_PROGRESS") return null;

      const match = await tx.match.findUnique({
        where: { tableId: table.id },
        include: { rounds: true },
      });
      if (!match) return null;

      const round = match.rounds.find((r) => r.id === candidate.id);
      if (!round || round.state !== "AWAITING_MOVES") return null;
      if (round.deadlineAt.getTime() > now.getTime()) return null;

      // Never resolve anything but the live round.
      const latest = match.rounds.reduce((a, b) => (a.roundNumber > b.roundNumber ? a : b));
      if (latest.id !== round.id) return null;

      const hostCommitted = round.hostMoveHash !== null;
      const opponentCommitted = round.opponentMoveHash !== null;
      const hostRevealed = round.hostMove !== null;
      const opponentRevealed = round.opponentMove !== null;

      let outcome: "forfeit" | "void";
      let winnerId: string | null = null;
      let reason: string;

      if (hostCommitted && opponentCommitted) {
        if (hostRevealed && !opponentRevealed) {
          outcome = "forfeit";
          winnerId = table.hostId;
          reason = "NO_REVEAL";
        } else if (opponentRevealed && !hostRevealed) {
          outcome = "forfeit";
          winnerId = table.opponentId;
          reason = "NO_REVEAL";
        } else if (!hostRevealed && !opponentRevealed) {
          outcome = "void";
          reason = "NO_REVEALS";
        } else {
          // Both revealed: the round should already have resolved.
          return null;
        }
      } else if (hostCommitted) {
        outcome = "forfeit";
        winnerId = table.hostId;
        reason = "NO_COMMIT";
      } else if (opponentCommitted) {
        outcome = "forfeit";
        winnerId = table.opponentId;
        reason = "NO_COMMIT";
      } else {
        outcome = "void";
        reason = "NO_COMMITS";
      }

      if (outcome === "forfeit" && !winnerId) {
        throw new AppError("MATCH_CORRUPT", 500, "Forfeit winner could not be determined");
      }

      await tx.round.update({
        where: { id: round.id },
        data: { state: "TIMED_OUT", winnerId, revealedAt: now },
      });
      await recordTableEvent(tx, {
        data: {
          tableId: table.id,
          type: "ROUND_TIMED_OUT",
          payload: {
            roundNumber: round.roundNumber,
            committed: { host: hostCommitted, opponent: opponentCommitted },
            revealed: { host: hostRevealed, opponent: opponentRevealed },
            outcome,
            winnerId,
            reason,
          },
        },
      });

      const { rounds: _rounds, ...matchRow } = match;
      if (outcome === "forfeit") {
        await settleMatchInTx(tx, { table, match: matchRow, winnerId: winnerId!, endReason: "FORFEIT", now });
        return "forfeits";
      }
      await voidMatchInTx(tx, { table, match: matchRow, now, reason });
      return "voids";
    }, TX_OPTIONS);

    if (kind) {
      summary.resolved += 1;
      summary[kind] += 1;
    }
  }

  return summary;
}

// ────────────────────────────────────────────────────────────────────────────
// Read models
// ────────────────────────────────────────────────────────────────────────────

export async function getTableGame(tableId: string) {
  if (!isUuid(tableId)) throw new AppError("TABLE_NOT_FOUND", 404, "Table does not exist");
  const table = await prisma.table.findUnique({
    where: { id: tableId },
    include: {
      host: { select: { id: true, displayName: true } },
      opponent: { select: { id: true, displayName: true } },
      match: { include: { rounds: { orderBy: { roundNumber: "asc" } } } },
    },
  });
  if (!table) throw new AppError("TABLE_NOT_FOUND", 404, "Table does not exist");
  return table;
}

/**
 * The public fairness record for a finished match: the revealed server seed
 * (and proof it matches the published hash), both client seeds, every round's
 * moves/nonces with per-player commit verification, and the ledger trail.
 * Refuses to reveal anything until the table is COMPLETED.
 */
export async function getVerification(tableId: string) {
  if (!isUuid(tableId)) throw new AppError("TABLE_NOT_FOUND", 404, "Table does not exist");

  const table = await prisma.table.findUnique({
    where: { id: tableId },
    include: {
      host: { select: { id: true, displayName: true } },
      opponent: { select: { id: true, displayName: true } },
      match: { include: { rounds: { orderBy: { roundNumber: "asc" } } } },
    },
  });
  if (!table) throw new AppError("TABLE_NOT_FOUND", 404, "Table does not exist");
  if (table.state !== "COMPLETED" || !table.match) {
    throw new AppError("MATCH_NOT_FINAL", 409, "Fairness data is revealed only after the match is final");
  }

  const match = table.match;
  const serverSeedValid = computeServerSeedHash(table.serverSeed) === table.serverSeedHash;
  const opponentId = table.opponentId ?? "";

  const rounds = match.rounds.map((round) => {
    const roundOutcome = computeRoundOutcome({
      gameType: table.gameType,
      serverSeed: table.serverSeed,
      clientSeedHost: table.clientSeedHost ?? "",
      clientSeedOpponent: table.clientSeedOpponent ?? "",
      roundNumber: round.roundNumber,
    });
    const coin = table.gameType === "COINFLIP" ? (roundOutcome as "HEADS" | "TAILS" | null) : null;
    const hostCommitValid =
      round.hostMove && round.hostNonce && round.hostMoveHash
        ? computeMoveHash(round.hostMove, round.hostNonce, table.hostId) === round.hostMoveHash
        : null;
    const opponentCommitValid =
      round.opponentMove && round.opponentNonce && round.opponentMoveHash
        ? computeMoveHash(round.opponentMove, round.opponentNonce, opponentId) === round.opponentMoveHash
        : null;

    return {
      id: round.id,
      roundNumber: round.roundNumber,
      state: round.state,
      deadlineAt: round.deadlineAt,
      revealedAt: round.revealedAt,
      winnerId: round.winnerId,
      coin,
      roundOutcome,
      host: {
        committedAt: round.hostSubmittedAt,
        commitHash: round.hostMoveHash,
        move: round.hostMove,
        nonce: round.hostNonce,
        commitValid: hostCommitValid,
      },
      opponent: {
        committedAt: round.opponentSubmittedAt,
        commitHash: round.opponentMoveHash,
        move: round.opponentMove,
        nonce: round.opponentNonce,
        commitValid: opponentCommitValid,
      },
    };
  });

  const transactions = await prisma.ledgerTransaction.findMany({
    where: { tableId },
    include: { entries: true },
    orderBy: { createdAt: "asc" },
  });

  return {
    table: {
      id: table.id,
      gameType: table.gameType,
      format: table.format,
      wagerCents: table.wagerCents,
      state: table.state,
      serverSeed: table.serverSeed,
      serverSeedHash: table.serverSeedHash,
      serverSeedValid,
      clientSeedHost: table.clientSeedHost,
      clientSeedOpponent: table.clientSeedOpponent,
      createdAt: table.createdAt,
    },
    host: table.host,
    opponent: table.opponent,
    match: {
      id: match.id,
      bestOf: match.bestOf,
      hostScore: match.hostScore,
      opponentScore: match.opponentScore,
      potCents: match.potCents,
      rakeCents: match.rakeCents,
      payoutCents: match.winnerId ? match.potCents - match.rakeCents : 0n,
      winnerId: match.winnerId,
      endReason: match.endReason,
      startedAt: match.startedAt,
      settledAt: match.settledAt,
      voidedAt: match.voidedAt,
    },
    rounds,
    transactions,
  };
}
