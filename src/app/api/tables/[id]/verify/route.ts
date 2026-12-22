import { getVerification } from "@/server/game-service";
import { errorJson, json } from "@/server/http";

export const dynamic = "force-dynamic";

/**
 * GET /api/tables/:id/verify — public fairness record for a finished match.
 * 409 MATCH_NOT_FINAL until the match has settled or been voided.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const record = await getVerification(id);
    return json(record);
  } catch (error) {
    return errorJson(error);
  }
}
