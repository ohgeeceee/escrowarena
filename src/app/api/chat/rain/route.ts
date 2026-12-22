import { z } from "zod";
import { requireUser } from "@/server/auth";
import { sendChatRain } from "@/server/promo-service";
import { errorJson, json, parseJsonBody } from "@/server/http";

export const dynamic = "force-dynamic";

const ChatRainSchema = z.object({
  amountCents: z.union([
    z.number().int().positive(),
    z.string().trim().regex(/^\d+$/, "Must be a positive integer"),
  ]),
  maxRecipients: z.number().int().min(1).max(20).optional(),
});

export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    const raw = await req.json().catch(() => null);
    const body = parseJsonBody(ChatRainSchema, raw);

    const totalCents = BigInt(body.amountCents);
    const result = await sendChatRain({
      senderId: user.id,
      totalCents,
      maxRecipients: body.maxRecipients,
    });

    return json(result, 201);
  } catch (error) {
    return errorJson(error);
  }
}
