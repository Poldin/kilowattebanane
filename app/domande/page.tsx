import type { Metadata } from "next";
import Link from "next/link";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { SignupProvider } from "@/components/SignupForm";
import { ANSWER_QUESTIONS, answerPath, italianDate } from "@/lib/answers/questions";
import { latestAnswers } from "@/lib/answers/store";
import { publicSiteUrl } from "@/lib/app-url";
import { loadForPrerender } from "@/lib/build-fallback";

export const revalidate = 3600;

export const metadata: Metadata = {
  title: "Domande frequenti sulle offerte luce",
  description:
    "Risposte aggiornate ogni giorno alle domande più frequenti sulle offerte luce: la più conveniente oggi, fisso o variabile, conviene Enel, conviene Octopus. Dati ufficiali del Portale Offerte.",
  alternates: { canonical: publicSiteUrl() + "/domande" },
};

export default async function DomandePage() {
  const rows = (await loadForPrerender("domande", latestAnswers)) ?? [];
  const bySlug = new Map(rows.map((row) => [row.question_slug, row]));

  return (
    <SignupProvider>
      <div className="flex min-h-full flex-1 flex-col bg-background font-sans text-foreground">
        <Header />
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pb-16 pt-10 sm:px-6 sm:pt-12">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Domande frequenti sulle offerte luce</h1>
          <p className="mt-4 text-pretty text-base leading-relaxed text-neutral-600 sm:text-lg dark:text-neutral-400">
            Ogni notte ricalcoliamo la risposta con i dati ufficiali del Portale Offerte, per una famiglia tipo (2.700
            kWh l&apos;anno, 3 kW, residente). Ogni risposta riporta la data del calcolo.
          </p>
          <ul className="mt-8 space-y-4">
            {ANSWER_QUESTIONS.map((q) => {
              const row = bySlug.get(q.slug);
              return (
                <li key={q.slug} className="rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
                  <h2 className="text-lg font-semibold tracking-tight">
                    <Link className="underline" href={answerPath(q.slug)}>
                      {q.question}
                    </Link>
                  </h2>
                  {row ? (
                    <>
                      <p className="mt-2 text-pretty text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                        {row.answer_text}
                      </p>
                      <p className="mt-2 text-xs text-neutral-500">aggiornato al {italianDate(row.answer_date)}</p>
                    </>
                  ) : (
                    <p className="mt-2 text-sm text-neutral-500">Risposta non ancora disponibile.</p>
                  )}
                </li>
              );
            })}
          </ul>
        </main>
        <Footer />
      </div>
    </SignupProvider>
  );
}
