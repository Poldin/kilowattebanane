import type { Metadata } from "next";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { SignupProvider } from "@/components/SignupForm";
import { AnnoLuceShareClose } from "@/components/anno-luce/AnnoLuceShareClose";
import { AnnoLuceMissing, AnnoLuceView } from "@/components/anno-luce/AnnoLuceView";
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
            <AnnoLuceView
              snapshotId={id}
              forecast={loaded.row.payload}
              expiresAt={loaded.row.expires_at}
              nextUpdateAt={monthly?.nextUpdateAt ?? null}
            />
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
