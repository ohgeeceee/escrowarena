import type { Metadata } from "next";
import SiteHeader from "@/components/SiteHeader";
import { getServerSessionUser } from "@/server/auth";
import FaqClient from "./FaqClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "FAQ & New Player Guide — Escrow Arena",
  description:
    "Learn how Escrow Arena works: peer-to-peer escrow, deposits & withdrawals, 10 provably fair games, 2FA security, password recovery, and identity verification.",
};

export default async function FaqPage() {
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
      <FaqClient />
    </main>
  );
}
