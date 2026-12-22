import { randomUUID } from "node:crypto";
import { prisma } from "./db";
import { postTransaction } from "./ledger";
import { CHAT_EVENTS_CHANNEL } from "./channels";
import { sanitizeChatBody } from "./chat-service";
import { AppError } from "@/lib/errors";
import { isUuid } from "@/lib/validate";

const CHAT_RAIN_WINDOW_MS = 24 * 60 * 60 * 1000;
const MIN_RAIN_PER_USER_CENTS = 50n; // $0.50

function normalizePromoCode(raw: string): string {
  const normalized = raw.trim().toUpperCase();
  if (normalized.length < 2 || normalized.length > 64) {
    throw new AppError("VALIDATION_ERROR", 400, "Promo code must be 2–64 characters");
  }
  return normalized;
}

/**
 * Creates a new Promo Drop code.
 */
export async function createPromoDrop(input: {
  code: string;
  amountCents: bigint;
  maxClaims?: number;
  expiresAt?: Date | null;
}) {
  const code = normalizePromoCode(input.code);
  if (input.amountCents <= 0n) {
    throw new AppError("VALIDATION_ERROR", 400, "Promo amount must be greater than zero");
  }

  const maxClaims = input.maxClaims ?? 25;
  if (!Number.isInteger(maxClaims) || maxClaims < 1) {
    throw new AppError("VALIDATION_ERROR", 400, "maxClaims must be a positive integer");
  }

  try {
    return await prisma.promoCode.create({
      data: {
        code,
        amountCents: input.amountCents,
        maxClaims,
        expiresAt: input.expiresAt ?? null,
      },
    });
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: string }).code === "P2002"
    ) {
      throw new AppError("PROMO_CODE_EXISTS", 409, `Promo code "${code}" already exists`);
    }
    throw error;
  }
}

/**
 * Atomically claims a Promo Drop code for a user, crediting USER_AVAILABLE
 * from PLATFORM_TREASURY via the double-entry ledger.
 */
export async function claimPromoDrop(input: { userId: string; code: string }) {
  if (!isUuid(input.userId)) {
    throw new AppError("VALIDATION_ERROR", 400, "Invalid userId");
  }
  const code = normalizePromoCode(input.code);

  return prisma.$transaction(
    async (tx) => {
      const rows = await tx.$queryRaw<
        {
          id: string;
          code: string;
          amountCents: bigint;
          maxClaims: number;
          claimsCount: number;
          active: boolean;
          expiresAt: Date | null;
        }[]
      >`
        SELECT id, code, "amountCents", "maxClaims", "claimsCount", active, "expiresAt"
          FROM "PromoCode"
         WHERE code = ${code}
         FOR UPDATE
      `;

      const promo = rows[0];
      if (!promo) {
        throw new AppError("PROMO_NOT_FOUND", 404, "Promo code not found");
      }
      if (!promo.active) {
        throw new AppError("PROMO_INACTIVE", 400, "This promo code is no longer active");
      }
      if (promo.expiresAt && promo.expiresAt.getTime() <= Date.now()) {
        throw new AppError("PROMO_EXPIRED", 400, "This promo code has expired");
      }
      if (promo.claimsCount >= promo.maxClaims) {
        throw new AppError("PROMO_EXHAUSTED", 409, "This promo code has reached its maximum claims");
      }

      const existingClaim = await tx.promoClaim.findUnique({
        where: {
          promoCodeId_userId: {
            promoCodeId: promo.id,
            userId: input.userId,
          },
        },
      });
      if (existingClaim) {
        throw new AppError("PROMO_ALREADY_CLAIMED", 409, "You have already claimed this promo code");
      }

      const posted = await postTransaction(tx, {
        type: "ADJUSTMENT",
        idempotencyKey: `promo:claim:${promo.id}:${input.userId}`,
        postings: [
          { account: "PLATFORM_TREASURY", amountCents: -promo.amountCents },
          { account: "USER_AVAILABLE", userId: input.userId, amountCents: promo.amountCents },
        ],
        metadata: { promoCode: promo.code },
      });

      await tx.promoCode.update({
        where: { id: promo.id },
        data: { claimsCount: { increment: 1 } },
      });

      const claim = await tx.promoClaim.create({
        data: {
          promoCodeId: promo.id,
          userId: input.userId,
          amountCents: promo.amountCents,
          ledgerTransactionId: posted.transaction.id,
        },
      });

      return {
        claim,
        code: promo.code,
        amountCents: promo.amountCents,
        ledgerTransactionId: posted.transaction.id,
      };
    },
    { isolationLevel: "ReadCommitted", timeout: 10_000, maxWait: 10_000 },
  );
}

/**
 * Distributes Chat Rain from senderId's USER_AVAILABLE balance to up to
 * `maxRecipients` distinct users who posted in ChatMessage within the last 24h,
 * and announces the rain in the GLOBAL chat room.
 */
export async function sendChatRain(input: {
  senderId: string;
  totalCents: bigint;
  maxRecipients?: number;
}) {
  if (!isUuid(input.senderId)) {
    throw new AppError("VALIDATION_ERROR", 400, "Invalid senderId");
  }
  if (input.totalCents <= 0n) {
    throw new AppError("VALIDATION_ERROR", 400, "Rain amount must be greater than zero");
  }

  const maxRecipients = input.maxRecipients ?? 5;
  if (!Number.isInteger(maxRecipients) || maxRecipients < 1 || maxRecipients > 20) {
    throw new AppError("VALIDATION_ERROR", 400, "maxRecipients must be between 1 and 20");
  }

  const since = new Date(Date.now() - CHAT_RAIN_WINDOW_MS);

  return prisma.$transaction(
    async (tx) => {
      const recentAuthors = await tx.chatMessage.findMany({
        where: {
          deletedAt: null,
          createdAt: { gte: since },
          userId: { not: input.senderId },
          user: { wallet: { isNot: null } },
        },
        distinct: ["userId"],
        orderBy: { createdAt: "desc" },
        take: maxRecipients,
        select: {
          userId: true,
          user: { select: { id: true, displayName: true } },
        },
      });

      if (recentAuthors.length === 0) {
        throw new AppError(
          "NO_CHAT_RECIPIENTS",
          400,
          "No active chatters in the last 24 hours to receive rain",
        );
      }

      const recipientCount = BigInt(recentAuthors.length);
      const perUserCents = input.totalCents / recipientCount;
      if (perUserCents < MIN_RAIN_PER_USER_CENTS) {
        throw new AppError(
          "RAIN_AMOUNT_TOO_SMALL",
          400,
          `Chat rain must be at least $0.50 per recipient (${recentAuthors.length} recipients)`,
        );
      }

      const totalPostedCents = perUserCents * recipientCount;

      const posted = await postTransaction(tx, {
        type: "ADJUSTMENT",
        idempotencyKey: `chat:rain:${randomUUID()}`,
        postings: [
          {
            account: "USER_AVAILABLE",
            userId: input.senderId,
            amountCents: -totalPostedCents,
          },
          ...recentAuthors.map((recipient) => ({
            account: "USER_AVAILABLE" as const,
            userId: recipient.userId,
            amountCents: perUserCents,
          })),
        ],
        metadata: {
          kind: "CHAT_RAIN",
          senderId: input.senderId,
          recipientIds: recentAuthors.map((r) => r.userId),
          perUserCents: perUserCents.toString(),
          totalPostedCents: totalPostedCents.toString(),
        },
      });

      const sender = await tx.user.findUnique({
        where: { id: input.senderId },
        select: { displayName: true },
      });
      const senderName = sender?.displayName ?? "Someone";
      const totalDollars = (Number(totalPostedCents) / 100).toFixed(2);
      const perDollars = (Number(perUserCents) / 100).toFixed(2);
      const plural = recentAuthors.length === 1 ? "" : "s";
      const announcement = sanitizeChatBody(
        `🌧️ ${senderName} just rained $${totalDollars} ($${perDollars} each) on ${recentAuthors.length} active chatter${plural}!`,
      );

      const chatMessage = await tx.chatMessage.create({
        data: {
          roomKey: "global",
          tableId: null,
          userId: input.senderId,
          body: announcement,
        },
      });

      await tx.$executeRaw`SELECT pg_notify(${CHAT_EVENTS_CHANNEL}, ${`msg:global:${chatMessage.id.toString()}`})`;

      return {
        transactionId: posted.transaction.id,
        totalPostedCents,
        perUserCents,
        recipientCount: recentAuthors.length,
        recipients: recentAuthors.map((r) => ({
          id: r.userId,
          displayName: r.user.displayName,
        })),
        messageId: chatMessage.id.toString(),
      };
    },
    { isolationLevel: "ReadCommitted", timeout: 10_000, maxWait: 10_000 },
  );
}
