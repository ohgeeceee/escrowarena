import { z } from "zod";
import { inspectPasswordResetToken, resetPasswordWithToken } from "@/server/account-service";
import { errorJson, json, parseJsonBody } from "@/server/http";

export const dynamic = "force-dynamic";

const ResetPasswordBody = z.object({
  token: z.string().trim().min(16, "Invalid reset token"),
  newPassword: z.string().min(8, "Password must be at least 8 characters").max(128),
});

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const token = url.searchParams.get("token") ?? "";
    const status = await inspectPasswordResetToken(token);
    return json(status);
  } catch (error) {
    return errorJson(error);
  }
}

export async function POST(req: Request) {
  try {
    const body = parseJsonBody(ResetPasswordBody, await req.json().catch(() => null));
    const result = await resetPasswordWithToken({
      token: body.token,
      newPassword: body.newPassword,
    });
    return json(result);
  } catch (error) {
    return errorJson(error);
  }
}
