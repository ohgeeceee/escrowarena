import { cookies } from "next/headers";
import { z } from "zod";
import { createSession, sessionCookieOptions } from "@/server/auth";
import { verifyTwoFactorLoginChallenge } from "@/server/account-service";
import { errorJson, json, parseJsonBody } from "@/server/http";

export const dynamic = "force-dynamic";

const TwoFactorLoginBody = z.object({
  challengeToken: z.string().trim().min(16, "Missing 2FA verification token"),
  code: z.string().trim().min(6, "Enter your 6-digit authenticator code or backup code").max(32),
});

export async function POST(req: Request) {
  try {
    const body = parseJsonBody(TwoFactorLoginBody, await req.json().catch(() => null));
    const { user, method } = await verifyTwoFactorLoginChallenge({
      challengeToken: body.challengeToken,
      code: body.code,
    });

    const session = await createSession(user.id);
    const cookieStore = await cookies();
    cookieStore.set({ ...sessionCookieOptions(), value: session.token });

    return json({ user, method });
  } catch (error) {
    return errorJson(error);
  }
}
