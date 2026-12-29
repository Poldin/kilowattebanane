import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { SignupProvider } from "@/components/SignupForm";
import { AnnoLuceShareClose } from "@/components/anno-luce/AnnoLuceShareClose";
import { AnnoLuceMissing, AnnoLuceView } from "@/components/anno-luce/AnnoLuceView";
import { forecastVersionForOwner, ownedForecastByForecastId, ownedForecastPath } from "@/lib/anno-luce/account";
import { getAnnoLuceUser } from "@/lib/anno-luce/auth";
import {
  annoLuceFixtureEnabled,
  FIXTURE_FORECAST_A,
  fixtureForecast,
  fixtureVersions,
} from "@/lib/anno-luce/fixture";
import { formatItalianDateRome } from "@/lib/anno-luce/schedule";
import { loadAnnoLuceSnapshot } from "@/lib/anno-luce/snapshot";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ forecastId: string; versionId: string }> };

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: "Anno Luce",
    robots: { index: false, follow: false },
  };
}

export default async function AnnoLuceVersionPage({ params }: Props) {
  const { forecastId, versionId } = await params;
  const currentPath = ownedForecastPath(forecastId);

  if (annoLuceFixtureEnabled() && forecastId === FIXTURE_FORECAST_A) {
    const version = fixtureVersions().find((row) => row.id === versionId);
    if (!version) return page(<AnnoLuceMissing kind="missing" />);
    return page(
      <>
        <p className="mb-4 text-sm text-neutral-600 dark:text-neutral-400">
          Versione del {formatItalianDateRome(version.created_at)}. Sola lettura.{" "}
          <Link href={currentPath} className="underline">
            Torna alla stima attuale
          </Link>
        </p>
        <AnnoLuceView
          forecast={fixtureForecast(version.annual_eur ?? 1200, version.best_offer_name ?? "Fisso")}
          expiresAt={version.created_at}
          mode="public"
        />
      </>,
    );
  }

  const user = await getAnnoLuceUser();
  if (!user) {
    redirect(`/anno-luce/accedi?next=${encodeURIComponent(`${currentPath}/v/${versionId}`)}`);
  }

  let owned = null;
  try {
    owned = await ownedForecastByForecastId(forecastId);
  } catch (error) {
    console.error("anno-luce version owner", error instanceof Error ? error.message : "error");
    return page(<AnnoLuceMissing kind="unavailable" />);
  }
  if (!owned || owned.user_id !== user.id) return page(<AnnoLuceMissing kind="missing" />);

  let version = null;
  try {
    version = await forecastVersionForOwner(forecastId, versionId, user.id);
  } catch (error) {
    console.error("anno-luce version", error instanceof Error ? error.message : "error");
    return page(<AnnoLuceMissing kind="unavailable" />);
  }
  if (!version) return page(<AnnoLuceMissing kind="missing" />);

  const loaded = await loadAnnoLuceSnapshot(version.snapshot_id);
  if (loaded.status !== "ok") {
    return page(
      <AnnoLuceMissing
        kind={loaded.status === "expired" ? "expired" : loaded.status === "unavailable" ? "unavailable" : "missing"}
      />,
    );
  }

  return page(
    <>
      <p className="mb-4 text-sm text-neutral-600 dark:text-neutral-400">
        Versione del {formatItalianDateRome(version.created_at)}. Sola lettura.{" "}
        <Link href={currentPath} className="underline">
          Torna alla stima attuale
        </Link>
      </p>
      <AnnoLuceView forecast={loaded.row.payload} expiresAt={loaded.row.expires_at} mode="public" />
    </>,
  );
}

function page(children: React.ReactNode) {
  return (
    <SignupProvider>
      <div className="flex min-h-full flex-1 flex-col bg-background font-sans text-foreground">
        <Header />
        <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 pb-16 pt-10 sm:px-6 sm:pt-12">
          {children}
          <AnnoLuceShareClose />
        </main>
        <Footer />
      </div>
    </SignupProvider>
  );
}
