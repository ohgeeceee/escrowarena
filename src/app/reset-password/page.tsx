import { Suspense } from "react";
import SiteHeader from "@/components/SiteHeader";
import ResetPasswordForm from "@/components/ResetPasswordForm";
import { getServerSessionUser } from "@/server/auth";

export const dynamic = "force-dynamic";

export default async function ResetPasswordPage() {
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
        <Suspense fallback={null}>
          <ResetPasswordForm />
        </Suspense>
      </div>
    </main>
  );
}
