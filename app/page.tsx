import type { Metadata } from "next";
import { OfferteModule } from "@/components/offerte/OfferteModule";
import { AiConnectBanner } from "@/components/AiConnectBanner";
import { CerSignupProvider } from "@/components/cer/CerSignupProvider";
import { Header } from "@/components/Header";
import { RotatingAction } from "@/components/RotatingAction";
import { SignupProvider } from "@/components/SignupForm";
import { DailyInsight } from "@/components/DailyInsight";
import { Faq, FAQ_TOMORROW_ID, FAQ_TOMORROW_Q } from "@/components/Faq";
import { Footer } from "@/components/Footer";
import { TernaStats } from "@/components/TernaStats";
import { homeAnswerSlides } from "@/lib/answers/home-slides";
import { latestAnswers } from "@/lib/answers/store";
import { loadZoneAvgSeries, loadZoneHome } from "@/lib/zone-home";
import type { ZoneAvgSeries } from "@/lib/zone-home-types";
import { loadItalyMix, loadItalyMixDays } from "@/lib/generation/load";
import type { MixDayPoint } from "@/lib/generation/types";
import {
  LLMS_TXT_URL,
  MCP_DOCS_URL,
  MCP_ENDPOINT_URL,
  MCP_SITE_URL,
} from "@/lib/mcp/connect-prompt";
import {
  DEFAULT_REGION,
  dateFromParam,
  regionFromParam,
  zoneForRegion,
} from "@/lib/market-zones";

export const revalidate = 7200;

export const metadata: Metadata = {
  alternates: {
    types: { "text/plain": [{ url: "/llms.txt", title: "llms.txt" }] },
  },
};

const JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": `${MCP_SITE_URL}/#website`,
      url: `${MCP_SITE_URL}/`,
      name: "Kilowatt e Banane",
      inLanguage: "it-IT",
      description:
        "Informazioni e strumenti per risparmiare sulla bolletta. Gratis.",
    },
    {
      "@type": "WebAPI",
      "@id": `${MCP_SITE_URL}/#mcp`,
      name: "Kilowatt e Banane MCP",
      description:
        "Server MCP (Streamable HTTP, nessuna chiave) con i prezzi dell'energia all'ingrosso in Italia, le offerte luce più convenienti per un CAP e gli avvisi quando ne esce una migliore.",
      url: MCP_ENDPOINT_URL,
      documentation: MCP_DOCS_URL,
      isPartOf: { "@id": `${MCP_SITE_URL}/#website` },
      subjectOf: { "@type": "DigitalDocument", name: "llms.txt", url: LLMS_TXT_URL },
    },
  ],
};

export default async function Home({ searchParams }: PageProps<"/">) {
  const params = await searchParams;
  const initialRegion =
    regionFromParam(params.regione) ?? DEFAULT_REGION;
  const initialZone = zoneForRegion(initialRegion) ?? "IT-North";
  const initialDate = dateFromParam(params.giorno);
  const [initialHome, initialZoneAvgs, answerRows] = await Promise.all([
    loadZoneHome(initialZone, initialDate).catch(() => undefined),
    loadZoneAvgSeries().catch(() => [] as ZoneAvgSeries[]),
    latestAnswers().catch(() => []),
  ]);
  const homeSlides = homeAnswerSlides(answerRows);
  let initialMix;
  try {
    initialMix = await loadItalyMix(initialDate ?? initialHome?.date ?? undefined);
  } catch {
    initialMix = null;
  }
  let initialMixDays: MixDayPoint[] = [];
  try {
    initialMixDays = await loadItalyMixDays();
  } catch {
    initialMixDays = [];
  }

  return (
    <SignupProvider>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD).replace(/</g, "\\u003c") }}
      />
      <CerSignupProvider>
      <div className="flex min-h-full flex-1 flex-col bg-background font-sans text-foreground">
        <Header />

        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-1 pb-16 pt-12 sm:px-6 sm:pt-16">
          <section className="flex flex-col items-center text-center">
            <AiConnectBanner className="mb-6" homeCarousel slides={homeSlides} />

            <h1 className="w-full text-balance text-center text-3xl font-semibold leading-tight tracking-tight sm:text-4xl md:text-5xl md:leading-[1.15]">
              <RotatingAction />
            </h1>

            <p className="mt-6 max-w-xl text-pretty text-base leading-relaxed text-neutral-600 sm:text-lg dark:text-neutral-400">
              Informazioni e strumenti per risparmiare sulla bolletta. Gratis.
            </p>

            <a
              href={`#${FAQ_TOMORROW_ID}`}
              className="mt-5 inline-flex max-w-full items-center rounded-full border border-neutral-200 bg-neutral-100 px-3 py-1 text-left text-xs text-neutral-600 transition-colors hover:border-neutral-300 hover:bg-neutral-200/80 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400 dark:hover:border-neutral-700 dark:hover:bg-neutral-800"
            >
              😯{FAQ_TOMORROW_Q.toLowerCase()}?
            </a>
          </section>

          <div className="mt-10 w-full sm:mt-12">
            <DailyInsight
              initialRegion={initialRegion}
              initialZone={initialZone}
              initialDate={initialDate ?? initialHome?.date ?? undefined}
              initialHome={initialHome}
              initialMix={initialMix}
              initialMixDays={initialMixDays}
              initialZoneAvgs={initialZoneAvgs}
            />
          </div>

          <div className="mt-16 hidden w-full sm:mt-20">
            <OfferteModule />
          </div>

          <div className="mt-16 empty:hidden sm:mt-20">
            <TernaStats />
          </div>

          <div className="mt-16 sm:mt-20">
            <Faq />
          </div>
        </main>

        <Footer />
      </div>
      </CerSignupProvider>
    </SignupProvider>
  );
}
