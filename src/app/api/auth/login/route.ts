import { cookies } from "next/headers";
import { z } from "zod";
import { prisma } from "@/server/db";
import { createSession, sessionCookieOptions } from "@/server/auth";
import { verifyPassword } from "@/server/password";
import { createTwoFactorLoginChallenge } from "@/server/account-service";
import { errorJson, json, parseJsonBody } from "@/server/http";
import { AppError } from "@/lib/errors";

export const dynamic = "force-dynamic";

const LoginBody = z.object({
  email: z.string().trim().email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
});

export async function POST(req: Request) {
  try {
    const body = parseJsonBody(LoginBody, await req.json().catch(() => null));
    const email = body.email.toLowerCase();

    const user = await prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
      select: {
        id: true,
        email: true,
        displayName: true,
        role: true,
        avatarColor: true,
        passwordHash: true,
        twoFactorEnabled: true,
        kycStatus: true,
        createdAt: true,
        wallet: { select: { balanceCents: true, lockedCents: true } },
      },
    });

    const valid = user ? await verifyPassword(body.password, user.passwordHash) : false;
    if (!user || !valid) {
      throw new AppError("INVALID_CREDENTIALS", 401, "Invalid email or password");
    }

    if (user.twoFactorEnabled) {
      const challenge = await createTwoFactorLoginChallenge(user.id);
      return json({
        requiresTwoFactor: true,
        challengeToken: challenge.challengeToken,
        expiresAt: challenge.expiresAt,
        email: user.email,
      });
    }

    const session = await createSession(user.id);
    const cookieStore = await cookies();
    cookieStore.set({ ...sessionCookieOptions(), value: session.token });

    return json({
      requiresTwoFactor: false,
      user: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        role: user.role,
        avatarColor: user.avatarColor,
        twoFactorEnabled: user.twoFactorEnabled,
        kycStatus: user.kycStatus,
        createdAt: user.createdAt,
        wallet: user.wallet,
      },
    });
  } catch (error) {
    return errorJson(error);
  }
}
