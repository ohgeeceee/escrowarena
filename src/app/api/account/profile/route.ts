import { z } from "zod";
import { requireUserId } from "@/server/auth";
import { getAccountProfile, updateAccountProfile } from "@/server/account-service";
import { errorJson, json, parseJsonBody } from "@/server/http";

export const dynamic = "force-dynamic";

const UpdateProfileBody = z.object({
  displayName: z.string().trim().min(2).max(32).optional(),
  email: z.string().trim().email("Enter a valid email address").max(120).optional(),
  currentPassword: z.string().max(128).optional(),
  bio: z.string().max(240).nullable().optional(),
  country: z.string().max(80).nullable().optional(),
  avatarColor: z.string().max(24).optional(),
  avatarUrl: z.string().nullable().optional(),
});

export async function GET(req: Request) {
  try {
    const userId = await requireUserId(req);
    const profile = await getAccountProfile(userId);
    return json({ profile });
  } catch (error) {
    return errorJson(error);
  }
}

export async function PATCH(req: Request) {
  try {
    const userId = await requireUserId(req);
    const body = parseJsonBody(UpdateProfileBody, await req.json().catch(() => null));
    const profile = await updateAccountProfile(userId, body);
    return json({ profile });
  } catch (error) {
    return errorJson(error);
  }
}
