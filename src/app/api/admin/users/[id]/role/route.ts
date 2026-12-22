import { z } from "zod";
import { requireAdmin } from "@/server/auth";
import { updateUserRole } from "@/server/wallet-service";
import { errorJson, json, parseJsonBody } from "@/server/http";

export const dynamic = "force-dynamic";

const RoleBody = z.object({
  role: z.enum(["USER", "ADMIN"]),
});

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const admin = await requireAdmin(req);
    const { id } = await ctx.params;
    const body = parseJsonBody(RoleBody, await req.json().catch(() => null));
    const user = await updateUserRole({
      targetUserId: id,
      adminId: admin.id,
      role: body.role,
    });
    return json({ user });
  } catch (error) {
    return errorJson(error);
  }
}
