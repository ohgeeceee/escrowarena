import { z } from "zod";
import { createTable } from "@/server/table-service";
import { requireUserId } from "@/server/auth";
import { errorJson, json, parseJsonBody } from "@/server/http";
import { publicTable } from "@/server/views";

import { GAME_TYPES } from "@/types/domain";

export const dynamic = "force-dynamic";

const CreateTableBody = z.object({
  gameType: z.enum(GAME_TYPES as [typeof GAME_TYPES[number], ...typeof GAME_TYPES[number][]]),
  format: z.enum(["BO1", "BO3"]),
  wagerCents: z
    .union([z.string().regex(/^\d{1,12}$/), z.number().int().nonnegative()])
    .transform((value) => BigInt(value)),
  /** Optional player contribution to the fairness record; random if omitted. */
  clientSeed: z.string().optional(),
});

/** POST /api/tables  (header: x-user-id)  body: { gameType, format, wagerCents, clientSeed? } */
export async function POST(req: Request) {
  try {
    const hostId = await requireUserId(req);
    const body = parseJsonBody(CreateTableBody, await req.json().catch(() => null));

    const table = await createTable({ hostId, ...body });
    // serverSeed stays secret until settlement; only the hash goes out now.
    return json({ table: publicTable(table) }, 201);
  } catch (error) {
    return errorJson(error);
  }
}
