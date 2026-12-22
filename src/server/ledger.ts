import { prisma } from "./db";
import { AppError } from "@/lib/errors";
import type { Prisma } from "@/generated/prisma/client";
import type { Account, TxType } from "@/types/domain";

/**
 * Double-entry ledger primitive.
 *
 * Every money movement in the system is one LedgerTransaction whose entries
 * sum to zero. Wallets are mutated ONLY here, and only with atomic conditional
 * UPDATEs (`WHERE balance >= :amount` for debits), never read-then-write.
 *
 * Chart of accounts (see src/types/domain.ts):
 *   USER_AVAILABLE  -> Wallet.balanceCents
 *   USER_LOCKED     -> Wallet.lockedCents
 *   PLATFORM_RAKE / PLATFORM_TREASURY -> no wallet row, tracked via entries
 *
 * A hold is:  USER_AVAILABLE -w,  USER_LOCKED +w
 * A refund is: USER_LOCKED -w,    USER_AVAILABLE +w
 * A payout is: USER_LOCKED -pot,  USER_AVAILABLE +payout, PLATFORM_RAKE +rake
 */

export type Posting = {
  account: Account;
  userId?: string;
  /** Signed: debit is negative, credit is positive. */
  amountCents: bigint;
};

export type PostInput = {
  type: TxType;
  idempotencyKey: string;
  postings: Posting[];
  tableId?: string;
  matchId?: string;
  metadata?: Prisma.InputJsonValue;
};

export type Tx = Prisma.TransactionClient;

export type PostedTransaction = Prisma.LedgerTransactionGetPayload<{
  include: { entries: true };
}>;

type NormalizedPosting = {
  account: Account;
  userId?: string;
  amountCents: bigint;
};

const isUserAccount = (account: Account): boolean =>
  account === "USER_AVAILABLE" || account === "USER_LOCKED";

function normalizePostings(postings: Posting[]): NormalizedPosting[] {
  if (postings.length < 2) {
    throw new AppError("LEDGER_INVALID", 500, "A transaction needs at least two postings");
  }

  let net = 0n;
  const byKey = new Map<string, NormalizedPosting>();

  for (const posting of postings) {
    if (posting.amountCents === 0n) {
      throw new AppError("LEDGER_INVALID", 500, "Zero-amount postings are not allowed");
    }
    const userAccount = isUserAccount(posting.account);
    if (userAccount && !posting.userId) {
      throw new AppError("LEDGER_INVALID", 500, `${posting.account} posting requires a userId`);
    }
    if (!userAccount && posting.userId) {
      throw new AppError("LEDGER_INVALID", 500, `${posting.account} posting must not carry a userId`);
    }

    net += posting.amountCents;

    // Net multiple postings against the same (user, account).
    const key = `${posting.userId ?? "platform"}:${posting.account}`;
    const existing = byKey.get(key);
    if (existing) existing.amountCents += posting.amountCents;
    else byKey.set(key, { account: posting.account, userId: posting.userId, amountCents: posting.amountCents });
  }

  if (net !== 0n) {
    throw new AppError("LEDGER_UNBALANCED", 500, `Postings must sum to zero, got ${net}`);
  }

  // Deterministic order = consistent wallet row lock order across callers.
  return [...byKey.values()]
    .filter((p) => p.amountCents !== 0n)
    .sort((a, b) => {
      const byUser = (a.userId ?? "").localeCompare(b.userId ?? "");
      return byUser !== 0 ? byUser : a.account.localeCompare(b.account);
    });
}

async function applyToWallet(tx: Tx, posting: NormalizedPosting): Promise<void> {
  const userId = posting.userId!;
  const amount = posting.amountCents;
  const isAvailable = posting.account === "USER_AVAILABLE";

  if (amount < 0n) {
    const debit = -amount;
    // The WHERE clause is the balance check. One statement, no race window.
    const result = isAvailable
      ? await tx.wallet.updateMany({
          where: { userId, balanceCents: { gte: debit } },
          data: { balanceCents: { decrement: debit }, version: { increment: 1 } },
        })
      : await tx.wallet.updateMany({
          where: { userId, lockedCents: { gte: debit } },
          data: { lockedCents: { decrement: debit }, version: { increment: 1 } },
        });

    if (result.count === 0) {
      if (isAvailable) {
        throw new AppError("INSUFFICIENT_FUNDS", 402, "Insufficient available balance");
      }
      throw new AppError("ESCROW_MISMATCH", 409, "Locked balance does not cover this release");
    }
    return;
  }

  const result = isAvailable
    ? await tx.wallet.updateMany({
        where: { userId },
        data: { balanceCents: { increment: amount }, version: { increment: 1 } },
      })
    : await tx.wallet.updateMany({
        where: { userId },
        data: { lockedCents: { increment: amount }, version: { increment: 1 } },
      });

  if (result.count === 0) {
    throw new AppError("WALLET_NOT_FOUND", 404, "User has no wallet");
  }
}

/**
 * Posts one balanced ledger transaction inside the caller's DB transaction.
 *
 * Idempotent on `idempotencyKey`: a second call with the same key returns the
 * original transaction with `replayed: true` and touches nothing.
 */
export async function postTransaction(
  tx: Tx,
  input: PostInput,
): Promise<{ transaction: PostedTransaction; replayed: boolean }> {
  const existing = await tx.ledgerTransaction.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
    include: { entries: true },
  });
  if (existing) return { transaction: existing, replayed: true };

  const normalized = normalizePostings(input.postings);

  for (const posting of normalized) {
    if (isUserAccount(posting.account)) {
      await applyToWallet(tx, posting);
    }
  }

  const userIds = [...new Set(normalized.flatMap((p) => (p.userId ? [p.userId] : [])))];
  const wallets = await tx.wallet.findMany({ where: { userId: { in: userIds } } });
  const walletByUser = new Map(wallets.map((w) => [w.userId, w] as const));

  const entries = normalized.map((posting) => {
    if (!isUserAccount(posting.account)) {
      return {
        account: posting.account,
        userId: null,
        walletId: null,
        amountCents: posting.amountCents,
        balanceAfterCents: null,
      };
    }
    const wallet = walletByUser.get(posting.userId!);
    if (!wallet) throw new AppError("WALLET_NOT_FOUND", 404, "User has no wallet");
    return {
      account: posting.account,
      userId: posting.userId!,
      walletId: wallet.id,
      amountCents: posting.amountCents,
      balanceAfterCents:
        posting.account === "USER_AVAILABLE" ? wallet.balanceCents : wallet.lockedCents,
    };
  });

  const created = await tx.ledgerTransaction.create({
    data: {
      type: input.type,
      idempotencyKey: input.idempotencyKey,
      tableId: input.tableId ?? null,
      matchId: input.matchId ?? null,
      metadata: input.metadata,
      entries: { create: entries },
    },
    include: { entries: true },
  });

  return { transaction: created, replayed: false };
}

/**
 * Convenience wrapper that opens its own READ COMMITTED transaction.
 * Note: two callers racing with the *same* idempotency key both pass the
 * pre-check; the loser trips the unique index and its transaction aborts
 * (P2002). Service-level callers guard with their own replay check first.
 */
export async function postTransactionStandalone(input: PostInput) {
  return prisma.$transaction((tx) => postTransaction(tx, input), {
    isolationLevel: "ReadCommitted",
    timeout: 10_000,
    maxWait: 10_000,
  });
}
