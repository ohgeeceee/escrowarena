import { Suspense } from "react";
import { redirect } from "next/navigation";
import SiteHeader from "@/components/SiteHeader";
import AuthForm from "@/components/AuthForm";
import { getServerSessionUser } from "@/server/auth";

export const dynamic = "force-dynamic";

export default async function RegisterPage() {
  const user = await getServerSessionUser();
  if (user) redirect("/dashboard");

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pb-16 pt-4 sm:px-6 sm:pt-5">
      <SiteHeader initialUser={null} />
      <div className="py-4 sm:py-8">
        <Suspense fallback={null}>
          <AuthForm mode="register" />
        </Suspense>
      </div>
    </main>
  );
}
