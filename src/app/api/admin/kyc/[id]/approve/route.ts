import { z } from "zod";
import { requireAdmin } from "@/server/auth";
import { reviewKycSubmission } from "@/server/account-service";
import { errorJson, json, parseJsonBody } from "@/server/http";

export const dynamic = "force-dynamic";

const ReviewBody = z.object({
  adminNote: z.string().trim().max(300).optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const admin = await requireAdmin(req);
    const { id } = await context.params;
    const raw = await req.json().catch(() => ({}));
    const body = parseJsonBody(ReviewBody, raw ?? {});
    const result = await reviewKycSubmission({
      submissionId: id,
      adminId: admin.id,
      decision: "APPROVE",
      adminNote: body.adminNote,
    });
    return json(result);
  } catch (error) {
    return errorJson(error);
  }
}
