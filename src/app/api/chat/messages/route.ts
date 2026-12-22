import { z } from "zod";
import { requireUser } from "@/server/auth";
import { CHAT_MAX_LENGTH, listChatMessages, postChatMessage } from "@/server/chat-service";
import { errorJson, json, parseJsonBody } from "@/server/http";

export const dynamic = "force-dynamic";

const PostMessageSchema = z.object({
  room: z.string().max(64).optional(),
  body: z.string().min(1).max(CHAT_MAX_LENGTH * 2),
});

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const room = url.searchParams.get("room");
    const limitParam = url.searchParams.get("limit");
    const afterId = url.searchParams.get("afterId");
    const beforeId = url.searchParams.get("beforeId");

    const limit = limitParam ? Number(limitParam) : undefined;
    const result = await listChatMessages({ room, limit, afterId, beforeId });
    return json(result);
  } catch (error) {
    return errorJson(error);
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    const raw = await req.json().catch(() => null);
    const parsed = parseJsonBody(PostMessageSchema, raw);

    const message = await postChatMessage({
      userId: user.id,
      userRole: user.role,
      room: parsed.room,
      body: parsed.body,
    });

    return json({ message }, 201);
  } catch (error) {
    return errorJson(error);
  }
}
