import { z } from "zod";
import { requireUser } from "@/server/auth";
import { claimPromoDrop } from "@/server/promo-service";
import { errorJson, json, parseJsonBody } from "@/server/http";

export const dynamic = "force-dynamic";

const ClaimPromoSchema = z.object({
  code: z.string().trim().min(2).max(64),
});

export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    const raw = await req.json().catch(() => null);
    const body = parseJsonBody(ClaimPromoSchema, raw);

    const result = await claimPromoDrop({
      userId: user.id,
      code: body.code,
    });

    return json(result);
  } catch (error) {
    return errorJson(error);
  }
}
