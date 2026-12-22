import { cookies } from "next/headers";
import { destroySessionByToken, getTokenFromRequest, SESSION_COOKIE_NAME, sessionCookieOptions } from "@/server/auth";
import { errorJson, json } from "@/server/http";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value ?? getTokenFromRequest(req);
    await destroySessionByToken(token);
    cookieStore.set({ ...sessionCookieOptions(0), value: "" });
    return json({ ok: true });
  } catch (error) {
    return errorJson(error);
  }
}
