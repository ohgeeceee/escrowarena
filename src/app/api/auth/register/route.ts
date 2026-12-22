import { cookies } from "next/headers";
import { z } from "zod";
import { prisma } from "@/server/db";
import { createSession, sessionCookieOptions } from "@/server/auth";
import { hashPassword } from "@/server/password";
import { errorJson, json, parseJsonBody } from "@/server/http";
import { applyReferralOnRegistrationInTx, generateUniqueReferralCode } from "@/server/referral-service";
import { REFERRAL_COOKIE_NAME } from "@/lib/referrals";
import { AppError } from "@/lib/errors";

export const dynamic = "force-dynamic";

const RegisterBody = z.object({
  displayName: z.string().trim().min(2, "Display name must be at least 2 characters").max(32),
  email: z.string().trim().email("Enter a valid email address").max(120),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
  referralCode: z.string().trim().max(32).optional(),
});

export async function POST(req: Request) {
  try {
    const body = parseJsonBody(RegisterBody, await req.json().catch(() => null));
    const email = body.email.toLowerCase();

    const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (existing) {
      throw new AppError("EMAIL_TAKEN", 409, "An account with that email already exists");
    }

    const cookieStore = await cookies();
    const explicitCode = body.referralCode?.trim() || null;
    const cookieCode = cookieStore.get(REFERRAL_COOKIE_NAME)?.value?.trim() || null;
    const rawReferralCode = explicitCode ?? cookieCode;

    const passwordHash = await hashPassword(body.password);

    const { user, referral } = await prisma.$transaction(
      async (tx) => {
        const ownReferralCode = await generateUniqueReferralCode(tx, body.displayName);

        const created = await tx.user.create({
          data: {
            email,
            displayName: body.displayName,
            passwordHash,
            role: "USER",
            referralCode: ownReferralCode,
            wallet: {
              create: {
                balanceCents: 0n,
                lockedCents: 0n,
              },
            },
          },
          select: { id: true },
        });

        const referralResult = await applyReferralOnRegistrationInTx(tx, {
          newUserId: created.id,
          rawCode: rawReferralCode,
          // Reject typos only if the user explicitly typed a code in the form; ignore stale cookies silently
          strictCode: Boolean(explicitCode),
        });

        const finalUser = await tx.user.findUniqueOrThrow({
          where: { id: created.id },
          select: {
            id: true,
            email: true,
            displayName: true,
            role: true,
            referralCode: true,
            referredById: true,
            createdAt: true,
            wallet: { select: { balanceCents: true, lockedCents: true } },
          },
        });

        return { user: finalUser, referral: referralResult };
      },
      { isolationLevel: "ReadCommitted", timeout: 10_000, maxWait: 10_000 },
    );

    const session = await createSession(user.id);
    cookieStore.set({ ...sessionCookieOptions(), value: session.token });
    if (cookieCode) {
      cookieStore.delete(REFERRAL_COOKIE_NAME);
    }

    return json({ user, referral }, 201);
  } catch (error) {
    return errorJson(error);
  }
}
