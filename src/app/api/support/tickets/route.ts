import { z } from "zod";
import { getSessionUser, requireUser } from "@/server/auth";
import { createSupportTicket, listUserSupportTickets } from "@/server/support-agent";
import { errorJson, json, parseJsonBody } from "@/server/http";

export const dynamic = "force-dynamic";

const CreateTicketBody = z.object({
  subject: z.string().trim().min(3, "Subject must be at least 3 characters").max(140),
  category: z.string().trim().max(32).optional(),
  message: z.string().trim().min(5, "Please describe your question or issue").max(2500),
  guestEmail: z.string().trim().email().max(120).optional(),
  guestName: z.string().trim().max(60).optional(),
});

export async function GET(req: Request) {
  try {
    const user = await requireUser(req);
    const tickets = await listUserSupportTickets(user.id);
    return json({ tickets });
  } catch (error) {
    return errorJson(error);
  }
}

export async function POST(req: Request) {
  try {
    const user = await getSessionUser(req);
    const body = parseJsonBody(CreateTicketBody, await req.json().catch(() => null));
    const ticket = await createSupportTicket({
      userId: user?.id ?? null,
      guestEmail: body.guestEmail,
      guestName: body.guestName,
      subject: body.subject,
      category: body.category,
      message: body.message,
      escalated: true,
    });
    return json({ ticket }, 201);
  } catch (error) {
    return errorJson(error);
  }
}
