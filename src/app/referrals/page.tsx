import SiteHeader from "@/components/SiteHeader";
import { getServerSessionUser } from "@/server/auth";
import { getReferralLeaderboard } from "@/server/referral-service";
import ReferralHub from "./ReferralHub";

export const dynamic = "force-dynamic";

export default async function ReferralsPage() {
  const [sessionUser, rawLeaderboard] = await Promise.all([
    getServerSessionUser(),
    getReferralLeaderboard(10).catch(() => []),
  ]);

  const headerUser = sessionUser
    ? {
        id: sessionUser.id,
        email: sessionUser.email,
        displayName: sessionUser.displayName,
        role: sessionUser.role,
        wallet: sessionUser.wallet
          ? {
              balanceCents: sessionUser.wallet.balanceCents.toString(),
              lockedCents: sessionUser.wallet.lockedCents.toString(),
            }
          : null,
      }
    : null;

  const leaderboard = rawLeaderboard.map((entry) => ({
    ...entry,
    totalEarnedCents: entry.totalEarnedCents.toString(),
  }));

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pb-16 pt-4 sm:px-6 sm:pt-5">
      <SiteHeader initialUser={headerUser} />
      <ReferralHub isSignedIn={Boolean(sessionUser)} initialLeaderboard={leaderboard} />
    </main>
  );
}
