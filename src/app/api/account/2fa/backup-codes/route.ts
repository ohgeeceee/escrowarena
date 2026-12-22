import { z } from "zod";
import { requireUserId } from "@/server/auth";
import { regenerateBackupCodes } from "@/server/account-service";
import { errorJson, json, parseJsonBody } from "@/server/http";

export const dynamic = "force-dynamic";

const RegenerateBackupBody = z.object({
  password: z.string().min(1, "Current password is required").max(128),
  code: z.string().trim().min(6, "Enter the 6-digit code from your authenticator app").max(16),
});

export async function POST(req: Request) {
  try {
    const userId = await requireUserId(req);
    const body = parseJsonBody(RegenerateBackupBody, await req.json().catch(() => null));
    const result = await regenerateBackupCodes({
      userId,
      password: body.password,
      code: body.code,
    });
    return json(result);
  } catch (error) {
    return errorJson(error);
  }
}
