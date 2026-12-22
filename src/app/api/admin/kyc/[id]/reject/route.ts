import { z } from "zod";
import { requireAdmin } from "@/server/auth";
import { reviewKycSubmission } from "@/server/account-service";
import { errorJson, json, parseJsonBody } from "@/server/http";

export const dynamic = "force-dynamic";

const RejectBody = z.object({
  adminNote: z.string().trim().min(3, "Please provide a reason for rejecting this verification").max(300),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const admin = await requireAdmin(req);
    const { id } = await context.params;
    const body = parseJsonBody(RejectBody, await req.json().catch(() => null));
    const result = await reviewKycSubmission({
      submissionId: id,
      adminId: admin.id,
      decision: "REJECT",
      adminNote: body.adminNote,
    });
    return json(result);
  } catch (error) {
    return errorJson(error);
  }
}
