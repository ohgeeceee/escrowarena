import { cancelTable } from "@/server/table-service";
import { requireUserId } from "@/server/auth";
import { errorJson, json } from "@/server/http";
import { publicTable } from "@/server/views";

export const dynamic = "force-dynamic";

/** POST /api/tables/:id/cancel  (header: x-user-id) */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const userId = await requireUserId(req);
    const { id } = await ctx.params;
    const result = await cancelTable({ tableId: id, userId });
    return json({ table: publicTable(result.table), replayed: result.replayed });
  } catch (error) {
    return errorJson(error);
  }
}
