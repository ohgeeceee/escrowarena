import { errorJson, json } from "@/server/http";
import { lookupReferralCode } from "@/server/referral-service";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const rawCode = searchParams.get("code") ?? "";
    const found = await lookupReferralCode(rawCode);
    if (!found) {
      return json({ valid: false, referral: null });
    }
    return json({ valid: true, referral: found });
  } catch (error) {
    return errorJson(error);
  }
}
