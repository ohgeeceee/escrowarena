import { requireAdmin } from "@/server/auth";
import { getAdminOverviewData } from "@/server/wallet-service";
import { errorJson, json } from "@/server/http";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    await requireAdmin(req);
    const overview = await getAdminOverviewData();
    return json(overview);
  } catch (error) {
    return errorJson(error);
  }
}
