import { prisma } from "@/server/db";
import { isDevAuthEnabled, requireUser } from "@/server/auth";
import { json, errorJson } from "@/server/http";
import { AppError } from "@/lib/errors";

export const dynamic = "force-dynamic";

/** GET /api/wallet/:userId -> balances + latest ledger entries (owner or admin in prod) */
export async function GET(req: Request, ctx: { params: Promise<{ userId: string }> }) {
  try {
    const { userId } = await ctx.params;
    if (!isDevAuthEnabled()) {
      const caller = await requireUser(req);
      if (caller.id !== userId && caller.role !== "ADMIN") {
        throw new AppError("FORBIDDEN", 403, "You cannot view another user's wallet");
      }
    }
    const wallet = await prisma.wallet.findUnique({
      where: { userId },
      include: {
        entries: {
          orderBy: { createdAt: "desc" },
          take: 20,
          include: { transaction: { select: { type: true, idempotencyKey: true } } },
        },
      },
    });
    if (!wallet) throw new AppError("WALLET_NOT_FOUND", 404);
    return json({ wallet });
  } catch (error) {
    return errorJson(error);
  }
}
