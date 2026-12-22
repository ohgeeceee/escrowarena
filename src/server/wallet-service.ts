import { randomUUID } from "node:crypto";
import { prisma } from "./db";
import { postTransaction } from "./ledger";
import { checkInvariants } from "./invariants";
import {
  ensureUserReferralCode,
  getReferralAdminSummary,
  processReferralQualificationOnDepositInTx,
} from "./referral-service";
import { REFERRAL_MILESTONES, getSyndicateTier } from "@/lib/referrals";
import { AppError } from "@/lib/errors";
import { isUuid } from "@/lib/validate";
import type { PaymentRequestStatus, PaymentRequestType, UserRole } from "@/types/domain";

export const DEFAULT_PAYMENT_METHODS = [
  {
    code: "ZELLE",
    label: "Zelle",
    accountHandle: "payments@escrowarena.com",
    instructions:
      "Send funds via Zelle to the handle above and include your account email in the memo. Then enter the confirmation number or sender name below.",
    enabled: true,
    minCents: 500n,
    maxCents: 500000n,
    sortOrder: 1,
  },
  {
    code: "CASHAPP",
    label: "Cash App",
    accountHandle: "$EscrowArena",
    instructions:
      "Send via Cash App to the $Cashtag above and paste your transaction receipt ID or $Cashtag below.",
    enabled: true,
    minCents: 500n,
    maxCents: 500000n,
    sortOrder: 2,
  },
  {
    code: "VENMO",
    label: "Venmo",
    accountHandle: "@EscrowArena",
    instructions:
      "Send via Venmo to the handle above (set to private) and enter your Venmo username or transaction ID below.",
    enabled: true,
    minCents: 500n,
    maxCents: 500000n,
    sortOrder: 3,
  },
  {
    code: "CRYPTO_USDC",
    label: "Crypto (USDC / USDT)",
    accountHandle: "0x0000000000000000000000000000000000000000",
    instructions:
      "Send USDC/USDT (ERC-20 or Base) to the wallet address above, then paste the on-chain transaction hash below.",
    enabled: true,
    minCents: 1000n,
    maxCents: 2500000n,
    sortOrder: 4,
  },
  {
    code: "BANK_TRANSFER",
    label: "Bank Transfer / Wire",
    accountHandle: "Contact support for routing details",
    instructions:
      "Initiate an ACH or wire transfer and submit the bank reference code below for admin verification.",
    enabled: true,
    minCents: 2500n,
    maxCents: 5000000n,
    sortOrder: 5,
  },
] as const;

const GLOBAL_MIN_PAYMENT_CENTS = 100n;
const GLOBAL_MAX_PAYMENT_CENTS = 50_000_000n;

/** Ensures default payment method configs exist without overwriting admin edits. */
export async function ensureDefaultPaymentMethods() {
  for (const method of DEFAULT_PAYMENT_METHODS) {
    await prisma.paymentMethodConfig.upsert({
      where: { code: method.code },
      update: {},
      create: {
        code: method.code,
        label: method.label,
        accountHandle: method.accountHandle,
        instructions: method.instructions,
        enabled: method.enabled,
        minCents: method.minCents,
        maxCents: method.maxCents,
        sortOrder: method.sortOrder,
      },
    });
  }
}

export async function listPaymentMethods(onlyEnabled = true) {
  const existing = await prisma.paymentMethodConfig.count();
  if (existing === 0) {
    await ensureDefaultPaymentMethods();
  }
  return prisma.paymentMethodConfig.findMany({
    where: onlyEnabled ? { enabled: true } : undefined,
    orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
  });
}

function validateText(value: string, field: string, min: number, max: number): string {
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) {
    throw new AppError("VALIDATION_ERROR", 400, `${field} must be ${min}–${max} characters`);
  }
  return trimmed;
}

function validateOptionalText(value: string | undefined | null, field: string, max: number): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > max) {
    throw new AppError("VALIDATION_ERROR", 400, `${field} must be at most ${max} characters`);
  }
  return trimmed;
}

/**
 * User submits a manual deposit payment request.
 * Funds are NOT credited until an admin approves the request.
 */
export async function createDepositRequest(input: {
  userId: string;
  amountCents: bigint;
  method: string;
  reference: string;
  userNote?: string | null;
}) {
  if (!isUuid(input.userId)) throw new AppError("VALIDATION_ERROR", 400, "Invalid userId");
  const methodCode = validateText(input.method, "method", 2, 40).toUpperCase();
  const reference = validateText(input.reference, "reference", 3, 160);
  const userNote = validateOptionalText(input.userNote, "note", 300);

  const methodCfg = await prisma.paymentMethodConfig.findUnique({ where: { code: methodCode } });
  if (!methodCfg || !methodCfg.enabled) {
    throw new AppError("INVALID_PAYMENT_METHOD", 400, "Selected payment method is not available");
  }
  if (input.amountCents < methodCfg.minCents || input.amountCents > methodCfg.maxCents) {
    throw new AppError(
      "AMOUNT_OUT_OF_RANGE",
      400,
      `Amount must be between $${(Number(methodCfg.minCents) / 100).toFixed(2)} and $${(Number(methodCfg.maxCents) / 100).toFixed(2)} for ${methodCfg.label}`,
    );
  }

  const wallet = await prisma.wallet.findUnique({ where: { userId: input.userId } });
  if (!wallet) throw new AppError("WALLET_NOT_FOUND", 404, "User has no wallet");

  const request = await prisma.paymentRequest.create({
    data: {
      userId: input.userId,
      type: "DEPOSIT",
      status: "PENDING",
      amountCents: input.amountCents,
      method: methodCfg.code,
      reference,
      userNote,
    },
  });

  return request;
}

/**
 * User submits a withdrawal request.
 * Immediately debits USER_AVAILABLE -> PLATFORM_TREASURY atomically so the
 * user cannot wager funds queued for payout, while keeping Wallet.lockedCents
 * strictly equal to HELD game escrows.
 */
export async function createWithdrawalRequest(input: {
  userId: string;
  amountCents: bigint;
  method: string;
  reference: string;
  userNote?: string | null;
}) {
  if (!isUuid(input.userId)) throw new AppError("VALIDATION_ERROR", 400, "Invalid userId");
  const methodCode = validateText(input.method, "method", 2, 40).toUpperCase();
  const reference = validateText(input.reference, "payout destination", 3, 160);
  const userNote = validateOptionalText(input.userNote, "note", 300);

  if (input.amountCents < GLOBAL_MIN_PAYMENT_CENTS || input.amountCents > GLOBAL_MAX_PAYMENT_CENTS) {
    throw new AppError("AMOUNT_OUT_OF_RANGE", 400, "Withdrawal amount must be at least $1.00");
  }

  return prisma.$transaction(
    async (tx) => {
      const requestId = randomUUID();
      const created = await tx.paymentRequest.create({
        data: {
          id: requestId,
          userId: input.userId,
          type: "WITHDRAWAL",
          status: "PENDING",
          amountCents: input.amountCents,
          method: methodCode,
          reference,
          userNote,
        },
      });

      const posted = await postTransaction(tx, {
        type: "WITHDRAWAL",
        idempotencyKey: `withdrawal:request:${requestId}`,
        postings: [
          { account: "USER_AVAILABLE", userId: input.userId, amountCents: -input.amountCents },
          { account: "PLATFORM_TREASURY", amountCents: input.amountCents },
        ],
        metadata: {
          paymentRequestId: requestId,
          method: methodCode,
          destination: reference,
          userNote,
        },
      });

      return tx.paymentRequest.update({
        where: { id: created.id },
        data: { ledgerTransactionId: posted.transaction.id },
      });
    },
    { isolationLevel: "ReadCommitted", timeout: 10_000, maxWait: 10_000 },
  );
}

/**
 * User cancels their own PENDING withdrawal request; atomically refunds full
 * amount from PLATFORM_TREASURY -> USER_AVAILABLE.
 */
export async function cancelWithdrawalRequest(input: { requestId: string; userId: string }) {
  if (!isUuid(input.requestId)) throw new AppError("VALIDATION_ERROR", 400, "Invalid request id");

  return prisma.$transaction(
    async (tx) => {
      const rows = await tx.$queryRaw<
        {
          id: string;
          userId: string;
          type: PaymentRequestType;
          status: PaymentRequestStatus;
          amountCents: bigint;
          method: string;
        }[]
      >`
        SELECT id, "userId", type, status, "amountCents", method
          FROM "PaymentRequest"
         WHERE id = ${input.requestId}::uuid
         FOR UPDATE
      `;
      const row = rows[0];
      if (!row) throw new AppError("NOT_FOUND", 404, "Payment request not found");
      if (row.userId !== input.userId) {
        throw new AppError("FORBIDDEN", 403, "You can only cancel your own requests");
      }
      if (row.type !== "WITHDRAWAL") {
        throw new AppError("INVALID_STATE", 409, "Only pending withdrawals can be cancelled here");
      }
      if (row.status === "CANCELLED") {
        const existing = await tx.paymentRequest.findUniqueOrThrow({ where: { id: row.id } });
        return { request: existing, replayed: true };
      }
      if (row.status !== "PENDING") {
        throw new AppError("INVALID_STATE", 409, `Request is already ${row.status.toLowerCase()}`);
      }

      const refund = await postTransaction(tx, {
        type: "REFUND",
        idempotencyKey: `withdrawal:refund:${row.id}`,
        postings: [
          { account: "PLATFORM_TREASURY", amountCents: -row.amountCents },
          { account: "USER_AVAILABLE", userId: row.userId, amountCents: row.amountCents },
        ],
        metadata: {
          paymentRequestId: row.id,
          reason: "USER_CANCELLED_WITHDRAWAL",
        },
      });

      const updated = await tx.paymentRequest.update({
        where: { id: row.id },
        data: {
          status: "CANCELLED",
          refundTransactionId: refund.transaction.id,
        },
      });

      return { request: updated, replayed: false };
    },
    { isolationLevel: "ReadCommitted", timeout: 10_000, maxWait: 10_000 },
  );
}

/**
 * Admin approves a PENDING payment request:
 *  - DEPOSIT: atomically posts DEPOSIT (PLATFORM_TREASURY -> USER_AVAILABLE)
 *  - WITHDRAWAL: marks as APPROVED / paid (funds were already debited on request)
 */
export async function approvePaymentRequest(input: {
  requestId: string;
  adminId: string;
  adminNote?: string | null;
  payoutReference?: string | null;
}) {
  if (!isUuid(input.requestId)) throw new AppError("VALIDATION_ERROR", 400, "Invalid request id");
  const adminNote = validateOptionalText(input.adminNote, "admin note", 300);
  const payoutReference = validateOptionalText(input.payoutReference, "payout reference", 160);

  return prisma.$transaction(
    async (tx) => {
      const rows = await tx.$queryRaw<
        {
          id: string;
          userId: string;
          type: PaymentRequestType;
          status: PaymentRequestStatus;
          amountCents: bigint;
          method: string;
          reference: string;
        }[]
      >`
        SELECT id, "userId", type, status, "amountCents", method, reference
          FROM "PaymentRequest"
         WHERE id = ${input.requestId}::uuid
         FOR UPDATE
      `;
      const row = rows[0];
      if (!row) throw new AppError("NOT_FOUND", 404, "Payment request not found");

      if (row.status === "APPROVED") {
        const existing = await tx.paymentRequest.findUniqueOrThrow({ where: { id: row.id } });
        return { request: existing, replayed: true };
      }
      if (row.status !== "PENDING") {
        throw new AppError("INVALID_STATE", 409, `Cannot approve a ${row.status.toLowerCase()} request`);
      }

      let ledgerTransactionId: string | undefined;
      let referralOutcome: {
        qualified: boolean;
        depositMatchCents: bigint;
        referrerBountyCents: bigint;
        referrerId: string | null;
      } | null = null;
      const now = new Date();
      if (row.type === "DEPOSIT") {
        const posted = await postTransaction(tx, {
          type: "DEPOSIT",
          idempotencyKey: `deposit:approve:${row.id}`,
          postings: [
            { account: "PLATFORM_TREASURY", amountCents: -row.amountCents },
            { account: "USER_AVAILABLE", userId: row.userId, amountCents: row.amountCents },
          ],
          metadata: {
            paymentRequestId: row.id,
            method: row.method,
            reference: row.reference,
            approvedBy: input.adminId,
            adminNote,
          },
        });
        ledgerTransactionId = posted.transaction.id;

        referralOutcome = await processReferralQualificationOnDepositInTx(tx, {
          userId: row.userId,
          depositCents: row.amountCents,
          paymentRequestId: row.id,
          now,
        });
      }

      const updated = await tx.paymentRequest.update({
        where: { id: row.id },
        data: {
          status: "APPROVED",
          reviewedById: input.adminId,
          reviewedAt: now,
          adminNote,
          payoutReference: row.type === "WITHDRAWAL" ? payoutReference : null,
          ...(ledgerTransactionId ? { ledgerTransactionId } : {}),
        },
      });

      return { request: updated, replayed: false, referral: referralOutcome };
    },
    { isolationLevel: "ReadCommitted", timeout: 10_000, maxWait: 10_000 },
  );
}

/**
 * Admin rejects a PENDING payment request:
 *  - DEPOSIT: marks REJECTED, no money moves.
 *  - WITHDRAWAL: marks REJECTED and atomically refunds PLATFORM_TREASURY -> USER_AVAILABLE.
 */
export async function rejectPaymentRequest(input: {
  requestId: string;
  adminId: string;
  adminNote?: string | null;
}) {
  if (!isUuid(input.requestId)) throw new AppError("VALIDATION_ERROR", 400, "Invalid request id");
  const adminNote = validateOptionalText(input.adminNote, "admin note", 300);

  return prisma.$transaction(
    async (tx) => {
      const rows = await tx.$queryRaw<
        {
          id: string;
          userId: string;
          type: PaymentRequestType;
          status: PaymentRequestStatus;
          amountCents: bigint;
          method: string;
        }[]
      >`
        SELECT id, "userId", type, status, "amountCents", method
          FROM "PaymentRequest"
         WHERE id = ${input.requestId}::uuid
         FOR UPDATE
      `;
      const row = rows[0];
      if (!row) throw new AppError("NOT_FOUND", 404, "Payment request not found");

      if (row.status === "REJECTED") {
        const existing = await tx.paymentRequest.findUniqueOrThrow({ where: { id: row.id } });
        return { request: existing, replayed: true };
      }
      if (row.status !== "PENDING") {
        throw new AppError("INVALID_STATE", 409, `Cannot reject a ${row.status.toLowerCase()} request`);
      }

      let refundTransactionId: string | undefined;
      if (row.type === "WITHDRAWAL") {
        const refund = await postTransaction(tx, {
          type: "REFUND",
          idempotencyKey: `withdrawal:refund:${row.id}`,
          postings: [
            { account: "PLATFORM_TREASURY", amountCents: -row.amountCents },
            { account: "USER_AVAILABLE", userId: row.userId, amountCents: row.amountCents },
          ],
          metadata: {
            paymentRequestId: row.id,
            rejectedBy: input.adminId,
            adminNote,
          },
        });
        refundTransactionId = refund.transaction.id;
      }

      const updated = await tx.paymentRequest.update({
        where: { id: row.id },
        data: {
          status: "REJECTED",
          reviewedById: input.adminId,
          reviewedAt: new Date(),
          adminNote,
          ...(refundTransactionId ? { refundTransactionId } : {}),
        },
      });

      return { request: updated, replayed: false };
    },
    { isolationLevel: "ReadCommitted", timeout: 10_000, maxWait: 10_000 },
  );
}

/** Admin manual credit or debit adjustment on a user's wallet (double-entry ADJUSTMENT). */
export async function adminAdjustWallet(input: {
  targetUserId: string;
  adminId: string;
  amountCents: bigint;
  reason: string;
}) {
  if (!isUuid(input.targetUserId)) throw new AppError("VALIDATION_ERROR", 400, "Invalid userId");
  if (input.amountCents === 0n) {
    throw new AppError("VALIDATION_ERROR", 400, "Adjustment amount cannot be zero");
  }
  const abs = input.amountCents < 0n ? -input.amountCents : input.amountCents;
  if (abs > GLOBAL_MAX_PAYMENT_CENTS) {
    throw new AppError("AMOUNT_OUT_OF_RANGE", 400, "Adjustment exceeds maximum limit");
  }
  const reason = validateText(input.reason, "reason", 3, 240);

  return prisma.$transaction(
    async (tx) => {
      const wallet = await tx.wallet.findUnique({ where: { userId: input.targetUserId } });
      if (!wallet) throw new AppError("WALLET_NOT_FOUND", 404, "Target user has no wallet");

      const posted = await postTransaction(tx, {
        type: "ADJUSTMENT",
        idempotencyKey: `admin:adjust:${randomUUID()}`,
        postings: [
          { account: "USER_AVAILABLE", userId: input.targetUserId, amountCents: input.amountCents },
          { account: "PLATFORM_TREASURY", amountCents: -input.amountCents },
        ],
        metadata: {
          adjustedBy: input.adminId,
          reason,
        },
      });

      const updatedWallet = await tx.wallet.findUniqueOrThrow({ where: { userId: input.targetUserId } });
      return { transaction: posted.transaction, wallet: updatedWallet };
    },
    { isolationLevel: "ReadCommitted", timeout: 10_000, maxWait: 10_000 },
  );
}

export async function updatePaymentMethodConfig(input: {
  id: string;
  label: string;
  accountHandle: string;
  instructions: string;
  enabled: boolean;
  minCents: bigint;
  maxCents: bigint;
}) {
  if (!isUuid(input.id)) throw new AppError("VALIDATION_ERROR", 400, "Invalid payment method id");
  const label = validateText(input.label, "label", 2, 60);
  const accountHandle = validateText(input.accountHandle, "account handle", 2, 160);
  const instructions = validateText(input.instructions, "instructions", 4, 500);
  if (input.minCents < GLOBAL_MIN_PAYMENT_CENTS || input.maxCents < input.minCents || input.maxCents > GLOBAL_MAX_PAYMENT_CENTS) {
    throw new AppError("VALIDATION_ERROR", 400, "Invalid min/max bounds");
  }

  return prisma.paymentMethodConfig.update({
    where: { id: input.id },
    data: {
      label,
      accountHandle,
      instructions,
      enabled: input.enabled,
      minCents: input.minCents,
      maxCents: input.maxCents,
    },
  });
}

export async function updateUserRole(input: {
  targetUserId: string;
  adminId: string;
  role: UserRole;
}) {
  if (!isUuid(input.targetUserId)) throw new AppError("VALIDATION_ERROR", 400, "Invalid userId");
  if (input.targetUserId === input.adminId && input.role !== "ADMIN") {
    throw new AppError("FORBIDDEN", 400, "You cannot remove your own admin role");
  }
  return prisma.user.update({
    where: { id: input.targetUserId },
    data: { role: input.role },
    select: { id: true, email: true, displayName: true, role: true },
  });
}

export async function getUserDashboardData(userId: string) {
  const referralCode = await ensureUserReferralCode(userId);
  const [
    user,
    paymentMethods,
    paymentRequests,
    ledgerEntries,
    tables,
    totalReferrals,
    qualifiedReferrals,
    referralEarnedAgg,
    claimedMilestones,
  ] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        displayName: true,
        role: true,
        avatarColor: true,
        twoFactorEnabled: true,
        kycStatus: true,
        kycVerifiedAt: true,
        referralCode: true,
        createdAt: true,
        wallet: { select: { id: true, balanceCents: true, lockedCents: true } },
      },
    }),
    listPaymentMethods(true),
    prisma.paymentRequest.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    prisma.ledgerEntry.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: {
        transaction: {
          select: { id: true, type: true, idempotencyKey: true, tableId: true, matchId: true, metadata: true },
        },
      },
    }),
    prisma.table.findMany({
      where: { OR: [{ hostId: userId }, { opponentId: userId }] },
      orderBy: { createdAt: "desc" },
      take: 25,
      include: {
        host: { select: { id: true, displayName: true } },
        opponent: { select: { id: true, displayName: true } },
        match: {
          select: {
            id: true,
            hostScore: true,
            opponentScore: true,
            potCents: true,
            rakeCents: true,
            winnerId: true,
            endReason: true,
            settledAt: true,
            voidedAt: true,
          },
        },
      },
    }),
    prisma.user.count({ where: { referredById: userId } }),
    prisma.user.count({ where: { referredById: userId, referralQualifiedAt: { not: null } } }),
    prisma.referralReward.aggregate({
      where: {
        recipientId: userId,
        kind: { in: ["QUALIFICATION_BOUNTY", "MATCH_COMMISSION", "MILESTONE_BONUS"] },
      },
      _sum: { amountCents: true },
    }),
    prisma.referralMilestoneClaim.findMany({
      where: { userId },
      select: { milestoneKey: true },
    }),
  ]);

  if (!user) throw new AppError("NOT_FOUND", 404, "User not found");

  const pendingDepositsCents = paymentRequests
    .filter((r) => r.type === "DEPOSIT" && r.status === "PENDING")
    .reduce((sum, r) => sum + r.amountCents, 0n);
  const pendingWithdrawalsCents = paymentRequests
    .filter((r) => r.type === "WITHDRAWAL" && r.status === "PENDING")
    .reduce((sum, r) => sum + r.amountCents, 0n);

  const claimedSet = new Set(claimedMilestones.map((m) => m.milestoneKey));
  const claimableMilestoneCents = REFERRAL_MILESTONES.filter(
    (m) => qualifiedReferrals >= m.requiredQualified && !claimedSet.has(m.key),
  ).reduce((sum, m) => sum + m.rewardCents, 0n);
  const tier = getSyndicateTier(qualifiedReferrals);

  return {
    user,
    stats: {
      pendingDepositsCents,
      pendingWithdrawalsCents,
    },
    referral: {
      code: referralCode,
      tierKey: tier.key,
      tierName: tier.name,
      bountyCents: tier.bountyCents,
      commissionBps: tier.commissionBps,
      totalReferrals,
      qualifiedReferrals,
      totalEarnedCents: referralEarnedAgg._sum.amountCents ?? 0n,
      claimableMilestoneCents,
    },
    paymentMethods,
    paymentRequests,
    ledgerEntries,
    tables,
  };
}

export async function getAdminOverviewData() {
  const [
    users,
    paymentRequests,
    paymentMethods,
    recentTransactions,
    rakeAgg,
    treasuryAgg,
    invariants,
    referralSummary,
    supportTickets,
    kycSubmissions,
  ] = await Promise.all([
      prisma.user.findMany({
        select: {
          id: true,
          email: true,
          displayName: true,
          role: true,
          twoFactorEnabled: true,
          kycStatus: true,
          kycVerifiedAt: true,
          createdAt: true,
          wallet: { select: { balanceCents: true, lockedCents: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 200,
      }),
      prisma.paymentRequest.findMany({
        orderBy: [{ status: "asc" }, { createdAt: "desc" }],
        take: 200,
        include: {
          user: { select: { id: true, displayName: true, email: true } },
          reviewedBy: { select: { id: true, displayName: true, email: true } },
        },
      }),
      listPaymentMethods(false),
      prisma.ledgerTransaction.findMany({
        orderBy: { createdAt: "desc" },
        take: 60,
        include: {
          entries: {
            include: { user: { select: { id: true, displayName: true, email: true } } },
          },
        },
      }),
      prisma.ledgerEntry.aggregate({
        where: { account: "PLATFORM_RAKE" },
        _sum: { amountCents: true },
      }),
      prisma.ledgerEntry.aggregate({
        where: { account: "PLATFORM_TREASURY" },
        _sum: { amountCents: true },
      }),
      checkInvariants(),
      getReferralAdminSummary(),
      prisma.supportTicket.findMany({
        orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
        take: 100,
        include: {
          user: { select: { id: true, displayName: true, email: true } },
          messages: { orderBy: { createdAt: "asc" } },
        },
      }),
      prisma.kycSubmission.findMany({
        orderBy: [{ status: "asc" }, { createdAt: "desc" }],
        take: 100,
        include: {
          user: { select: { id: true, displayName: true, email: true, kycStatus: true } },
          reviewedBy: { select: { id: true, displayName: true, email: true } },
        },
      }),
    ]);

  const totalAvailableCents = users.reduce((sum, u) => sum + (u.wallet?.balanceCents ?? 0n), 0n);
  const totalLockedCents = users.reduce((sum, u) => sum + (u.wallet?.lockedCents ?? 0n), 0n);
  const pendingDeposits = paymentRequests.filter((r) => r.type === "DEPOSIT" && r.status === "PENDING");
  const pendingWithdrawals = paymentRequests.filter((r) => r.type === "WITHDRAWAL" && r.status === "PENDING");
  const openSupportCount = supportTickets.filter((t) => t.status !== "RESOLVED").length;
  const pendingKycCount = kycSubmissions.filter((k) => k.status === "PENDING").length;

  return {
    summary: {
      userCount: users.length,
      totalAvailableCents,
      totalLockedCents,
      platformRakeCents: rakeAgg._sum.amountCents ?? 0n,
      platformTreasuryCents: treasuryAgg._sum.amountCents ?? 0n,
      pendingDepositCount: pendingDeposits.length,
      pendingDepositCents: pendingDeposits.reduce((s, r) => s + r.amountCents, 0n),
      pendingWithdrawalCount: pendingWithdrawals.length,
      pendingWithdrawalCents: pendingWithdrawals.reduce((s, r) => s + r.amountCents, 0n),
      openSupportCount,
      pendingKycCount,
      invariantsOk: invariants.length === 0,
      invariantViolations: invariants,
      ...referralSummary,
    },
    users,
    paymentRequests,
    paymentMethods,
    recentTransactions,
    supportTickets,
    kycSubmissions,
  };
}
