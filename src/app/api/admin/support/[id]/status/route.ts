import { z } from "zod";
import { requireAdmin } from "@/server/auth";
import { updateSupportTicketStatus } from "@/server/support-agent";
import { errorJson, json, parseJsonBody } from "@/server/http";

export const dynamic = "force-dynamic";

const StatusBody = z.object({
  status: z.enum(["OPEN", "WAITING_USER", "RESOLVED"]),
});

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin(req);
    const { id } = await ctx.params;
    const parsed = parseJsonBody(StatusBody, await req.json().catch(() => null));
    const ticket = await updateSupportTicketStatus({ ticketId: id, status: parsed.status });
    return json({ ticket });
  } catch (error) {
    return errorJson(error);
  }
}
