import { randomBytes, randomUUID } from "node:crypto";
import { prisma } from "@/server/db";
import { createTable, joinTable } from "@/server/table-service";
import { getTableGame, revealMove, submitCommit } from "@/server/game-service";
import { computeMoveHash } from "@/server/fairness";
import type { GameType, MatchFormat, Move } from "@/types/domain";
import { makeUser, type TestUser } from "./db";

export function newNonce(): string {
  return randomBytes(16).toString("hex");
}

/** Creates two funded players, an OPEN table, and joins it so round 1 is live. */
export async function startMatch(opts: {
  gameType: GameType;
  format: MatchFormat;
  wagerCents?: bigint;
  hostBalance?: bigint;
  joinerBalance?: bigint;
  clientSeedHost?: string;
  clientSeedJoiner?: string;
}) {
  const wagerCents = opts.wagerCents ?? 500n;
  const host = await makeUser("host", opts.hostBalance ?? 10_000n);
  const joiner = await makeUser("joiner", opts.joinerBalance ?? 10_000n);
  const created = await createTable({
    hostId: host.id,
    gameType: opts.gameType,
    format: opts.format,
    wagerCents,
    clientSeed: opts.clientSeedHost,
  });
  const joined = await joinTable({
    tableId: created.id,
    userId: joiner.id,
    clientSeed: opts.clientSeedJoiner,
  });
  return {
    host,
    joiner,
    tableId: created.id,
    matchId: joined.match.id,
    createdTable: created,
  };
}

export type RoundCommitment = {
  tableId: string;
  host: TestUser;
  joiner: TestUser;
  roundNumber: number;
  hostMove: Move;
  joinerMove: Move;
  hostNonce: string;
  joinerNonce: string;
  hostHash: string;
  joinerHash: string;
};

/** Builds both players' (move, nonce, hash) without sending anything. */
export function commitmentFor(args: {
  tableId: string;
  host: TestUser;
  joiner: TestUser;
  roundNumber?: number;
  hostMove: Move;
  joinerMove: Move;
}): RoundCommitment {
  const hostNonce = newNonce();
  const joinerNonce = newNonce();
  return {
    tableId: args.tableId,
    host: args.host,
    joiner: args.joiner,
    roundNumber: args.roundNumber ?? 1,
    hostMove: args.hostMove,
    joinerMove: args.joinerMove,
    hostNonce,
    joinerNonce,
    hostHash: computeMoveHash(args.hostMove, hostNonce, args.host.id),
    joinerHash: computeMoveHash(args.joinerMove, joinerNonce, args.joiner.id),
  };
}

export async function commitBoth(c: RoundCommitment) {
  const host = await submitCommit({
    tableId: c.tableId,
    userId: c.host.id,
    roundNumber: c.roundNumber,
    moveHash: c.hostHash,
  });
  const joiner = await submitCommit({
    tableId: c.tableId,
    userId: c.joiner.id,
    roundNumber: c.roundNumber,
    moveHash: c.joinerHash,
  });
  return { host, joiner };
}

export async function revealBoth(c: RoundCommitment) {
  const host = await revealMove({
    tableId: c.tableId,
    userId: c.host.id,
    roundNumber: c.roundNumber,
    move: c.hostMove,
    nonce: c.hostNonce,
  });
  const joiner = await revealMove({
    tableId: c.tableId,
    userId: c.joiner.id,
    roundNumber: c.roundNumber,
    move: c.joinerMove,
    nonce: c.joinerNonce,
  });
  return { host, joiner };
}

/** Commit + reveal one full round, host first then joiner. */
export async function playRound(args: {
  tableId: string;
  host: TestUser;
  joiner: TestUser;
  roundNumber?: number;
  hostMove: Move;
  joinerMove: Move;
}) {
  const c = commitmentFor(args);
  await commitBoth(c);
  const reveals = await revealBoth(c);
  return { ...c, ...reveals };
}

export async function roundOf(tableId: string, roundNumber: number) {
  const game = await getTableGame(tableId);
  const round = game.match?.rounds.find((r) => r.roundNumber === roundNumber);
  if (!round) throw new Error(`Round ${roundNumber} not found for table ${tableId}`);
  return round;
}

/** Moves a round's deadline into the past so a sweep or late request sees it expired. */
export async function expireRound(roundId: string, secondsAgo = 1): Promise<void> {
  await prisma.round.update({
    where: { id: roundId },
    data: { deadlineAt: new Date(Date.now() - secondsAgo * 1000) },
  });
}

export function uniqueEmail(tag = "u"): string {
  return `${tag}-${randomUUID().slice(0, 8)}@test.local`;
}
