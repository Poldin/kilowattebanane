import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { SignupProvider } from "@/components/SignupForm";
import { AnnoLuceBillsForm } from "@/components/anno-luce/AnnoLuceBillsForm";
import { AnnoLuceOwnerSettings } from "@/components/anno-luce/AnnoLuceOwnerSettings";
import { AnnoLuceVersionHistory } from "@/components/anno-luce/AnnoLuceVersionHistory";
import { AnnoLuceMissing, AnnoLuceView } from "@/components/anno-luce/AnnoLuceView";
import {
  listForecastVersions,
  ownedForecastByForecastId,
  ownedForecastPath,
  type AnnoLuceVersionRow,
} from "@/lib/anno-luce/account";
import { getAnnoLuceUser } from "@/lib/anno-luce/auth";
import {
  annoLuceFixtureEnabled,
  FIXTURE_FORECAST_A,
  fixtureForecast,
  fixtureNotificationLines,
  fixtureVersions,
} from "@/lib/anno-luce/fixture";
import { notificationDisplayLines, type NotificationDisplayItem } from "@/lib/anno-luce/notifications";
import { forecastNotificationState } from "@/lib/anno-luce/notifications-store";
import { loadAnnoLuceSnapshot } from "@/lib/anno-luce/snapshot";
import { publicSiteUrl } from "@/lib/app-url";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ forecastId: string }> };

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Stima Luce",
    description: "Previsione a 12 mesi di flusso energetico e flusso di cassa.",
    robots: { index: false, follow: false },
  };
}

export default async function AnnoLuceOwnedPage({ params }: Props) {
  const { forecastId } = await params;

  if (annoLuceFixtureEnabled() && forecastId === FIXTURE_FORECAST_A) {
    return ownedShell({
      forecastId,
      forecast: fixtureForecast(),
      nextUpdateAt: "2027-01-29T00:00:00.000Z",
      items: fixtureNotificationLines(),
      publicShareUrl: `${publicSiteUrl()}/stima-luce/p/fixtureShareId0001`,
      versions: fixtureVersions(),
    });
  }

  const user = await getAnnoLuceUser();
  if (!user) redirect(`/stima-luce/accedi?next=${encodeURIComponent(ownedForecastPath(forecastId))}`);

  let owned = null;
  try {
    owned = await ownedForecastByForecastId(forecastId);
  } catch (error) {
    console.error("anno-luce owned page", error instanceof Error ? error.message : "error");
    return shell(<AnnoLuceMissing kind="unavailable" />);
  }
  if (!owned || owned.user_id !== user.id) return shell(<AnnoLuceMissing kind="missing" />);

  const loaded = await loadAnnoLuceSnapshot(owned.latest_snapshot_id);
  if (loaded.status !== "ok") {
    return shell(
      <AnnoLuceMissing
        kind={loaded.status === "expired" ? "expired" : loaded.status === "unavailable" ? "unavailable" : "missing"}
      />,
    );
  }

  let versions: AnnoLuceVersionRow[] = [];
  try {
    versions = await listForecastVersions(owned.id, user.id);
  } catch (error) {
    console.error("anno-luce versions", error instanceof Error ? error.message : "error");
  }

  let items = notificationDisplayLines({
    reminders: [{ dueAt: owned.next_update_at, actionText: "Aggiorna la stima con i nuovi consumi" }],
    offers: [],
    variationThresholdPct: owned.variation_threshold_pct,
  });
  try {
    const state = await forecastNotificationState(owned);
    items = state.lines;
  } catch (error) {
    console.error("anno-luce notifications", error instanceof Error ? error.message : "error");
  }

  return ownedShell({
    forecastId: owned.id,
    forecast: loaded.row.payload,
    nextUpdateAt: owned.next_update_at,
    items,
    publicShareUrl: owned.public_share_id ? `${publicSiteUrl()}/stima-luce/p/${owned.public_share_id}` : null,
    versions,
  });
}

function ownedShell(options: {
  forecastId: string;
  forecast: ReturnType<typeof fixtureForecast>;
  nextUpdateAt: string;
  items: NotificationDisplayItem[];
  publicShareUrl: string | null;
  versions: AnnoLuceVersionRow[];
}) {
  return shell(
    <>
      <AnnoLuceView
        snapshotId=""
        forecast={options.forecast}
        nextUpdateAt={options.nextUpdateAt}
        mode="owner"
        forecastId={options.forecastId}
        publicShareUrl={options.publicShareUrl}
      />
      <AnnoLuceBillsForm forecastId={options.forecastId} bills={options.forecast.input?.past_bills ?? []} />
      <AnnoLuceOwnerSettings items={options.items} />
      <AnnoLuceVersionHistory
        forecastId={options.forecastId}
        versions={options.versions}
        openVersionId={options.versions[options.versions.length - 1]?.id}
      />
    </>,
  );
}

function shell(children: React.ReactNode) {
  return (
    <SignupProvider>
      <div className="flex min-h-full flex-1 flex-col bg-background font-sans text-foreground">
        <Header accountSignedIn />
        <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 pb-16 pt-10 sm:px-6 sm:pt-12">
          {children}
        </main>
        <Footer />
      </div>
    </SignupProvider>
  );
}
