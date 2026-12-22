import { requireUser } from "@/server/auth";
import { deleteChatMessage } from "@/server/chat-service";
import { errorJson, json } from "@/server/http";

export const dynamic = "force-dynamic";

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(req);
    const { id } = await ctx.params;
    const deleted = await deleteChatMessage({
      messageId: id,
      actorId: user.id,
      actorRole: user.role,
    });
    return json({ deleted: true, ...deleted });
  } catch (error) {
    return errorJson(error);
  }
}
