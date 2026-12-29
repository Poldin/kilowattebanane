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
  searchParams: Promise<{ next?: string }>;
}) {
  const user = await getAnnoLuceUser();
  const { next } = await searchParams;
  const safeNext = next?.startsWith("/anno-luce") ? next : "/anno-luce/account";
  if (user) redirect(safeNext);

  return (
    <SignupProvider>
      <div className="flex min-h-full flex-1 flex-col bg-background font-sans text-foreground">
        <Header />
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pb-16 pt-10 sm:px-6 sm:pt-12">
          <h1 className="text-3xl font-semibold tracking-tight">Accedi</h1>
          <p className="mt-3 max-w-xl text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
            {safeNext.startsWith("/anno-luce/oauth/consent")
              ? "Entra o crea l'account per autorizzare l'assistente. Il primo accesso usa un codice via email; dopo puoi usare la passkey."
              : "Entra per vedere le tue stime Anno Luce. L'email verificata serve a recuperare l'account se perdi il dispositivo."}
          </p>
          <div className="mt-8">
            <AnnoLuceLoginForm />
          </div>
        </main>
        <Footer />
      </div>
    </SignupProvider>
  );
}
