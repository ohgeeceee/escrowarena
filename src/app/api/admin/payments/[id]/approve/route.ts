import { z } from "zod";
import { requireAdmin } from "@/server/auth";
import { approvePaymentRequest } from "@/server/wallet-service";
import { errorJson, json, parseJsonBody } from "@/server/http";

export const dynamic = "force-dynamic";

const ApproveBody = z.object({
  adminNote: z.string().trim().max(300).optional(),
  payoutReference: z.string().trim().max(160).optional(),
});

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const admin = await requireAdmin(req);
    const { id } = await ctx.params;
    const raw = (await req.json().catch(() => null)) ?? {};
    const body = parseJsonBody(ApproveBody, raw);
    const result = await approvePaymentRequest({
      requestId: id,
      adminId: admin.id,
      adminNote: body.adminNote,
      payoutReference: body.payoutReference,
    });
    return json(result);
  } catch (error) {
    return errorJson(error);
  }
}
