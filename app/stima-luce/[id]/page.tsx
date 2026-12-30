import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { SignupProvider } from "@/components/SignupForm";
import { AnnoLuceDisclaimer } from "@/components/anno-luce/AnnoLuceDisclaimer";
import { AnnoLuceMissing, AnnoLuceView } from "@/components/anno-luce/AnnoLuceView";
import { ownedForecastBySnapshot, ownedForecastPath } from "@/lib/anno-luce/account";
import { getAnnoLuceUser } from "@/lib/anno-luce/auth";
import { stripOfferNotesFromForecast } from "@/lib/anno-luce/selection";
import { loadAnnoLuceSnapshot } from "@/lib/anno-luce/snapshot";
import { publicSubscriptionForSnapshot } from "@/lib/anno-luce/subscription";
import { publicSiteUrl } from "@/lib/app-url";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  return {
    title: "Stima Luce",
    description: "Previsione a 12 mesi di flusso energetico e flusso di cassa.",
    robots: { index: false, follow: false },
    alternates: { canonical: `${publicSiteUrl()}/stima-luce/${id}` },
  };
}

export default async function AnnoLucePage({ params }: Props) {
  const { id } = await params;
  let owned = null;
  let lookupFailed = false;
  try {
    owned = await ownedForecastBySnapshot(id);
  } catch (error) {
    lookupFailed = true;
    console.error("anno-luce owner lookup", error instanceof Error ? error.message : "error");
  }

  if (lookupFailed) {
    return missingPage("unavailable");
  }

  if (owned) {
    const user = await getAnnoLuceUser();
    if (!user) redirect(`/stima-luce/accedi?next=${encodeURIComponent(ownedForecastPath(owned.id))}`);
    if (user.id !== owned.user_id) return missingPage("missing");
    redirect(ownedForecastPath(owned.id));
  }

  const [loaded, monthly] = await Promise.all([
    loadAnnoLuceSnapshot(id),
    publicSubscriptionForSnapshot(id),
  ]);

  return (
    <SignupProvider>
      <div className="flex min-h-full flex-1 flex-col bg-background font-sans text-foreground">
        <Header />
        <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 pb-16 pt-10 sm:px-6 sm:pt-12">
          {loaded.status === "ok" ? (
            <>
              <AnnoLuceView
                snapshotId={id}
                forecast={stripOfferNotesFromForecast(loaded.row.payload)}
                nextUpdateAt={monthly?.nextUpdateAt ?? null}
              />
              <AnnoLuceDisclaimer />
            </>
          ) : (
            <AnnoLuceMissing
              kind={loaded.status === "expired" ? "expired" : loaded.status === "unavailable" ? "unavailable" : "missing"}
            />
          )}
        </main>
        <Footer />
      </div>
    </SignupProvider>
  );
}

function missingPage(kind: "missing" | "unavailable") {
  return (
    <SignupProvider>
      <div className="flex min-h-full flex-1 flex-col bg-background font-sans text-foreground">
        <Header />
        <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 pb-16 pt-10 sm:px-6 sm:pt-12">
          <AnnoLuceMissing kind={kind} />
        </main>
        <Footer />
      </div>
    </SignupProvider>
  );
}
