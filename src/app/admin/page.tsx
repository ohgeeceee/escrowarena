import Link from "next/link";
import { redirect } from "next/navigation";
import SiteHeader from "@/components/SiteHeader";
import { getServerSessionUser } from "@/server/auth";
import AdminDashboard from "./AdminDashboard";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const user = await getServerSessionUser();
  if (!user) redirect("/login?next=/admin");

  const headerUser = {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    wallet: user.wallet
      ? {
          balanceCents: user.wallet.balanceCents.toString(),
          lockedCents: user.wallet.lockedCents.toString(),
        }
      : null,
  };

  if (user.role !== "ADMIN") {
    return (
      <main className="mx-auto w-full max-w-6xl px-4 pb-16 pt-4 sm:px-6 sm:pt-5">
        <SiteHeader initialUser={headerUser} />
        <div className="mx-auto max-w-lg py-12">
          <div className="glass-panel rounded-3xl px-6 py-10 text-center">
            <p className="hud-label text-rose-300">403 · Forbidden</p>
            <h1 className="mt-2 font-display text-2xl font-bold text-white">Admin Access Required</h1>
            <p className="mt-2 text-sm text-zinc-400">
              Your account ({user.email}) does not have administrator permissions.
            </p>
            <Link
              href="/dashboard"
              className="mt-6 inline-flex h-10 items-center rounded-xl border border-white/15 bg-white/[0.06] px-5 font-display text-sm font-bold text-zinc-100 hover:bg-white/[0.12]"
            >
              Back to User Panel
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pb-16 pt-4 sm:px-6 sm:pt-5">
      <SiteHeader initialUser={headerUser} />
      <AdminDashboard currentAdminId={user.id} />
    </main>
  );
}
