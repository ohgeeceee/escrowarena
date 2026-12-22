import { requireUserId } from "@/server/auth";
import { beginTwoFactorSetup } from "@/server/account-service";
import { errorJson, json } from "@/server/http";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const userId = await requireUserId(req);
    const setup = await beginTwoFactorSetup(userId);
    return json(setup);
  } catch (error) {
    return errorJson(error);
  }
}
