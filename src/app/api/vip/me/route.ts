import { requireUser } from "@/server/auth";
import { errorJson, json } from "@/server/http";
import { getVipStatus } from "@/server/vip-service";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const user = await requireUser(req);
    const status = await getVipStatus(user.id);
    return json(status);
  } catch (error) {
    return errorJson(error);
  }
}
