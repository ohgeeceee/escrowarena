import { z } from "zod";
import { requireUser } from "@/server/auth";
import { errorJson, json, parseJsonBody } from "@/server/http";
import { updateCustomReferralCode } from "@/server/referral-service";

export const dynamic = "force-dynamic";

const UpdateCodeBody = z.object({
  code: z.string().trim().min(4, "Code must be at least 4 characters").max(20, "Code must be at most 20 characters"),
});

export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    const body = parseJsonBody(UpdateCodeBody, await req.json().catch(() => null));
    const referralCode = await updateCustomReferralCode(user.id, body.code);
    return json({ referralCode });
  } catch (error) {
    return errorJson(error);
  }
}
