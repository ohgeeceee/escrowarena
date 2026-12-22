import { z } from "zod";
import { requireUserId } from "@/server/auth";
import { disableTwoFactor } from "@/server/account-service";
import { errorJson, json, parseJsonBody } from "@/server/http";

export const dynamic = "force-dynamic";

const DisableTwoFactorBody = z.object({
  password: z.string().min(1, "Current password is required").max(128),
  code: z.string().trim().min(6, "Enter your 6-digit authenticator code or backup code").max(32),
});

export async function POST(req: Request) {
  try {
    const userId = await requireUserId(req);
    const body = parseJsonBody(DisableTwoFactorBody, await req.json().catch(() => null));
    const result = await disableTwoFactor({
      userId,
      password: body.password,
      code: body.code,
    });
    return json(result);
  } catch (error) {
    return errorJson(error);
  }
}
