import { z } from "zod";
import { getSessionUser } from "@/server/auth";
import { generateSupportReply } from "@/server/support-agent";
import { errorJson, json, parseJsonBody } from "@/server/http";

export const dynamic = "force-dynamic";

const ChatBody = z.object({
  message: z.string().trim().min(1, "Enter a message").max(1500),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        text: z.string().max(1500),
      }),
    )
    .max(16)
    .optional(),
});

export async function POST(req: Request) {
  try {
    const user = await getSessionUser(req);
    const body = parseJsonBody(ChatBody, await req.json().catch(() => null));
    const result = await generateSupportReply({
      message: body.message,
      history: body.history,
      userId: user?.id ?? null,
    });
    return json(result);
  } catch (error) {
    return errorJson(error);
  }
}
