import { z } from "zod";
import { requireAdmin } from "@/server/auth";
import { replyToSupportTicketAsAdmin } from "@/server/support-agent";
import { errorJson, json, parseJsonBody } from "@/server/http";

export const dynamic = "force-dynamic";

const AdminReplyBody = z.object({
  body: z.string().trim().min(1, "Reply cannot be empty").max(2500),
  nextStatus: z.enum(["OPEN", "WAITING_USER", "RESOLVED"]).optional(),
});

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const admin = await requireAdmin(req);
    const { id } = await ctx.params;
    const parsed = parseJsonBody(AdminReplyBody, await req.json().catch(() => null));
    const message = await replyToSupportTicketAsAdmin({
      ticketId: id,
      adminId: admin.id,
      adminName: admin.displayName,
      body: parsed.body,
      nextStatus: parsed.nextStatus,
    });
    return json({ message }, 201);
  } catch (error) {
    return errorJson(error);
  }
}
