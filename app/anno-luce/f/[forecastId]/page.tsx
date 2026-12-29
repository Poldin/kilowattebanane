import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { SignupProvider } from "@/components/SignupForm";
import { AnnoLuceOwnerSettings } from "@/components/anno-luce/AnnoLuceOwnerSettings";
import { AnnoLuceVersionHistory } from "@/components/anno-luce/AnnoLuceVersionHistory";
import { AnnoLuceShareClose } from "@/components/anno-luce/AnnoLuceShareClose";
import { AnnoLuceMissing, AnnoLuceView } from "@/components/anno-luce/AnnoLuceView";
import {
  listForecastVersions,
  ownedForecastByForecastId,
  ownedForecastPath,
  type AnnoLuceVersionRow,
} from "@/lib/anno-luce/account";
import { getAnnoLuceUser } from "@/lib/anno-luce/auth";
import { romeDay } from "@/lib/anno-luce/day";
import {
  annoLuceFixtureEnabled,
  FIXTURE_FORECAST_A,
  fixtureForecast,
  fixtureVersions,
} from "@/lib/anno-luce/fixture";
import { loadAnnoLuceSnapshot } from "@/lib/anno-luce/snapshot";
import { formatItalianDateRome } from "@/lib/anno-luce/schedule";
import { annoLuceWebhookSecret } from "@/lib/anno-luce/webhook";
import { publicSiteUrl } from "@/lib/app-url";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ forecastId: string }> };

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Anno Luce",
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
      frequency: "monthly",
      notifyEmail: true,
      hasWebhook: true,
      webhookSecret: "whsec_fixture",
      publicShareUrl: `${publicSiteUrl()}/anno-luce/p/fixtureShareId0001`,
      versions: fixtureVersions(),
    });
  }

  const user = await getAnnoLuceUser();
  if (!user) redirect(`/anno-luce/accedi?next=${encodeURIComponent(ownedForecastPath(forecastId))}`);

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

  let webhookSecret: string | null = null;
  if (owned.webhook_url) {
    try {
      webhookSecret = annoLuceWebhookSecret(owned.id);
    } catch {
      webhookSecret = null;
    }
  }

  let versions: AnnoLuceVersionRow[] = [];
  try {
    versions = await listForecastVersions(owned.id, user.id);
  } catch (error) {
    console.error("anno-luce versions", error instanceof Error ? error.message : "error");
  }

  return ownedShell({
    forecastId: owned.id,
    forecast: loaded.row.payload,
    nextUpdateAt: owned.next_update_at,
    frequency: owned.update_frequency,
    notifyEmail: owned.notify_email,
    hasWebhook: Boolean(owned.webhook_url),
    webhookSecret,
    publicShareUrl: owned.public_share_id ? `${publicSiteUrl()}/anno-luce/p/${owned.public_share_id}` : null,
    versions,
  });
}

function ownedShell(options: {
  forecastId: string;
  forecast: ReturnType<typeof fixtureForecast>;
  nextUpdateAt: string;
  frequency: "weekly" | "monthly" | "quarterly";
  notifyEmail: boolean;
  hasWebhook: boolean;
  webhookSecret: string | null;
  publicShareUrl: string | null;
  versions: AnnoLuceVersionRow[];
}) {
  return shell(
    <>
      <AnnoLuceView
        snapshotId=""
        forecast={options.forecast}
        expiresAt={options.nextUpdateAt}
        nextUpdateAt={options.nextUpdateAt}
        mode="owner"
        forecastId={options.forecastId}
        publicShareUrl={options.publicShareUrl}
      />
      <AnnoLuceOwnerSettings
        forecastId={options.forecastId}
        nextUpdateDay={romeDay(options.nextUpdateAt)}
        nextUpdateLabel={formatItalianDateRome(options.nextUpdateAt)}
        frequency={options.frequency}
        notifyEmail={options.notifyEmail}
        hasWebhook={options.hasWebhook}
        webhookSecret={options.webhookSecret}
        publicShareUrl={options.publicShareUrl}
      />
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
          <AnnoLuceShareClose />
        </main>
        <Footer />
      </div>
    </SignupProvider>
  );
}
