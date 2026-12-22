import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { AppError } from "@/lib/errors";
import {
  MIN_VIP_CLAIM_CENTS,
  getVipTierForWagered,
  type VipTier,
} from "@/lib/vip";
import { prisma } from "./db";
import { postTransaction, type Tx } from "./ledger";

export type VipClaimRecord = {
  id: string;
  tier: string;
  wageredBasisCents: bigint;
  claimedCents: bigint;
  ledgerTransactionId: string | null;
  createdAt: Date;
};

export type VipStatusResult = {
  tier: VipTier;
  nextTier: VipTier | null;
  progressPct: number;
  rakebackBps: number;
  totalWageredCents: bigint;
  totalEarnedCents: bigint;
  totalClaimedCents: bigint;
  claimableCents: bigint;
  recentClaims: VipClaimRecord[];
};

export type RaceWindow = "daily" | "weekly";

export type WagerRaceEntry = {
  rank: number;
  userId: string;
  displayName: string;
  wageredCents: bigint;
  matchesPlayed: number;
  estimatedPrizeCents: bigint;
};

export type WagerRaceLeaderboard = {
  window: RaceWindow;
  endsAt: string;
  prizePoolCents: bigint;
  entries: WagerRaceEntry[];
};

const RACE_PRIZE_POOL_CENTS: Record<RaceWindow, bigint> = {
  daily: 50_000n, // $500
  weekly: 250_000n, // $2,500
};

// Top-15 prize weights in basis points (sum = 10,000 bps).
const RACE_PRIZE_WEIGHTS_BPS = [
  3000n, 1800n, 1200n, 800n, 600n,
  350n, 350n, 350n, 350n, 350n,
  170n, 170n, 170n, 170n, 170n,
] as const;

async function getUserSettledWageredCentsInternal(
  db: Tx | typeof prisma,
  userId: string,
): Promise<bigint> {
  const agg = await db.table.aggregate({
    where: {
      match: { settledAt: { not: null } },
      OR: [{ hostId: userId }, { opponentId: userId }],
    },
    _sum: { wagerCents: true },
  });
  return agg._sum.wagerCents ?? 0n;
}

export async function getUserSettledWageredCents(userId: string): Promise<bigint> {
  return getUserSettledWageredCentsInternal(prisma, userId);
}

export async function getVipStatus(userId: string): Promise<VipStatusResult> {
  const [totalWageredCents, claimedAgg, recentClaims] = await Promise.all([
    getUserSettledWageredCentsInternal(prisma, userId),
    prisma.vipRakebackClaim.aggregate({
      where: { userId },
      _sum: { claimedCents: true },
    }),
    prisma.vipRakebackClaim.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        id: true,
        tier: true,
        wageredBasisCents: true,
        claimedCents: true,
        ledgerTransactionId: true,
        createdAt: true,
      },
    }),
  ]);

  const { tier, nextTier, progressPct, rakebackBps } = getVipTierForWagered(totalWageredCents);
  const totalEarnedCents = (totalWageredCents * BigInt(rakebackBps)) / 10_000n;
  const totalClaimedCents = claimedAgg._sum.claimedCents ?? 0n;
  const claimableCents =
    totalEarnedCents > totalClaimedCents ? totalEarnedCents - totalClaimedCents : 0n;

  return {
    tier,
    nextTier,
    progressPct,
    rakebackBps,
    totalWageredCents,
    totalEarnedCents,
    totalClaimedCents,
    claimableCents,
    recentClaims,
  };
}

export async function claimVipRakeback(userId: string) {
  return prisma.$transaction(
    async (tx: Prisma.TransactionClient) => {
      // Lock the user row to serialize concurrent rakeback claims for the same user.
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE
      `;
      if (locked.length === 0) {
        throw new AppError("USER_NOT_FOUND", 404, "User not found");
      }

      const [totalWageredCents, claimedAgg] = await Promise.all([
        getUserSettledWageredCentsInternal(tx, userId),
        tx.vipRakebackClaim.aggregate({
          where: { userId },
          _sum: { claimedCents: true },
        }),
      ]);

      const { tier, rakebackBps } = getVipTierForWagered(totalWageredCents);
      const totalEarnedCents = (totalWageredCents * BigInt(rakebackBps)) / 10_000n;
      const totalClaimedCents = claimedAgg._sum.claimedCents ?? 0n;
      const claimableCents =
        totalEarnedCents > totalClaimedCents ? totalEarnedCents - totalClaimedCents : 0n;

      if (claimableCents < MIN_VIP_CLAIM_CENTS) {
        throw new AppError(
          "MIN_CLAIM_NOT_MET",
          400,
          "Minimum VIP rakeback claim is $0.50",
        );
      }

      const { transaction } = await postTransaction(tx, {
        type: "ADJUSTMENT",
        idempotencyKey: `vip:rakeback:${randomUUID()}`,
        postings: [
          { account: "PLATFORM_TREASURY", amountCents: -claimableCents },
          { account: "USER_AVAILABLE", userId, amountCents: claimableCents },
        ],
        metadata: {
          source: "vip_rakeback",
          tier: tier.key,
          rakebackBps,
          wageredBasisCents: totalWageredCents.toString(),
        },
      });

      const claim = await tx.vipRakebackClaim.create({
        data: {
          userId,
          tier: tier.key,
          wageredBasisCents: totalWageredCents,
          claimedCents: claimableCents,
          ledgerTransactionId: transaction.id,
        },
      });

      return {
        claim,
        claimedCents: claimableCents,
        tier,
        totalWageredCents,
      };
    },
    {
      isolationLevel: "ReadCommitted",
      timeout: 10_000,
      maxWait: 10_000,
    },
  );
}

function getWindowResetIso(window: RaceWindow, now = new Date()): string {
  if (window === "daily") {
    const nextMidnight = Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate() + 1,
      0,
      0,
      0,
      0,
    );
    return new Date(nextMidnight).toISOString();
  }

  // Next Monday 00:00:00 UTC
  const day = now.getUTCDay(); // 0=Sun, 1=Mon, ...
  const daysUntilMonday = day === 0 ? 1 : 8 - day;
  const nextMonday = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + daysUntilMonday,
    0,
    0,
    0,
    0,
  );
  return new Date(nextMonday).toISOString();
}

export async function getWagerRaceLeaderboard(
  window: RaceWindow,
  limit = 15,
): Promise<WagerRaceLeaderboard> {
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const lookbackMs = window === "daily" ? 24 * 60 * 60 * 1000 : 7 * 24 * 60 * 60 * 1000;
  const since = new Date(Date.now() - lookbackMs);
  const prizePoolCents = RACE_PRIZE_POOL_CENTS[window];

  const rows = await prisma.$queryRaw<
    Array<{
      userId: string;
      displayName: string;
      wageredCents: bigint;
      matchesPlayed: number;
    }>
  >`
    WITH player_wagers AS (
      SELECT t."hostId" AS user_id, t."wagerCents" AS wager_cents
      FROM "Match" m
      JOIN "Table" t ON t.id = m."tableId"
      WHERE m."settledAt" >= ${since}
      UNION ALL
      SELECT t."opponentId" AS user_id, t."wagerCents" AS wager_cents
      FROM "Match" m
      JOIN "Table" t ON t.id = m."tableId"
      WHERE m."settledAt" >= ${since} AND t."opponentId" IS NOT NULL
    )
    SELECT
      pw.user_id::text AS "userId",
      u."displayName" AS "displayName",
      SUM(pw.wager_cents)::bigint AS "wageredCents",
      COUNT(*)::int AS "matchesPlayed"
    FROM player_wagers pw
    JOIN "User" u ON u.id = pw.user_id
    GROUP BY pw.user_id, u."displayName"
    ORDER BY "wageredCents" DESC, "matchesPlayed" DESC
    LIMIT ${safeLimit}
  `;

  const entries: WagerRaceEntry[] = rows.map((row, idx) => {
    const weightBps = RACE_PRIZE_WEIGHTS_BPS[idx] ?? 0n;
    const estimatedPrizeCents = (prizePoolCents * weightBps) / 10_000n;
    return {
      rank: idx + 1,
      userId: row.userId,
      displayName: row.displayName,
      wageredCents: BigInt(row.wageredCents),
      matchesPlayed: Number(row.matchesPlayed),
      estimatedPrizeCents,
    };
  });

  return {
    window,
    endsAt: getWindowResetIso(window),
    prizePoolCents,
    entries,
  };
}
