import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { SignupProvider } from "@/components/SignupForm";
import { AnnoLuceLoginForm } from "@/components/anno-luce/AnnoLuceLoginForm";
import { getAnnoLuceUser } from "@/lib/anno-luce/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Accedi · Anno Luce",
  robots: { index: false, follow: false },
};

export default async function AnnoLuceLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; tab?: string }>;
}) {
  const user = await getAnnoLuceUser();
  const { next, tab } = await searchParams;
  const safeNext = next?.startsWith("/anno-luce") ? next : "/anno-luce/account";
  if (user) redirect(safeNext);
  const initialTab = tab === "registrati" ? "registrati" : "accedi";

  return (
    <SignupProvider>
      <div className="flex min-h-full flex-1 flex-col bg-background font-sans text-foreground">
        <Header />
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pb-16 pt-10 sm:px-6 sm:pt-12">
          <AnnoLuceLoginForm
            key={initialTab}
            initialTab={initialTab}
            oauthConsent={safeNext.startsWith("/anno-luce/oauth/consent")}
          />
        </main>
        <Footer />
      </div>
    </SignupProvider>
  );
}
