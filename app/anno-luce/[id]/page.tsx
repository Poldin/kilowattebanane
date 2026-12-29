import type { Metadata } from "next";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { SignupProvider } from "@/components/SignupForm";
import { AnnoLuceOwnerSettings } from "@/components/anno-luce/AnnoLuceOwnerSettings";
import { AnnoLuceShareClose } from "@/components/anno-luce/AnnoLuceShareClose";
import { AnnoLuceMissing, AnnoLuceView } from "@/components/anno-luce/AnnoLuceView";
import { decideSnapshotAccess } from "@/lib/anno-luce/access";
import { ownedForecastBySnapshot } from "@/lib/anno-luce/account";
import { getAnnoLuceUser } from "@/lib/anno-luce/auth";
import { formatItalianDateTimeRome } from "@/lib/anno-luce/frequency";
import { loadAnnoLuceSnapshot } from "@/lib/anno-luce/snapshot";
import { publicSubscriptionForSnapshot } from "@/lib/anno-luce/subscription";
import { publicSiteUrl } from "@/lib/app-url";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  return {
    title: "Anno Luce",
    description: "Previsione a 12 mesi di flusso energetico e flusso di cassa.",
    robots: { index: false, follow: false },
    alternates: { canonical: `${publicSiteUrl()}/anno-luce/${id}` },
  };
}

export default async function AnnoLucePage({ params }: Props) {
  const { id } = await params;
  const user = await getAnnoLuceUser();
  let owned = null;
  try {
    owned = await ownedForecastBySnapshot(id);
  } catch (error) {
    console.error("anno-luce owner lookup", error instanceof Error ? error.message : "error");
  }
  const access = decideSnapshotAccess({
    owned: owned ? { forecastId: owned.id, userId: owned.user_id } : null,
    viewerUserId: user?.id ?? null,
  });

  const [loaded, monthly] = await Promise.all([
    access.kind === "denied" ? Promise.resolve({ status: "missing" as const }) : loadAnnoLuceSnapshot(id),
    access.kind === "anonymous" ? publicSubscriptionForSnapshot(id) : Promise.resolve(null),
  ]);

  const nextUpdateAt =
    access.kind === "owner" && owned
      ? owned.next_update_at
      : (monthly?.nextUpdateAt ?? null);

  return (
    <SignupProvider>
      <div className="flex min-h-full flex-1 flex-col bg-background font-sans text-foreground">
        <Header />
        <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 pb-16 pt-10 sm:px-6 sm:pt-12">
          {loaded.status === "ok" ? (
            <>
              <AnnoLuceView
                snapshotId={id}
                forecast={loaded.row.payload}
                expiresAt={loaded.row.expires_at}
                nextUpdateAt={nextUpdateAt}
                mode={access.kind === "owner" ? "owner" : "anonymous"}
                forecastId={owned?.id ?? null}
                publicShareUrl={
                  owned?.public_share_id ? `${publicSiteUrl()}/anno-luce/p/${owned.public_share_id}` : null
                }
              />
              {access.kind === "owner" && owned ? (
                <>
                  <p className="mt-4 text-sm text-neutral-500">
                    Prossimo aggiornamento: {formatItalianDateTimeRome(owned.next_update_at)}
                  </p>
                  <AnnoLuceOwnerSettings
                    forecastId={owned.id}
                    nextUpdateAt={owned.next_update_at}
                    frequency={owned.update_frequency}
                    notifyEmail={owned.notify_email}
                    hasWebhook={Boolean(owned.webhook_url)}
                    publicShareUrl={
                      owned.public_share_id ? `${publicSiteUrl()}/anno-luce/p/${owned.public_share_id}` : null
                    }
                  />
                </>
              ) : null}
            </>
          ) : (
            <AnnoLuceMissing
              kind={loaded.status === "expired" ? "expired" : loaded.status === "unavailable" ? "unavailable" : "missing"}
            />
          )}
          <AnnoLuceShareClose />
        </main>
        <Footer />
      </div>
    </SignupProvider>
  );
}
