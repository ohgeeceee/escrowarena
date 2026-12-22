import { z } from "zod";
import { getTokenFromRequest, requireUserId } from "@/server/auth";
import { changeAccountPassword } from "@/server/account-service";
import { errorJson, json, parseJsonBody } from "@/server/http";

export const dynamic = "force-dynamic";

const ChangePasswordBody = z.object({
  currentPassword: z.string().min(1, "Current password is required").max(128),
  newPassword: z.string().min(8, "New password must be at least 8 characters").max(128),
});

export async function POST(req: Request) {
  try {
    const userId = await requireUserId(req);
    const body = parseJsonBody(ChangePasswordBody, await req.json().catch(() => null));
    const keepSessionToken = getTokenFromRequest(req);
    const result = await changeAccountPassword({
      userId,
      currentPassword: body.currentPassword,
      newPassword: body.newPassword,
      keepSessionToken,
    });
    return json(result);
  } catch (error) {
    return errorJson(error);
  }
}
