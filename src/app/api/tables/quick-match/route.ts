import { z } from "zod";
import { isAppError } from "@/lib/errors";
import { requireUserId } from "@/server/auth";
import { prisma } from "@/server/db";
import { errorJson, json, parseJsonBody } from "@/server/http";
import { createTable, joinTable } from "@/server/table-service";
import { publicTable } from "@/server/views";
import { GAME_TYPES } from "@/types/domain";

export const dynamic = "force-dynamic";

const QuickMatchBody = z.object({
  gameType: z.enum(GAME_TYPES as [typeof GAME_TYPES[number], ...typeof GAME_TYPES[number][]]),
  format: z.enum(["BO1", "BO3"]),
  wagerCents: z
    .union([z.string().regex(/^\d{1,12}$/), z.number().int().nonnegative()])
    .transform((value) => BigInt(value)),
  clientSeed: z.string().optional(),
});

const JOIN_RACE_ERROR_CODES = new Set(["TABLE_UNAVAILABLE", "TABLE_NOT_FOUND"]);

/**
 * POST /api/tables/quick-match
 * Joins the oldest matching OPEN table (excluding own tables and expired tables),
 * or creates a new OPEN table if none is available.
 */
export async function POST(req: Request) {
  try {
    const userId = await requireUserId(req);
    const body = parseJsonBody(QuickMatchBody, await req.json().catch(() => null));

    const now = new Date();
    const candidates = await prisma.table.findMany({
      where: {
        state: "OPEN",
        gameType: body.gameType,
        format: body.format,
        wagerCents: body.wagerCents,
        hostId: { not: userId },
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      orderBy: { createdAt: "asc" },
      take: 5,
      select: { id: true },
    });

    for (const candidate of candidates) {
      try {
        const joined = await joinTable({
          tableId: candidate.id,
          userId,
          clientSeed: body.clientSeed,
        });
        return json({ table: publicTable(joined.table), action: "joined" as const }, 200);
      } catch (error) {
        if (isAppError(error) && JOIN_RACE_ERROR_CODES.has(error.code)) {
          continue;
        }
        throw error;
      }
    }

    const created = await createTable({
      hostId: userId,
      gameType: body.gameType,
      format: body.format,
      wagerCents: body.wagerCents,
      clientSeed: body.clientSeed,
    });
    return json({ table: publicTable(created), action: "created" as const }, 201);
  } catch (error) {
    return errorJson(error);
  }
}
