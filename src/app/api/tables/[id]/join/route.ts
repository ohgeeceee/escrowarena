import { z } from "zod";
import { joinTable } from "@/server/table-service";
import { requireUserId } from "@/server/auth";
import { errorJson, json, parseJsonBody } from "@/server/http";
import { publicMatch, publicTable } from "@/server/views";

export const dynamic = "force-dynamic";

const JoinBody = z.object({
  /** Optional player contribution to the fairness record; random if omitted. */
  clientSeed: z.string().optional(),
});

/** POST /api/tables/:id/join  (header: x-user-id)  body: { clientSeed? } (optional) */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const userId = await requireUserId(req);
    const { id } = await ctx.params;
    const raw = (await req.json().catch(() => null)) ?? {};
    const body = parseJsonBody(JoinBody, raw);
    const result = await joinTable({ tableId: id, userId, ...body });
    return json(
      { table: publicTable(result.table), match: publicMatch(result.match), replayed: result.replayed },
      result.replayed ? 200 : 201,
    );
  } catch (error) {
    return errorJson(error);
  }
}
