import { z } from "zod";
import { requireUser } from "@/server/auth";
import { errorJson, json, parseJsonBody } from "@/server/http";
import { claimReferralMilestone } from "@/server/referral-service";

export const dynamic = "force-dynamic";

const ClaimMilestoneBody = z.object({
  milestoneKey: z.enum(["TIER_3", "TIER_10", "TIER_25", "TIER_50"]),
});

export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    const body = parseJsonBody(ClaimMilestoneBody, await req.json().catch(() => null));
    const result = await claimReferralMilestone({
      userId: user.id,
      milestoneKey: body.milestoneKey,
    });
    return json(result);
  } catch (error) {
    return errorJson(error);
  }
}
