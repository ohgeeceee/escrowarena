import { z } from "zod";
import { requireAdmin } from "@/server/auth";
import { adminAdjustWallet } from "@/server/wallet-service";
import { errorJson, json, parseJsonBody } from "@/server/http";

export const dynamic = "force-dynamic";

const AdjustBody = z.object({
  amountCents: z
    .union([z.string().regex(/^-?\d{1,12}$/), z.number().int()])
    .transform((v) => BigInt(v)),
  reason: z.string().trim().min(3, "Enter a reason for this adjustment").max(240),
});

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const admin = await requireAdmin(req);
    const { id } = await ctx.params;
    const body = parseJsonBody(AdjustBody, await req.json().catch(() => null));
    const result = await adminAdjustWallet({
      targetUserId: id,
      adminId: admin.id,
      amountCents: body.amountCents,
      reason: body.reason,
    });
    return json(result, 201);
  } catch (error) {
    return errorJson(error);
  }
}
