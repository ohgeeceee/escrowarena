import { z } from "zod";
import { requireAdmin } from "@/server/auth";
import { rejectPaymentRequest } from "@/server/wallet-service";
import { errorJson, json, parseJsonBody } from "@/server/http";

export const dynamic = "force-dynamic";

const RejectBody = z.object({
  adminNote: z.string().trim().max(300).optional(),
});

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const admin = await requireAdmin(req);
    const { id } = await ctx.params;
    const raw = (await req.json().catch(() => null)) ?? {};
    const body = parseJsonBody(RejectBody, raw);
    const result = await rejectPaymentRequest({
      requestId: id,
      adminId: admin.id,
      adminNote: body.adminNote,
    });
    return json(result);
  } catch (error) {
    return errorJson(error);
  }
}
