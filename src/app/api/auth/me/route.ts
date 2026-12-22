import { getSessionUser, isDevAuthEnabled } from "@/server/auth";
import { errorJson, json } from "@/server/http";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const user = await getSessionUser(req);
    return json({
      user: user
        ? {
            id: user.id,
            email: user.email,
            displayName: user.displayName,
            role: user.role,
            avatarColor: user.avatarColor,
            twoFactorEnabled: user.twoFactorEnabled,
            kycStatus: user.kycStatus,
            createdAt: user.createdAt,
            wallet: user.wallet
              ? { balanceCents: user.wallet.balanceCents, lockedCents: user.wallet.lockedCents }
              : null,
          }
        : null,
      devAuthEnabled: isDevAuthEnabled(),
    });
  } catch (error) {
    return errorJson(error);
  }
}
