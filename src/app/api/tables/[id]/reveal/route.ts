import { z } from "zod";
import { revealMove } from "@/server/game-service";
import { requireUserId } from "@/server/auth";
import { errorJson, json, parseJsonBody } from "@/server/http";
import { publicGameState } from "@/server/views";

export const dynamic = "force-dynamic";

const RevealBody = z.object({
  roundNumber: z.number().int().min(1),
  /** ROCK | PAPER | SCISSORS for RPS, HEADS | TAILS for COINFLIP. */
  move: z.string(),
  /** The same nonce used to build the commitment hash. */
  nonce: z.string(),
});

/**
 * POST /api/tables/:id/reveal  (header: x-user-id)
 * body: { roundNumber, move, nonce }
 * Returns the updated game state; a retried identical reveal is a replay.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const userId = await requireUserId(req);
    const { id } = await ctx.params;
    const body = parseJsonBody(RevealBody, await req.json().catch(() => null));
    const result = await revealMove({ tableId: id, userId, ...body });
    return json(publicGameState(result));
  } catch (error) {
    return errorJson(error);
  }
}
