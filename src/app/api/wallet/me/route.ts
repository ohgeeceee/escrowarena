import { requireUser } from "@/server/auth";
import { getUserDashboardData } from "@/server/wallet-service";
import { errorJson, json } from "@/server/http";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const user = await requireUser(req);
    const dashboard = await getUserDashboardData(user.id);
    return json(dashboard);
  } catch (error) {
    return errorJson(error);
  }
}
