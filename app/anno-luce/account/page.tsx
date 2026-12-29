import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { SignupProvider } from "@/components/SignupForm";
import { AnnoLuceAccountHome } from "@/components/anno-luce/AnnoLuceAccountHome";
import { AnnoLuceShareClose } from "@/components/anno-luce/AnnoLuceShareClose";
import { ensureAnnoLuceAccount, listOwnedForecasts } from "@/lib/anno-luce/account";
import { getAnnoLuceUser } from "@/lib/anno-luce/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Account · Anno Luce",
  robots: { index: false, follow: false },
};

export default async function AnnoLuceAccountPage() {
  const user = await getAnnoLuceUser();
  if (!user) redirect("/anno-luce/accedi");

  try {
    await ensureAnnoLuceAccount(user.id, user.email);
  } catch (error) {
    console.error("anno-luce account", error instanceof Error ? error.message : "error");
  }

  let forecasts: Awaited<ReturnType<typeof listOwnedForecasts>> = [];
  try {
    forecasts = await listOwnedForecasts(user.id);
  } catch (error) {
    console.error("anno-luce forecasts", error instanceof Error ? error.message : "error");
  }

  return (
    <SignupProvider>
      <div className="flex min-h-full flex-1 flex-col bg-background font-sans text-foreground">
        <Header />
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pb-16 pt-10 sm:px-6 sm:pt-12">
          <AnnoLuceAccountHome
            forecasts={forecasts.map((row) => ({
              id: row.id,
              label: row.label,
              snapshotId: row.latest_snapshot_id,
            }))}
          />
          <AnnoLuceShareClose />
        </main>
        <Footer />
      </div>
    </SignupProvider>
  );
}
