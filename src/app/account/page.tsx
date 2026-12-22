import { Suspense } from "react";
import { redirect } from "next/navigation";
import SiteHeader from "@/components/SiteHeader";
import { getServerSessionUser } from "@/server/auth";
import AccountCenter from "./AccountCenter";

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const user = await getServerSessionUser();
  if (!user) redirect("/login?next=/account");

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pb-16 pt-4 sm:px-6 sm:pt-5">
      <SiteHeader
        initialUser={{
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
        }}
      />
      <Suspense fallback={null}>
        <AccountCenter />
      </Suspense>
    </main>
  );
}
