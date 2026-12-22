import "dotenv/config";
import { prisma } from "../src/server/db";
import { getConfig } from "../src/server/config";
import { hashPassword } from "../src/server/password";
import { ensureDefaultPaymentMethods } from "../src/server/wallet-service";
import { ensureUserReferralCode } from "../src/server/referral-service";

const DEMO_USERS = [
  { email: "alice@wager.local", displayName: "Alice", referralCode: "ALICE-VIP" },
  { email: "bob@wager.local", displayName: "Bob", referralCode: "BOB-VIP" },
  { email: "carol@wager.local", displayName: "Carol", referralCode: "CAROL-VIP" },
];

async function main() {
  const { startingBalanceCents } = getConfig();

  // 1. Always ensure default payment methods exist (never overwrites admin edits).
  await ensureDefaultPaymentMethods();
  console.log("Payment methods ready.");

  // 2. Seed/update admin account when ADMIN_EMAIL + ADMIN_PASSWORD are provided.
  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD?.trim();
  const adminName = process.env.ADMIN_NAME?.trim() || "Admin";
  if (adminEmail && adminPassword) {
    const passwordHash = await hashPassword(adminPassword);
    const admin = await prisma.user.upsert({
      where: { email: adminEmail },
      update: { role: "ADMIN", passwordHash, displayName: adminName },
      create: { email: adminEmail, displayName: adminName, role: "ADMIN", passwordHash },
    });
    const adminWallet = await prisma.wallet.findUnique({ where: { userId: admin.id } });
    if (!adminWallet) {
      await prisma.wallet.create({ data: { userId: admin.id, balanceCents: 0n } });
    }
    await ensureUserReferralCode(admin.id);
    console.log(`Admin  ${admin.id}  email=${admin.email} role=ADMIN`);
  }

  // 3. Seed demo users in non-production (or if SEED_DEMO_USERS=1).
  if (process.env.NODE_ENV !== "production" || process.env.SEED_DEMO_USERS === "1") {
    const demoPasswordHash = await hashPassword("demo12345");
    for (const demo of DEMO_USERS) {
      const user = await prisma.user.upsert({
        where: { email: demo.email },
        update: { displayName: demo.displayName },
        create: { ...demo, passwordHash: demoPasswordHash },
      });

      // Only create the wallet if missing — never reset an existing balance.
      const wallet = await prisma.wallet.findUnique({ where: { userId: user.id } });
      if (!wallet) {
        await prisma.wallet.create({
          data: { userId: user.id, balanceCents: startingBalanceCents },
        });
      }
      if (!user.referralCode) {
        await ensureUserReferralCode(user.id);
      }
    }

    const users = await prisma.user.findMany({
      where: { email: { in: DEMO_USERS.map((u) => u.email) } },
      include: { wallet: true },
      orderBy: { displayName: "asc" },
    });

    for (const user of users) {
      console.log(
        `${user.displayName.padEnd(6)} ${user.id}  balance=${user.wallet?.balanceCents ?? 0n}c locked=${user.wallet?.lockedCents ?? 0n}c`,
      );
    }
  }
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
