import { z } from "zod";
import { requestPasswordReset } from "@/server/account-service";
import { errorJson, json, parseJsonBody } from "@/server/http";

export const dynamic = "force-dynamic";

const ForgotPasswordBody = z.object({
  email: z.string().trim().email("Enter a valid email address").max(120),
});

function resolveOrigin(req: Request): string {
  const envOrigin = process.env.APP_ORIGIN?.trim() || process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (envOrigin) return envOrigin;
  const proto = req.headers.get("x-forwarded-proto") || new URL(req.url).protocol.replace(":", "") || "http";
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || new URL(req.url).host;
  return `${proto}://${host}`;
}

export async function POST(req: Request) {
  try {
    const body = parseJsonBody(ForgotPasswordBody, await req.json().catch(() => null));
    const result = await requestPasswordReset({
      email: body.email,
      origin: resolveOrigin(req),
    });
    return json(result);
  } catch (error) {
    return errorJson(error);
  }
}
