import type { Metadata } from "next";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { CerExplainer, CerSchema } from "@/components/cer/CerExplainer";
import { CerFaq } from "@/components/cer/CerFaq";
import { CerShareBlock } from "@/components/cer/CerShareBlock";
import { CerItalyMap } from "@/components/cer/CerItalyMap";
import { CerShowcaseBanner } from "@/components/cer/CerShowcaseBanner";
import { CerWhoCanJoin } from "@/components/cer/CerWhoCanJoin";
import { CerWhyJoin } from "@/components/cer/CerWhyJoin";
import { PodBanner } from "@/components/cer/PodBanner";
import { CerSignupProvider } from "@/components/cer/CerSignupProvider";
import { SignupProvider } from "@/components/SignupForm";
import { publicSiteUrl } from "@/lib/app-url";
import { GSE_MAPPA_URL } from "@/lib/cer/public-types";
import { loadCerStats } from "@/lib/cer/stats";
import { loadForPrerender } from "@/lib/build-fallback";

export const revalidate = 86400;

export const metadata: Metadata = {
  title: "Comunità energetiche rinnovabili (CER)",
  description:
    "Scopri la tua cabina primaria con il POD, quante comunità energetiche ci sono in Italia e come funziona una CER.",
  alternates: { canonical: `${publicSiteUrl()}/comunita-energetiche` },
};

export default async function ComunitaEnergetichePage() {
  const stats = await loadForPrerender("comunita-energetiche", loadCerStats);

  return (
    <SignupProvider>
      <CerSignupProvider>
        <div className="flex min-h-full flex-1 flex-col bg-background font-sans text-foreground">
          <Header />
          <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-1 pb-16 pt-10 sm:px-6 sm:pt-12">
            <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
              Comunità energetiche rinnovabili (CER)
            </h1>
            <CerSchema />
            <PodBanner />
            <CerWhoCanJoin />
            {stats && stats.cer > 0 ? <CerShowcaseBanner count={stats.cer} /> : null}
            {stats && stats.regioni.length > 0 ? (
              <CerItalyMap regions={stats.regioni} total={stats.total} showTable={false} />
            ) : null}
            <CerExplainer />
            <CerWhyJoin />
            <CerFaq />
            <CerShareBlock className="mt-14 sm:mt-16" />
          </main>
          <Footer />
        </div>
      </CerSignupProvider>
    </SignupProvider>
  );
}
