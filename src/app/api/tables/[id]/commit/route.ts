import { z } from "zod";
import { submitCommit } from "@/server/game-service";
import { requireUserId } from "@/server/auth";
import { errorJson, json, parseJsonBody } from "@/server/http";
import { publicGameState } from "@/server/views";

export const dynamic = "force-dynamic";

const CommitBody = z.object({
  roundNumber: z.number().int().min(1),
  /** sha256(`${move}:${nonce}:${userId}`) as 64 hex chars. Never send the move itself. */
  moveHash: z.string(),
});

/**
 * POST /api/tables/:id/commit  (header: x-user-id)
 * body: { roundNumber, moveHash }
 * 201 on first commit, 200 when replaying the identical commitment.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const userId = await requireUserId(req);
    const { id } = await ctx.params;
    const body = parseJsonBody(CommitBody, await req.json().catch(() => null));
    const result = await submitCommit({ tableId: id, userId, ...body });
    return json(publicGameState(result), result.replayed ? 200 : 201);
  } catch (error) {
    return errorJson(error);
  }
}
