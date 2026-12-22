import { getTokenFromRequest, requireUserId } from "@/server/auth";
import { revokeOtherSessions } from "@/server/account-service";
import { errorJson, json } from "@/server/http";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const userId = await requireUserId(req);
    const currentToken = getTokenFromRequest(req);
    const result = await revokeOtherSessions(userId, currentToken);
    return json(result);
  } catch (error) {
    return errorJson(error);
  }
}
