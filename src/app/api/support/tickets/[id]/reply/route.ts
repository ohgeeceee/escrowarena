import { z } from "zod";
import { requireUser } from "@/server/auth";
import { replyToSupportTicketAsUser } from "@/server/support-agent";
import { errorJson, json, parseJsonBody } from "@/server/http";

export const dynamic = "force-dynamic";

const ReplyBody = z.object({
  body: z.string().trim().min(1, "Reply cannot be empty").max(2500),
});

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser(req);
    const { id } = await ctx.params;
    const parsed = parseJsonBody(ReplyBody, await req.json().catch(() => null));
    const message = await replyToSupportTicketAsUser({
      ticketId: id,
      userId: user.id,
      authorName: user.displayName,
      body: parsed.body,
    });
    return json({ message }, 201);
  } catch (error) {
    return errorJson(error);
  }
}
