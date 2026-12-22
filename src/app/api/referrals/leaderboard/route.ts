import { errorJson, json } from "@/server/http";
import { getReferralLeaderboard } from "@/server/referral-service";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const leaderboard = await getReferralLeaderboard(10);
    return json({ leaderboard });
  } catch (error) {
    return errorJson(error);
  }
}
