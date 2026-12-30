import type { Metadata } from "next";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { SignupProvider } from "@/components/SignupForm";
import { AnnoLuceDisclaimer } from "@/components/anno-luce/AnnoLuceDisclaimer";
import { AnnoLuceMissing, AnnoLuceView } from "@/components/anno-luce/AnnoLuceView";
import { decideShareAccess, publicSharePayloadSafe } from "@/lib/anno-luce/access";
import { stripOfferNotesFromForecast } from "@/lib/anno-luce/selection";
import { forecastByShareId } from "@/lib/anno-luce/account";
import { annoLuceFixtureEnabled, FIXTURE_SHARE_ID, fixtureForecast } from "@/lib/anno-luce/fixture";
import { loadAnnoLuceSnapshot } from "@/lib/anno-luce/snapshot";
import { publicSiteUrl } from "@/lib/app-url";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ shareId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { shareId } = await params;
  return {
    title: "Stima Luce",
    description: "Previsione a 12 mesi di flusso energetico e flusso di cassa.",
    robots: { index: false, follow: false },
    alternates: { canonical: `${publicSiteUrl()}/stima-luce/p/${shareId}` },
  };
}

export default async function AnnoLucePublicSharePage({ params }: Props) {
  const { shareId } = await params;

  if (annoLuceFixtureEnabled() && shareId === FIXTURE_SHARE_ID) {
    return shareShell(
      <>
        <AnnoLuceView
          forecast={stripOfferNotesFromForecast(fixtureForecast())}
          mode="public"
          publicShareUrl={`${publicSiteUrl()}/stima-luce/p/${shareId}`}
        />
        <AnnoLuceDisclaimer />
      </>,
    );
  }

  let row = null;
  try {
    row = await forecastByShareId(shareId);
  } catch (error) {
    console.error("anno-luce share lookup", error instanceof Error ? error.message : "error");
    return shareShell(<AnnoLuceMissing kind="unavailable" />);
  }
  const access = decideShareAccess({
    shareId,
    row: row
      ? { forecastId: row.id, snapshotId: row.latest_snapshot_id, publicShareId: row.public_share_id }
      : null,
  });

  const loaded =
    access.kind === "public" ? await loadAnnoLuceSnapshot(access.snapshotId) : { status: "missing" as const };
  const publicForecast = loaded.status === "ok" ? stripOfferNotesFromForecast(loaded.row.payload) : null;
  const safe = publicForecast ? publicSharePayloadSafe(publicForecast) : false;

  return shareShell(
    publicForecast && safe ? (
      <>
        <AnnoLuceView
          forecast={publicForecast}
          mode="public"
          publicShareUrl={`${publicSiteUrl()}/stima-luce/p/${shareId}`}
        />
        <AnnoLuceDisclaimer />
      </>
    ) : (
      <AnnoLuceMissing kind={loaded.status === "expired" ? "expired" : "missing"} />
    ),
  );
}

function shareShell(children: React.ReactNode) {
  return (
    <SignupProvider>
      <div className="flex min-h-full flex-1 flex-col bg-background font-sans text-foreground">
        <Header />
        <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 pb-16 pt-10 sm:px-6 sm:pt-12">
          {children}
        </main>
        <Footer />
      </div>
    </SignupProvider>
  );
}
