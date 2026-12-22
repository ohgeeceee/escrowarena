import SiteHeader from "@/components/SiteHeader";
import ForgotPasswordForm from "@/components/ForgotPasswordForm";
import { getServerSessionUser } from "@/server/auth";

export const dynamic = "force-dynamic";

export default async function ForgotPasswordPage() {
  const user = await getServerSessionUser();

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pb-16 pt-4 sm:px-6 sm:pt-5">
      <SiteHeader
        initialUser={
          user
            ? {
                id: user.id,
                email: user.email,
                displayName: user.displayName,
                role: user.role,
                kycStatus: user.kycStatus,
                twoFactorEnabled: user.twoFactorEnabled,
                wallet: user.wallet
                  ? {
                      balanceCents: user.wallet.balanceCents.toString(),
                      lockedCents: user.wallet.lockedCents.toString(),
                    }
                  : null,
              }
            : null
        }
      />
      <div className="py-4 sm:py-8">
        <ForgotPasswordForm />
      </div>
    </main>
  );
}
