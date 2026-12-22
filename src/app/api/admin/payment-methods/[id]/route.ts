import { z } from "zod";
import { requireAdmin } from "@/server/auth";
import { updatePaymentMethodConfig } from "@/server/wallet-service";
import { errorJson, json, parseJsonBody } from "@/server/http";

export const dynamic = "force-dynamic";

const MethodBody = z.object({
  label: z.string().trim().min(2).max(60),
  accountHandle: z.string().trim().min(2).max(160),
  instructions: z.string().trim().min(4).max(500),
  enabled: z.boolean(),
  minCents: z
    .union([z.string().regex(/^\d{1,12}$/), z.number().int().positive()])
    .transform((v) => BigInt(v)),
  maxCents: z
    .union([z.string().regex(/^\d{1,12}$/), z.number().int().positive()])
    .transform((v) => BigInt(v)),
});

export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin(req);
    const { id } = await ctx.params;
    const body = parseJsonBody(MethodBody, await req.json().catch(() => null));
    const method = await updatePaymentMethodConfig({ id, ...body });
    return json({ method });
  } catch (error) {
    return errorJson(error);
  }
}
