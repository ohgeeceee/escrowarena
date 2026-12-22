import { z } from "zod";
import { requireUserId } from "@/server/auth";
import { confirmTwoFactorSetup } from "@/server/account-service";
import { errorJson, json, parseJsonBody } from "@/server/http";

export const dynamic = "force-dynamic";

const VerifyTwoFactorBody = z.object({
  code: z.string().trim().min(6, "Enter the 6-digit code from your authenticator app").max(16),
});

export async function POST(req: Request) {
  try {
    const userId = await requireUserId(req);
    const body = parseJsonBody(VerifyTwoFactorBody, await req.json().catch(() => null));
    const result = await confirmTwoFactorSetup(userId, body.code);
    return json(result);
  } catch (error) {
    return errorJson(error);
  }
}
