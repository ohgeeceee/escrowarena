import { requireUser } from "@/server/auth";
import { errorJson, json } from "@/server/http";
import { claimVipRakeback } from "@/server/vip-service";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    const result = await claimVipRakeback(user.id);
    return json(result);
  } catch (error) {
    return errorJson(error);
  }
}
