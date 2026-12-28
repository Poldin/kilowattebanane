import type { Metadata } from "next";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { SignupProvider } from "@/components/SignupForm";
import { AnnoLuceBrand } from "@/components/anno-luce/AnnoLuceBrand";
import { AnnoLuceConnect } from "@/components/anno-luce/AnnoLuceConnect";
import { AnnoLuceCopyPrompt } from "@/components/anno-luce/AnnoLuceCopyPrompt";
import { AnnoLucePreview } from "@/components/anno-luce/AnnoLucePreview";
import { publicSiteUrl } from "@/lib/app-url";

const title = "Anno Luce";
const description =
  "Stima quanto spenderai di luce nei prossimi 12 mesi e se ti conviene cambiare offerta.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${publicSiteUrl()}/anno-luce` },
  openGraph: {
    title: `${title} · kilowatt e banane`,
    description,
    url: `${publicSiteUrl()}/anno-luce`,
    locale: "it_IT",
    type: "website",
    siteName: "kilowatt e banane",
  },
};

export default function AnnoLuceLandingPage() {
  return (
    <SignupProvider>
      <div className="flex min-h-full flex-1 flex-col bg-background font-sans text-foreground">
        <Header />
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pb-16 pt-10 sm:px-6 sm:pt-12">
          <header>
            <h1 className="text-4xl leading-none sm:text-5xl">
              <AnnoLuceBrand />
            </h1>
            <p className="mt-4 max-w-xl text-pretty text-base leading-relaxed text-neutral-600 sm:text-lg dark:text-neutral-400">
              Stima quanto spenderai di luce nei prossimi 12 mesi e se ti conviene cambiare offerta.
            </p>
          </header>

          <div className="mt-6">
            <AnnoLuceCopyPrompt />
            <AnnoLuceConnect />
          </div>

          <section className="mt-12" aria-labelledby="anno-luce-steps">
            <h2 id="anno-luce-steps" className="text-xl font-semibold tracking-tight">
              Come si usa
            </h2>
            <ol className="mt-4 space-y-4">
              <li className="flex gap-3">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-neutral-900 text-xs font-semibold text-yellow-50 dark:bg-neutral-100 dark:text-neutral-900">
                  1
                </span>
                <p className="text-pretty text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
                  Copia il prompt.
                </p>
              </li>
              <li className="flex gap-3">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-neutral-900 text-xs font-semibold text-yellow-50 dark:bg-neutral-100 dark:text-neutral-900">
                  2
                </span>
                <p className="text-pretty text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
                  Incollalo nel tuo assistente AI e rispondi alle domande, oppure carica una bolletta.
                </p>
              </li>
              <li className="flex gap-3">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-neutral-900 text-xs font-semibold text-yellow-50 dark:bg-neutral-100 dark:text-neutral-900">
                  3
                </span>
                <p className="text-pretty text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
                  Apri la tua pagina Anno Luce.
                </p>
              </li>
            </ol>
          </section>

          <section className="mt-12" aria-labelledby="anno-luce-preview">
            <h2 id="anno-luce-preview" className="text-xl font-semibold tracking-tight">
              La pagina risultato
            </h2>
            <AnnoLucePreview />
          </section>

          <section className="mt-12" aria-labelledby="anno-luce-method">
            <h2 id="anno-luce-method" className="text-xl font-semibold tracking-tight">
              Come funziona la stima
            </h2>
            <p className="mt-3 text-pretty text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
              Le offerte arrivano dal Portale Offerte di ARERA. I prezzi delle offerte variabili sono
              stimati sulla curva forward/futures, quindi possono cambiare. Il link al risultato è
              anonimo e scade dopo 30 giorni.
            </p>
          </section>
        </main>
        <Footer />
      </div>
    </SignupProvider>
  );
}
