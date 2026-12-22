import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/server/db";
import { approvePaymentRequest } from "@/server/wallet-service";
import { errorJson, json, parseJsonBody } from "@/server/http";
import { AppError } from "@/lib/errors";

export const dynamic = "force-dynamic";

const CryptoWebhookSchema = z.object({
  txHash: z.string().trim().min(4).max(160),
  amountCents: z.union([
    z.number().int().positive(),
    z.string().trim().regex(/^\d+$/, "Must be a positive integer"),
  ]),
  reference: z.string().trim().min(1).max(160).optional(),
  network: z.string().trim().min(1).max(40).optional(),
});

function verifyBearerSecret(req: Request): void {
  const expected = process.env.CRYPTO_WEBHOOK_SECRET;
  if (!expected) {
    throw new AppError("WEBHOOK_NOT_CONFIGURED", 500, "CRYPTO_WEBHOOK_SECRET is not configured");
  }

  const authHeader = req.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new AppError("UNAUTHORIZED", 401, "Missing or invalid Authorization header");
  }

  const provided = authHeader.slice("Bearer ".length).trim();
  const providedBuf = Buffer.from(provided, "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");

  if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
    throw new AppError("UNAUTHORIZED", 401, "Invalid webhook secret");
  }
}

export async function POST(req: Request) {
  try {
    verifyBearerSecret(req);

    const raw = await req.json().catch(() => null);
    const body = parseJsonBody(CryptoWebhookSchema, raw);
    const amountCents = BigInt(body.amountCents);

    const candidates = Array.from(
      new Set([body.txHash, ...(body.reference ? [body.reference] : [])]),
    );

    const matches = await prisma.paymentRequest.findMany({
      where: {
        status: "PENDING",
        type: "DEPOSIT",
        method: "CRYPTO_USDC",
        amountCents,
        reference: { in: candidates },
      },
      take: 2,
    });

    if (matches.length === 0) {
      throw new AppError("NOT_FOUND", 404, "No matching pending CRYPTO_USDC deposit found");
    }
    if (matches.length > 1) {
      throw new AppError("AMBIGUOUS_MATCH", 409, "Multiple matching pending deposits found");
    }

    const admin = await prisma.user.findFirst({
      where: { role: "ADMIN" },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });

    if (!admin) {
      throw new AppError("ADMIN_NOT_FOUND", 500, "No ADMIN user available to approve deposit");
    }

    const networkLabel = body.network ? ` (${body.network})` : "";
    const result = await approvePaymentRequest({
      requestId: matches[0].id,
      adminId: admin.id,
      adminNote: `Auto-approved via crypto webhook${networkLabel}: ${body.txHash}`,
    });

    return json(result);
  } catch (error) {
    return errorJson(error);
  }
}
