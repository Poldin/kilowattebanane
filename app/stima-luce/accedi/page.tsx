import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { SignupProvider } from "@/components/SignupForm";
import { AnnoLuceLoginForm } from "@/components/anno-luce/AnnoLuceLoginForm";
import { getAnnoLuceUser } from "@/lib/anno-luce/auth";
import { canonicalForecastPath, isForecastServicePath } from "@/lib/anno-luce/paths";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Accedi · Stima Luce",
  robots: { index: false, follow: false },
};

export default async function AnnoLuceLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; tab?: string }>;
}) {
  const user = await getAnnoLuceUser();
  const { next, tab } = await searchParams;
  const safeNext = next && isForecastServicePath(next) ? canonicalForecastPath(next) : "/stima-luce/account";
  if (user) redirect(safeNext);
  const initialTab = tab === "registrati" ? "registrati" : "accedi";

  return (
    <SignupProvider>
      <div className="flex min-h-full flex-1 flex-col bg-background font-sans text-foreground">
        <Header logoHref="/stima-luce" hideAccountButton />
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pb-16 pt-10 sm:px-6 sm:pt-12">
          <AnnoLuceLoginForm key={initialTab} initialTab={initialTab} />
        </main>
        <Footer />
      </div>
    </SignupProvider>
  );
}
