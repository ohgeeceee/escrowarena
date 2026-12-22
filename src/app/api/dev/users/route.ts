import { prisma } from "@/server/db";
import { AppError } from "@/lib/errors";
import { errorJson, json } from "@/server/http";

export const dynamic = "force-dynamic";

/**
 * Dev-only directory behind the browser identity picker. Gated exactly like
 * dev auth (`x-user-id`): enabled outside production, or in production only
 * when ALLOW_DEV_AUTH=1. Real auth replaces this endpoint with a session.
 */
export async function GET() {
  try {
    if (process.env.NODE_ENV === "production" && process.env.ALLOW_DEV_AUTH !== "1") {
      throw new AppError("UNAUTHENTICATED", 401, "Dev user directory is disabled in production");
    }
    const users = await prisma.user.findMany({
      select: {
        id: true,
        displayName: true,
        email: true,
        wallet: { select: { balanceCents: true, lockedCents: true } },
      },
      orderBy: { displayName: "asc" },
      take: 50,
    });
    return json({ users });
  } catch (error) {
    return errorJson(error);
  }
}
