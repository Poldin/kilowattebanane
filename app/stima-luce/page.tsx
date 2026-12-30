import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { SignupProvider } from "@/components/SignupForm";
import { AnnoLuceBrand } from "@/components/anno-luce/AnnoLuceBrand";
import { AnnoLuceConnect } from "@/components/anno-luce/AnnoLuceConnect";
import { AnnoLuceCopyPrompt } from "@/components/anno-luce/AnnoLuceCopyPrompt";
import { AnnoLuceLandingVideo } from "@/components/anno-luce/AnnoLuceLandingVideo";
import { AnnoLuceMarketBand } from "@/components/anno-luce/AnnoLuceMarketBand";
import { AnnoLucePreview } from "@/components/anno-luce/AnnoLucePreview";
import { AnnoLuceShareClose } from "@/components/anno-luce/AnnoLuceShareClose";
import { AnnoLuceSupplierBand } from "@/components/anno-luce/AnnoLuceSupplierBand";
import { AnnoLuceText } from "@/components/anno-luce/AnnoLuceText";
import { getAnnoLuceUser } from "@/lib/anno-luce/auth";
import {
  ANNO_LUCE_LANDING_ASSISTANT,
  ANNO_LUCE_LANDING_EXAMPLE_TITLE,
  ANNO_LUCE_LANDING_FAQ,
  ANNO_LUCE_LANDING_FAQ_TITLE,
  ANNO_LUCE_LANDING_HEADING,
  ANNO_LUCE_LANDING_INTRO,
  ANNO_LUCE_LANDING_PRICE,
  ANNO_LUCE_LANDING_START,
  annoLuceLandingMarkdown,
} from "@/lib/anno-luce/landing-copy";
import { loadLandingMarketItems } from "@/lib/anno-luce/landing-market-load";
import { loadLandingSupplierNames } from "@/lib/anno-luce/landing-suppliers";
import { landingPreviewWindow } from "@/lib/anno-luce/window";
import { publicSiteUrl } from "@/lib/app-url";

export const dynamic = "force-dynamic";

const title = "Stima Luce";
const description =
  "Quanto ti costerà la luce nei prossimi 12 mesi? Stima Luce by Kilowatt e Banane calcola la tua spesa mese per mese e ti dice se restare con la tua offerta o cambiarla.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${publicSiteUrl()}/stima-luce` },
  openGraph: {
    title: "Stima Luce by Kilowatt e Banane",
    description,
    url: `${publicSiteUrl()}/stima-luce`,
    locale: "it_IT",
    type: "website",
    siteName: "kilowatt e banane",
  },
};

export default async function AnnoLuceLandingPage() {
  await connection();
  const preview = landingPreviewWindow();
  const [user, supplierNames, marketItems] = await Promise.all([
    getAnnoLuceUser(),
    loadLandingSupplierNames(),
    loadLandingMarketItems(),
  ]);
  const bannerHref = user ? "/stima-luce/account" : "/stima-luce/accedi?tab=registrati";
  const pageUrl = `${publicSiteUrl()}/stima-luce`;
  const copyText = annoLuceLandingMarkdown({ pageUrl, preview });

  return (
    <SignupProvider>
      <div className="flex min-h-full flex-1 flex-col overflow-x-clip bg-background font-sans text-foreground">
        <Header accountSignedIn={Boolean(user)} />
        <Link
          href={bannerHref}
          className="block w-full bg-[#F5D547] px-4 py-2 text-center text-sm font-medium leading-snug text-[#111111] transition-opacity hover:opacity-90 sm:py-2.5"
        >
          <AnnoLuceText text="I primi 100 profili registrati hanno Stima Luce gratis per sempre." />{" "}
          <span className="font-semibold underline decoration-[#111111]/60 underline-offset-2">
            Registrati!
          </span>
        </Link>
        <AnnoLuceLandingVideo />
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pb-16 pt-8 sm:px-6 sm:pt-10">
          <header>
            <p className="text-[2.35rem] leading-none sm:text-5xl">
              <AnnoLuceBrand lockup />
            </p>
            <h1 className="mt-5 max-w-xl text-balance text-3xl font-semibold tracking-tight sm:text-4xl">
              {ANNO_LUCE_LANDING_HEADING}
            </h1>
            <div className="mt-4 max-w-xl space-y-4 text-pretty text-base leading-relaxed text-neutral-600 sm:text-lg dark:text-neutral-400">
              <p>{ANNO_LUCE_LANDING_INTRO.dependsOn}</p>
              <ol className="list-decimal space-y-1 pl-5">
                {ANNO_LUCE_LANDING_INTRO.factors.map((factor) => (
                  <li key={factor}>{factor}</li>
                ))}
              </ol>
              <p>
                <AnnoLuceText text={ANNO_LUCE_LANDING_INTRO.help} />
              </p>
            </div>
            <Link
              href={bannerHref}
              className="mt-6 inline-flex w-full items-center justify-center rounded-full bg-neutral-900 px-5 py-3 text-sm font-semibold text-yellow-50 transition-opacity hover:opacity-90 sm:w-auto dark:bg-neutral-100 dark:text-neutral-900"
            >
              Registrati e inizia
            </Link>
          </header>

          {supplierNames.length > 0 ? (
            <div className="mt-10">
              <AnnoLuceSupplierBand names={supplierNames} />
            </div>
          ) : null}

          <section className={supplierNames.length > 0 ? "mt-10" : "mt-12"} aria-labelledby="anno-luce-assistant">
            <h2 id="anno-luce-assistant" className="text-xl font-semibold tracking-tight">
              {ANNO_LUCE_LANDING_ASSISTANT.title}
            </h2>
            <p className="mt-3 text-pretty text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
              <AnnoLuceText text={ANNO_LUCE_LANDING_ASSISTANT.body} />
            </p>
            <p className="mt-4 text-pretty text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
              {ANNO_LUCE_LANDING_ASSISTANT.copyHint}
            </p>
            <div className="mt-6">
              <AnnoLuceCopyPrompt />
            </div>
          </section>

          <section className="mt-12" aria-labelledby="anno-luce-preview">
            <h2 id="anno-luce-preview" className="text-xl font-semibold tracking-tight">
              {ANNO_LUCE_LANDING_EXAMPLE_TITLE}
            </h2>
            <AnnoLucePreview preview={preview} />
          </section>

          <section id="anno-luce-start" className="mt-12 scroll-mt-20" aria-labelledby="anno-luce-start-title">
            <h2 id="anno-luce-start-title" className="text-xl font-semibold tracking-tight">
              {ANNO_LUCE_LANDING_START.title}
            </h2>
            <ol className="mt-4 space-y-4">
              {ANNO_LUCE_LANDING_START.steps.map((step, index) => (
                <li key={step} className="flex gap-3">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-neutral-900 text-xs font-semibold text-yellow-50 dark:bg-neutral-100 dark:text-neutral-900">
                    {index + 1}
                  </span>
                  <p className="text-pretty text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
                    {index === 2 ? <AnnoLuceText text={step} /> : step}
                  </p>
                </li>
              ))}
            </ol>
            <div className="mt-6">
              <AnnoLuceCopyPrompt />
            </div>
            <AnnoLuceConnect />
          </section>

          <section className="mt-12" aria-labelledby="anno-luce-price">
            <h2 id="anno-luce-price" className="text-xl font-semibold tracking-tight">
              {ANNO_LUCE_LANDING_PRICE.title}
            </h2>
            <p className="mt-3 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
              <span className="text-2xl font-semibold tabular-nums tracking-tight">
                <AnnoLuceText text={ANNO_LUCE_LANDING_PRICE.amount} />
              </span>
              <span className="text-sm text-neutral-500 dark:text-neutral-400">
                {ANNO_LUCE_LANDING_PRICE.vat}
              </span>
            </p>
            <p className="mt-2 text-pretty text-base font-medium tracking-tight">
              {ANNO_LUCE_LANDING_PRICE.assurance}
            </p>
            <p className="mt-3 max-w-xl text-pretty text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
              <AnnoLuceText text={ANNO_LUCE_LANDING_PRICE.includes} />
            </p>
          </section>

          {marketItems.length > 0 ? (
            <div className="mt-12">
              <AnnoLuceMarketBand items={marketItems} />
            </div>
          ) : null}

          <section className={marketItems.length > 0 ? "mt-10" : "mt-12"} aria-labelledby="anno-luce-faq">
            <h2 id="anno-luce-faq" className="text-xl font-semibold tracking-tight">
              {ANNO_LUCE_LANDING_FAQ_TITLE}
            </h2>
            <div className="mt-4 divide-y divide-neutral-200 border-y border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
              {ANNO_LUCE_LANDING_FAQ.map((item) => (
                <details key={item.question} className="group py-3">
                  <summary className="cursor-pointer list-none text-base font-medium tracking-tight marker:content-none [&::-webkit-details-marker]:hidden">
                    <AnnoLuceText text={item.question} />
                  </summary>
                  <p className="mt-2 text-pretty text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
                    <AnnoLuceText text={item.answer} />
                  </p>
                </details>
              ))}
            </div>
          </section>

          <AnnoLuceShareClose copyText={copyText} />
        </main>
        <Footer />
      </div>
    </SignupProvider>
  );
}
