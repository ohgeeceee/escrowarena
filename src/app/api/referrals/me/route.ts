import { requireUser } from "@/server/auth";
import { errorJson, json } from "@/server/http";
import { getReferralHubData } from "@/server/referral-service";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const user = await requireUser(req);
    const data = await getReferralHubData(user.id);
    return json(data);
  } catch (error) {
    return errorJson(error);
  }
}
