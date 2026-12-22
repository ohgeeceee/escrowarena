import { z } from "zod";
import { requireUser } from "@/server/auth";
import { createWithdrawalRequest } from "@/server/wallet-service";
import { errorJson, json, parseJsonBody } from "@/server/http";

export const dynamic = "force-dynamic";

const WithdrawalBody = z.object({
  amountCents: z
    .union([z.string().regex(/^\d{1,12}$/), z.number().int().positive()])
    .transform((v) => BigInt(v)),
  method: z.string().trim().min(2).max(40),
  reference: z.string().trim().min(3, "Enter your payout destination").max(160),
  userNote: z.string().trim().max(300).optional(),
});

export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    const body = parseJsonBody(WithdrawalBody, await req.json().catch(() => null));
    const request = await createWithdrawalRequest({
      userId: user.id,
      amountCents: body.amountCents,
      method: body.method,
      reference: body.reference,
      userNote: body.userNote,
    });
    return json({ request }, 201);
  } catch (error) {
    return errorJson(error);
  }
}
