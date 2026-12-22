import { randomUUID } from "node:crypto";
import { prisma } from "@/server/db";

/** Wipes every table. Tests run in a single worker, so this is safe. */
export async function resetDb(): Promise<void> {
  await prisma.$executeRawUnsafe(
    `TRUNCATE TABLE "KycSubmission", "TwoFactorChallenge", "TwoFactorBackupCode", "PasswordResetToken", "SupportMessage", "SupportTicket", "ReferralMilestoneClaim", "ReferralReward", "ChatMessage", "PaymentRequest", "Session", "PaymentMethodConfig", "TableEvent", "LedgerEntry", "LedgerTransaction", "Escrow", "Round", "Match", "Table", "Wallet", "User" RESTART IDENTITY CASCADE`,
  );
}

export type TestUser = { id: string; name: string };

export async function makeUser(name: string, balanceCents = 10_000n): Promise<TestUser> {
  const id = randomUUID();
  await prisma.user.create({
    data: {
      id,
      email: `${name}-${id.slice(0, 8)}@test.local`,
      displayName: name,
      wallet: { create: { balanceCents } },
    },
  });
  return { id, name };
}

export async function walletOf(userId: string) {
  const wallet = await prisma.wallet.findUniqueOrThrow({ where: { userId } });
  return { balanceCents: wallet.balanceCents, lockedCents: wallet.lockedCents };
}
