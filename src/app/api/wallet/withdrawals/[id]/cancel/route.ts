import { requireUser } from "@/server/auth";
import { cancelWithdrawalRequest } from "@/server/wallet-service";
import { errorJson, json } from "@/server/http";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(req);
    const { id } = await ctx.params;
    const result = await cancelWithdrawalRequest({ requestId: id, userId: user.id });
    return json(result);
  } catch (error) {
    return errorJson(error);
  }
}
