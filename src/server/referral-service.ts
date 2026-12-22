import { randomBytes } from "node:crypto";
import { prisma } from "./db";
import { postTransaction, type Tx } from "./ledger";
import { AppError } from "@/lib/errors";
import {
  DEPOSIT_MATCH_BPS,
  DEPOSIT_MATCH_CAP_CENTS,
  MIN_QUALIFYING_DEPOSIT_CENTS,
  REFERRAL_MILESTONES,
  SYNDICATE_TIERS,
  WELCOME_BONUS_CENTS,
  computeDepositMatchCents,
  formatBpsPercent,
  getMilestoneDef,
  getNextSyndicateTier,
  getSyndicateTier,
  normalizeReferralCode,
  validateCustomReferralCode,
} from "@/lib/referrals";
import type { Match, Table } from "@/generated/prisma/client";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function randomSuffix(length = 4): string {
  const bytes = randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length];
  }
  return out;
}

function slugPrefix(displayName: string): string {
  const cleaned = displayName.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (cleaned.length >= 3) return cleaned.slice(0, 6);
  return "ARENA";
}

/** Generates a collision-free readable referral code inside an existing tx or root prisma. */
export async function generateUniqueReferralCode(
  db: Pick<Tx, "user"> = prisma,
  displayName = "PLAYER",
): Promise<string> {
  const prefix = slugPrefix(displayName);
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const candidate = `${prefix}-${randomSuffix(attempt < 5 ? 4 : 6)}`;
    const existing = await db.user.findUnique({
      where: { referralCode: candidate },
      select: { id: true },
    });
    if (!existing) return candidate;
  }
  return `VIP-${randomSuffix(8)}`;
}

/** Ensures a user always has a referral code (backfills legacy/seeded users cleanly). */
export async function ensureUserReferralCode(userId: string): Promise<string> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, displayName: true, referralCode: true },
  });
  if (!user) throw new AppError("NOT_FOUND", 404, "User not found");
  if (user.referralCode) return user.referralCode;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = await generateUniqueReferralCode(prisma, user.displayName);
    try {
      const updated = await prisma.user.update({
        where: { id: userId },
        data: { referralCode: code },
        select: { referralCode: true },
      });
      if (updated.referralCode) return updated.referralCode;
    } catch {
      // Retry on rare unique race; re-check if another request already populated it
      const reread = await prisma.user.findUnique({
        where: { id: userId },
        select: { referralCode: true },
      });
      if (reread?.referralCode) return reread.referralCode;
    }
  }
  throw new AppError("INTERNAL_ERROR", 500, "Could not generate referral code");
}

/** Public preview of a referral code for /r/[code] and /register live validation. */
export async function lookupReferralCode(rawCode: string) {
  const code = normalizeReferralCode(rawCode);
  if (!code || code.length < 4 || code.length > 20) return null;

  const referrer = await prisma.user.findUnique({
    where: { referralCode: code },
    select: {
      id: true,
      displayName: true,
      referralCode: true,
      createdAt: true,
    },
  });
  if (!referrer) return null;

  const qualifiedCount = await prisma.user.count({
    where: { referredById: referrer.id, referralQualifiedAt: { not: null } },
  });
  const tier = getSyndicateTier(qualifiedCount);

  return {
    code: referrer.referralCode!,
    referrer: {
      displayName: referrer.displayName,
      tierKey: tier.key,
      tierName: tier.name,
      qualifiedCount,
    },
    perks: {
      welcomeBonusCents: WELCOME_BONUS_CENTS,
      depositMatchBps: DEPOSIT_MATCH_BPS,
      depositMatchCapCents: DEPOSIT_MATCH_CAP_CENTS,
      minQualifyingDepositCents: MIN_QUALIFYING_DEPOSIT_CENTS,
    },
  };
}

/** Lets a user customize their vanity referral code (e.g. ACEVIP). */
export async function updateCustomReferralCode(userId: string, rawCode: string) {
  const check = validateCustomReferralCode(rawCode);
  if (!check.ok) {
    throw new AppError("INVALID_REFERRAL_CODE", 400, check.message);
  }

  const existing = await prisma.user.findUnique({
    where: { referralCode: check.code },
    select: { id: true },
  });
  if (existing && existing.id !== userId) {
    throw new AppError("REFERRAL_CODE_TAKEN", 409, "That referral code is already claimed by another player");
  }

  try {
    const updated = await prisma.user.update({
      where: { id: userId },
      data: { referralCode: check.code },
      select: { id: true, referralCode: true },
    });
    return updated.referralCode!;
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
      throw new AppError("REFERRAL_CODE_TAKEN", 409, "That referral code is already claimed by another player");
    }
    throw error;
  }
}

/**
 * Links a newly registered user to their referrer and immediately grants
 * the $5.00 Instant Welcome Bonus via the double-entry ledger.
 * Must run inside the registration DB transaction after the new user + wallet exist.
 */
export async function applyReferralOnRegistrationInTx(
  tx: Tx,
  args: {
    newUserId: string;
    rawCode?: string | null;
    strictCode?: boolean;
  },
): Promise<{
  applied: boolean;
  referrerId: string | null;
  referrerName: string | null;
  welcomeBonusCents: bigint;
}> {
  const trimmed = args.rawCode?.trim();
  if (!trimmed) {
    return { applied: false, referrerId: null, referrerName: null, welcomeBonusCents: 0n };
  }

  const code = normalizeReferralCode(trimmed);
  const referrer = await tx.user.findUnique({
    where: { referralCode: code },
    select: { id: true, displayName: true },
  });

  if (!referrer) {
    if (args.strictCode) {
      throw new AppError("INVALID_REFERRAL_CODE", 400, "Referral code not found. Double-check the code or leave it blank.");
    }
    return { applied: false, referrerId: null, referrerName: null, welcomeBonusCents: 0n };
  }

  if (referrer.id === args.newUserId) {
    throw new AppError("SELF_REFERRAL", 400, "You cannot refer yourself");
  }

  await tx.user.update({
    where: { id: args.newUserId },
    data: { referredById: referrer.id },
  });

  if (WELCOME_BONUS_CENTS > 0n) {
    const posted = await postTransaction(tx, {
      type: "REFERRAL_BONUS",
      idempotencyKey: `referral:welcome:${args.newUserId}`,
      postings: [
        { account: "PLATFORM_TREASURY", amountCents: -WELCOME_BONUS_CENTS },
        { account: "USER_AVAILABLE", userId: args.newUserId, amountCents: WELCOME_BONUS_CENTS },
      ],
      metadata: {
        kind: "WELCOME_BONUS",
        referrerId: referrer.id,
        referralCode: code,
      },
    });

    if (!posted.replayed) {
      await tx.referralReward.create({
        data: {
          recipientId: args.newUserId,
          sourceUserId: referrer.id,
          kind: "WELCOME_BONUS",
          amountCents: WELCOME_BONUS_CENTS,
          ledgerTransactionId: posted.transaction.id,
          description: `Instant welcome bonus via ${referrer.displayName}'s invite (${code})`,
        },
      });
    }
  }

  return {
    applied: true,
    referrerId: referrer.id,
    referrerName: referrer.displayName,
    welcomeBonusCents: WELCOME_BONUS_CENTS,
  };
}

/**
 * Triggered atomically inside approvePaymentRequest when an admin approves a DEPOSIT.
 * If this is the user's first qualifying deposit (>= $10.00) and they were referred:
 *   1. Marks User.referralQualifiedAt = now (prevents ever firing twice).
 *   2. Pays the invited player a 25% First-Deposit Match (up to $50.00).
 *   3. Computes the referrer's updated Syndicate Tier and pays the Tier-Scaled Cash Bounty ($10-$25).
 */
export async function processReferralQualificationOnDepositInTx(
  tx: Tx,
  args: {
    userId: string;
    depositCents: bigint;
    paymentRequestId: string;
    now?: Date;
  },
): Promise<{
  qualified: boolean;
  depositMatchCents: bigint;
  referrerBountyCents: bigint;
  referrerId: string | null;
}> {
  if (args.depositCents < MIN_QUALIFYING_DEPOSIT_CENTS) {
    return { qualified: false, depositMatchCents: 0n, referrerBountyCents: 0n, referrerId: null };
  }

  const rows = await tx.$queryRaw<
    {
      id: string;
      displayName: string;
      referredById: string | null;
      referralQualifiedAt: Date | null;
    }[]
  >`
    SELECT id, "displayName", "referredById", "referralQualifiedAt"
      FROM "User"
     WHERE id = ${args.userId}::uuid
     FOR UPDATE
  `;
  const invitee = rows[0];
  if (!invitee || !invitee.referredById || invitee.referralQualifiedAt !== null) {
    return { qualified: false, depositMatchCents: 0n, referrerBountyCents: 0n, referrerId: null };
  }

  const referrer = await tx.user.findUnique({
    where: { id: invitee.referredById },
    select: {
      id: true,
      displayName: true,
      wallet: { select: { id: true } },
    },
  });
  if (!referrer || !referrer.wallet) {
    return { qualified: false, depositMatchCents: 0n, referrerBountyCents: 0n, referrerId: null };
  }

  const now = args.now ?? new Date();
  await tx.user.update({
    where: { id: invitee.id },
    data: { referralQualifiedAt: now },
  });

  // 1) Invitee's 25% First-Deposit Match (up to $50.00)
  const depositMatchCents = computeDepositMatchCents(args.depositCents);
  if (depositMatchCents > 0n) {
    const matchTx = await postTransaction(tx, {
      type: "REFERRAL_BONUS",
      idempotencyKey: `referral:dep-match:${invitee.id}`,
      postings: [
        { account: "PLATFORM_TREASURY", amountCents: -depositMatchCents },
        { account: "USER_AVAILABLE", userId: invitee.id, amountCents: depositMatchCents },
      ],
      metadata: {
        kind: "DEPOSIT_MATCH",
        paymentRequestId: args.paymentRequestId,
        depositCents: args.depositCents.toString(),
        referrerId: referrer.id,
      },
    });
    if (!matchTx.replayed) {
      await tx.referralReward.create({
        data: {
          recipientId: invitee.id,
          sourceUserId: referrer.id,
          kind: "DEPOSIT_MATCH",
          amountCents: depositMatchCents,
          paymentRequestId: args.paymentRequestId,
          ledgerTransactionId: matchTx.transaction.id,
          description: `25% First-Deposit Boost unlocked via ${referrer.displayName}'s invite`,
        },
      });
    }
  }

  // 2) Referrer's Tier-Scaled Cash Bounty ($10 -> $25)
  const qualifiedCount = await tx.user.count({
    where: { referredById: referrer.id, referralQualifiedAt: { not: null } },
  });
  const tier = getSyndicateTier(qualifiedCount);
  const bountyCents = tier.bountyCents;

  if (bountyCents > 0n) {
    const bountyTx = await postTransaction(tx, {
      type: "REFERRAL_BONUS",
      idempotencyKey: `referral:qualify:${invitee.id}`,
      postings: [
        { account: "PLATFORM_TREASURY", amountCents: -bountyCents },
        { account: "USER_AVAILABLE", userId: referrer.id, amountCents: bountyCents },
      ],
      metadata: {
        kind: "QUALIFICATION_BOUNTY",
        inviteeId: invitee.id,
        paymentRequestId: args.paymentRequestId,
        tierKey: tier.key,
        qualifiedCount,
      },
    });
    if (!bountyTx.replayed) {
      await tx.referralReward.create({
        data: {
          recipientId: referrer.id,
          sourceUserId: invitee.id,
          kind: "QUALIFICATION_BOUNTY",
          amountCents: bountyCents,
          paymentRequestId: args.paymentRequestId,
          ledgerTransactionId: bountyTx.transaction.id,
          description: `${tier.name} cash bounty — ${invitee.displayName} made their first qualifying deposit`,
        },
      });
    }
  }

  return {
    qualified: true,
    depositMatchCents,
    referrerBountyCents: bountyCents,
    referrerId: referrer.id,
  };
}

/**
 * Computes effective house rake for a winning player after applying their
 * Syndicate VIP Rake Discount (Silver 25%, Gold 50%, Diamond 100% zero-rake).
 */
export async function computeEffectiveRakeBpsInTx(
  tx: Tx,
  winnerId: string,
  baseRakeBps: bigint,
): Promise<{ effectiveRakeBps: bigint; discountBps: bigint; tierKey: string }> {
  if (baseRakeBps <= 0n) {
    return { effectiveRakeBps: 0n, discountBps: 0n, tierKey: "BRONZE" };
  }
  const qualifiedCount = await tx.user.count({
    where: { referredById: winnerId, referralQualifiedAt: { not: null } },
  });
  const tier = getSyndicateTier(qualifiedCount);
  if (tier.rakeDiscountBps <= 0n) {
    return { effectiveRakeBps: baseRakeBps, discountBps: 0n, tierKey: tier.key };
  }
  const effectiveRakeBps = (baseRakeBps * (10_000n - tier.rakeDiscountBps)) / 10_000n;
  return { effectiveRakeBps, discountBps: tier.rakeDiscountBps, tierKey: tier.key };
}

/**
 * Triggered atomically inside settleMatchInTx on every non-void settled match.
 * Pays each referred player's referrer a lifetime percentage (1.5% - 6.0%) of
 * that friend's wager.
 *
 * Anti-collusion safeguard: if a player plays directly against their own referrer,
 * no commission is awarded for that match.
 */
export async function processReferralMatchCommissionsInTx(
  tx: Tx,
  args: {
    table: Pick<Table, "id" | "hostId" | "opponentId" | "wagerCents" | "gameType">;
    match: Pick<Match, "id">;
  },
): Promise<{ totalCommissionCents: bigint; payouts: number }> {
  const { table, match } = args;
  if (!table.opponentId || table.wagerCents <= 0n) {
    return { totalCommissionCents: 0n, payouts: 0 };
  }

  const players = await tx.user.findMany({
    where: { id: { in: [table.hostId, table.opponentId] } },
    select: { id: true, displayName: true, referredById: true },
    orderBy: { id: "asc" },
  });

  let totalCommissionCents = 0n;
  let payouts = 0;

  for (const player of players) {
    const referrerId = player.referredById;
    if (!referrerId) continue;

    // Anti-collusion: playing directly against your own referrer earns $0 commission.
    const otherPlayerId = player.id === table.hostId ? table.opponentId : table.hostId;
    if (referrerId === otherPlayerId || referrerId === player.id) continue;

    const referrerWallet = await tx.wallet.findUnique({
      where: { userId: referrerId },
      select: { id: true },
    });
    if (!referrerWallet) continue;

    const qualifiedCount = await tx.user.count({
      where: { referredById: referrerId, referralQualifiedAt: { not: null } },
    });
    const tier = getSyndicateTier(qualifiedCount);
    const commissionCents = (table.wagerCents * tier.commissionBps) / 10_000n;
    if (commissionCents < 1n) continue;

    const posted = await postTransaction(tx, {
      type: "REFERRAL_BONUS",
      idempotencyKey: `referral:match:${match.id}:${player.id}`,
      tableId: table.id,
      matchId: match.id,
      postings: [
        { account: "PLATFORM_TREASURY", amountCents: -commissionCents },
        { account: "USER_AVAILABLE", userId: referrerId, amountCents: commissionCents },
      ],
      metadata: {
        kind: "MATCH_COMMISSION",
        referredPlayerId: player.id,
        tierKey: tier.key,
        commissionBps: tier.commissionBps.toString(),
        wagerCents: table.wagerCents.toString(),
      },
    });

    if (!posted.replayed) {
      await tx.referralReward.create({
        data: {
          recipientId: referrerId,
          sourceUserId: player.id,
          kind: "MATCH_COMMISSION",
          amountCents: commissionCents,
          matchId: match.id,
          ledgerTransactionId: posted.transaction.id,
          description: `${formatBpsPercent(tier.commissionBps)} match commission from ${player.displayName}'s ${table.gameType} duel`,
        },
      });
      totalCommissionCents += commissionCents;
      payouts += 1;
    }
  }

  return { totalCommissionCents, payouts };
}

/**
 * One-click claimable Syndicate Milestone Jackpots ($25 / $100 / $350 / $1,000).
 * Serialized per user with SELECT ... FOR UPDATE and idempotent on repeat calls.
 */
export async function claimReferralMilestone(input: { userId: string; milestoneKey: string }) {
  const milestone = getMilestoneDef(input.milestoneKey);
  if (!milestone) {
    throw new AppError("VALIDATION_ERROR", 400, "Unknown milestone key");
  }

  return prisma.$transaction(
    async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "User" WHERE id = ${input.userId}::uuid FOR UPDATE
      `;
      if (locked.length === 0) {
        throw new AppError("NOT_FOUND", 404, "User not found");
      }

      const existing = await tx.referralMilestoneClaim.findUnique({
        where: { userId_milestoneKey: { userId: input.userId, milestoneKey: milestone.key } },
      });
      if (existing) {
        return { claim: existing, replayed: true };
      }

      const qualifiedCount = await tx.user.count({
        where: { referredById: input.userId, referralQualifiedAt: { not: null } },
      });
      if (qualifiedCount < milestone.requiredQualified) {
        throw new AppError(
          "MILESTONE_LOCKED",
          409,
          `Need ${milestone.requiredQualified} qualified referrals to unlock ${milestone.title} (currently ${qualifiedCount})`,
        );
      }

      const posted = await postTransaction(tx, {
        type: "REFERRAL_BONUS",
        idempotencyKey: `referral:milestone:${input.userId}:${milestone.key}`,
        postings: [
          { account: "PLATFORM_TREASURY", amountCents: -milestone.rewardCents },
          { account: "USER_AVAILABLE", userId: input.userId, amountCents: milestone.rewardCents },
        ],
        metadata: {
          kind: "MILESTONE_BONUS",
          milestoneKey: milestone.key,
          qualifiedCount,
        },
      });

      const claim = await tx.referralMilestoneClaim.create({
        data: {
          userId: input.userId,
          milestoneKey: milestone.key,
          qualifiedCountAtClaim: qualifiedCount,
          amountCents: milestone.rewardCents,
          ledgerTransactionId: posted.transaction.id,
        },
      });

      if (!posted.replayed) {
        await tx.referralReward.create({
          data: {
            recipientId: input.userId,
            sourceUserId: null,
            kind: "MILESTONE_BONUS",
            amountCents: milestone.rewardCents,
            milestoneKey: milestone.key,
            ledgerTransactionId: posted.transaction.id,
            description: `Claimed ${milestone.title} milestone jackpot (${milestone.requiredQualified} qualified friends)`,
          },
        });
      }

      return { claim, replayed: false };
    },
    { isolationLevel: "ReadCommitted", timeout: 10_000, maxWait: 10_000 },
  );
}

/** Public Top-10 Syndicate Referrers Leaderboard (privacy-safe: displayName only). */
export async function getReferralLeaderboard(limit = 10) {
  const rows = await prisma.$queryRaw<
    {
      userId: string;
      displayName: string;
      qualifiedCount: bigint;
      totalReferrals: bigint;
      totalEarnedCents: bigint | { toString(): string };
    }[]
  >`
    SELECT
      u.id AS "userId",
      u."displayName" AS "displayName",
      COUNT(DISTINCT r.id) FILTER (WHERE r."referralQualifiedAt" IS NOT NULL) AS "qualifiedCount",
      COUNT(DISTINCT r.id) AS "totalReferrals",
      COALESCE((
        SELECT SUM(rw."amountCents")
          FROM "ReferralReward" rw
         WHERE rw."recipientId" = u.id
           AND rw.kind IN ('QUALIFICATION_BOUNTY', 'MATCH_COMMISSION', 'MILESTONE_BONUS')
      ), 0)::bigint AS "totalEarnedCents"
    FROM "User" u
    JOIN "User" r ON r."referredById" = u.id
    GROUP BY u.id, u."displayName"
    HAVING COUNT(DISTINCT r.id) > 0
    ORDER BY "totalEarnedCents" DESC, "qualifiedCount" DESC, "totalReferrals" DESC
    LIMIT ${limit}
  `;

  return rows.map((row, index) => {
    const qualified = Number(row.qualifiedCount);
    const tier = getSyndicateTier(qualified);
    return {
      rank: index + 1,
      userId: row.userId,
      displayName: row.displayName,
      tierKey: tier.key,
      tierName: tier.name,
      qualifiedCount: qualified,
      totalReferrals: Number(row.totalReferrals),
      totalEarnedCents: BigInt(row.totalEarnedCents.toString()),
    };
  });
}

/** Complete Syndicate Referral Hub payload for an authenticated user. */
export async function getReferralHubData(userId: string) {
  const referralCode = await ensureUserReferralCode(userId);

  const [user, referrals, rewards, milestoneClaims, commissionByFriend, leaderboard] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        displayName: true,
        email: true,
        referralCode: true,
        referredBy: { select: { id: true, displayName: true, referralCode: true } },
        referralQualifiedAt: true,
        wallet: { select: { balanceCents: true, lockedCents: true } },
      },
    }),
    prisma.user.findMany({
      where: { referredById: userId },
      select: {
        id: true,
        displayName: true,
        createdAt: true,
        referralQualifiedAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    prisma.referralReward.findMany({
      where: { recipientId: userId },
      include: {
        sourceUser: { select: { id: true, displayName: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 60,
    }),
    prisma.referralMilestoneClaim.findMany({
      where: { userId },
      orderBy: { claimedAt: "asc" },
    }),
    prisma.referralReward.groupBy({
      by: ["sourceUserId"],
      where: {
        recipientId: userId,
        sourceUserId: { not: null },
        kind: { in: ["QUALIFICATION_BOUNTY", "MATCH_COMMISSION"] },
      },
      _sum: { amountCents: true },
      _count: { _all: true },
    }),
    getReferralLeaderboard(10),
  ]);

  if (!user) throw new AppError("NOT_FOUND", 404, "User not found");

  const qualifiedCount = referrals.filter((r) => r.referralQualifiedAt !== null).length;
  const totalReferrals = referrals.length;
  const pendingCount = totalReferrals - qualifiedCount;
  const tier = getSyndicateTier(qualifiedCount);
  const nextTier = getNextSyndicateTier(qualifiedCount);

  const claimedMap = new Map(milestoneClaims.map((c) => [c.milestoneKey, c] as const));
  const friendEarningsMap = new Map(
    commissionByFriend.map((row) => [
      row.sourceUserId!,
      { earnedCents: row._sum.amountCents ?? 0n, rewardEvents: row._count._all },
    ]),
  );

  // Totals across all rewards ever received by this user (not just top 60)
  const totalsByKind = await prisma.referralReward.groupBy({
    by: ["kind"],
    where: { recipientId: userId },
    _sum: { amountCents: true },
  });
  const sumKind = (kind: string) =>
    totalsByKind.find((r) => r.kind === kind)?._sum.amountCents ?? 0n;

  const bountyEarnedCents = sumKind("QUALIFICATION_BOUNTY");
  const commissionEarnedCents = sumKind("MATCH_COMMISSION");
  const milestoneEarnedCents = sumKind("MILESTONE_BONUS");
  const welcomeBonusEarnedCents = sumKind("WELCOME_BONUS") + sumKind("DEPOSIT_MATCH");
  const totalReferrerEarnedCents = bountyEarnedCents + commissionEarnedCents + milestoneEarnedCents;

  const milestones = REFERRAL_MILESTONES.map((def) => {
    const claim = claimedMap.get(def.key) ?? null;
    const unlocked = qualifiedCount >= def.requiredQualified;
    return {
      key: def.key,
      title: def.title,
      subtitle: def.subtitle,
      requiredQualified: def.requiredQualified,
      rewardCents: def.rewardCents,
      unlocked,
      claimed: claim !== null,
      claimedAt: claim?.claimedAt ?? null,
    };
  });

  const claimableMilestoneCents = milestones
    .filter((m) => m.unlocked && !m.claimed)
    .reduce((sum, m) => sum + m.rewardCents, 0n);

  return {
    user: {
      id: user.id,
      displayName: user.displayName,
      referralCode,
      referredBy: user.referredBy,
      referralQualifiedAt: user.referralQualifiedAt,
      wallet: user.wallet,
    },
    tier: {
      current: tier,
      next: nextTier,
      allTiers: SYNDICATE_TIERS,
      qualifiedToNext: nextTier ? Math.max(0, nextTier.minQualified - qualifiedCount) : 0,
    },
    stats: {
      totalReferrals,
      qualifiedCount,
      pendingCount,
      totalReferrerEarnedCents,
      bountyEarnedCents,
      commissionEarnedCents,
      milestoneEarnedCents,
      welcomeBonusEarnedCents,
      claimableMilestoneCents,
    },
    perks: {
      welcomeBonusCents: WELCOME_BONUS_CENTS,
      depositMatchBps: DEPOSIT_MATCH_BPS,
      depositMatchCapCents: DEPOSIT_MATCH_CAP_CENTS,
      minQualifyingDepositCents: MIN_QUALIFYING_DEPOSIT_CENTS,
    },
    milestones,
    referrals: referrals.map((friend) => {
      const stats = friendEarningsMap.get(friend.id);
      return {
        id: friend.id,
        displayName: friend.displayName,
        joinedAt: friend.createdAt,
        qualifiedAt: friend.referralQualifiedAt,
        earnedForYouCents: stats?.earnedCents ?? 0n,
        rewardEvents: stats?.rewardEvents ?? 0,
      };
    }),
    rewards: rewards.map((r) => ({
      id: r.id,
      kind: r.kind,
      amountCents: r.amountCents,
      description: r.description,
      sourceUser: r.sourceUser,
      createdAt: r.createdAt,
    })),
    leaderboard,
  };
}

/** Admin overview metrics for the Syndicate Referral program. */
export async function getReferralAdminSummary() {
  const [totalReferredUsers, qualifiedReferrals, rewardAgg] = await Promise.all([
    prisma.user.count({ where: { referredById: { not: null } } }),
    prisma.user.count({ where: { referredById: { not: null }, referralQualifiedAt: { not: null } } }),
    prisma.referralReward.aggregate({ _sum: { amountCents: true }, _count: { _all: true } }),
  ]);
  return {
    totalReferredUsers,
    qualifiedReferrals,
    totalReferralBonusesPaidCents: rewardAgg._sum.amountCents ?? 0n,
    totalReferralPayoutCount: rewardAgg._count._all,
  };
}
