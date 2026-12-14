import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { OfferTable } from "@/components/answers/AnswerTables";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { SignupProvider } from "@/components/SignupForm";
import {
  ANSWER_PROFILE,
  ANSWER_SLUGS,
  answerPath,
  answerQuestion,
  euro,
  italianDate,
  isAnswerSlug,
  type AnswerQuestion,
} from "@/lib/answers/questions";
import { answerWeekBefore, latestAnswer } from "@/lib/answers/store";
import type { AnswerRow } from "@/lib/answers/types";
import { answerFaq, resultOf, weekDelta } from "@/lib/answers/view";
import { publicSiteUrl } from "@/lib/app-url";
import { loadForPrerender } from "@/lib/build-fallback";
import { romeToday } from "@/lib/day-ahead-query";

export const revalidate = 3600;
export const dynamicParams = false;

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return ANSWER_SLUGS.map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const q = answerQuestion(slug);
  if (!q) return {};
  return {
    title: q.question,
    description: q.description,
    alternates: { canonical: publicSiteUrl() + answerPath(q.slug) },
  };
}

async function loadPage(q: AnswerQuestion) {
  const row = await latestAnswer(q.slug);
  const prev = row ? await answerWeekBefore(row) : null;
  return { row, prev };
}

function AnswerBody({ row }: { row: AnswerRow }) {
  const r = resultOf(row);
  if (row.question_slug === "offerta-luce-piu-conveniente-oggi") {
    const top = r.top ?? [];
    if (top.length === 0) return null;
    return <OfferTable caption="Le 5 offerte luce più convenienti per la famiglia tipo" offers={top.map((offer) => ({ offer }))} />;
  }
  if (row.question_slug === "luce-fisso-o-variabile") {
    const rows = [
      r.best_fixed ? { label: "Fisso", offer: r.best_fixed } : null,
      r.best_variable ? { label: "Variabile", offer: r.best_variable } : null,
    ].filter((x): x is { label: string; offer: NonNullable<typeof r.best_fixed> } => x != null);
    if (rows.length === 0) return null;
    return (
      <>
        <OfferTable caption="Migliore offerta a prezzo fisso e a prezzo variabile" firstColumn="Tipo" offers={rows} />
        {r.difference_eur != null && r.cheaper && r.cheaper !== "equal" ? (
          <p className="mt-3 text-sm text-neutral-600 dark:text-neutral-400">
            Differenza: {euro(r.difference_eur)} € l&apos;anno a favore del {r.cheaper === "fixed" ? "fisso" : "variabile"}
            {r.counts ? " (offerte confrontate: " + euro(r.counts.fixed) + " a prezzo fisso, " + euro(r.counts.variable) + " a prezzo variabile)" : ""}.
          </p>
        ) : null}
      </>
    );
  }
  const label = r.supplier ?? "";
  const rows: { label: string; offer: NonNullable<typeof r.market_best>; eur?: number; note?: string | null }[] = [];
  if (r.best_supplier_offer) rows.push({ label: "Migliore " + label + " (" + r.best_supplier_offer.rank + "ª)", offer: r.best_supplier_offer });
  if (r.market_best) rows.push({ label: "Più conveniente del mercato", offer: r.market_best });
  if (r.best_with_gas?.annual_eur_with_gas != null) {
    rows.push({ label: label + " con gas", offer: r.best_with_gas, eur: r.best_with_gas.annual_eur_with_gas, note: r.best_with_gas.with_gas_note });
  }
  const others = (r.supplier_top ?? []).slice(1);
  return (
    <>
      {rows.length > 0 ? <OfferTable caption={"Migliore offerta " + label + " e più conveniente del mercato"} firstColumn="" offers={rows} /> : null}
      {others.length > 0 ? (
        <>
          <h2 className="mt-10 text-xl font-semibold tracking-tight">Le altre offerte {label} più convenienti</h2>
          <OfferTable caption={"Altre offerte " + label} offers={others.map((offer) => ({ offer }))} />
        </>
      ) : null}
    </>
  );
}

export default async function AnswerPage({ params }: Props) {
  const { slug } = await params;
  if (!isAnswerSlug(slug)) notFound();
  const q = answerQuestion(slug)!;
  const data = await loadForPrerender("domande/" + slug, () => loadPage(q));
  const row = data?.row ?? null;
  const prev = data?.prev ?? null;
  const url = publicSiteUrl() + answerPath(q.slug);
  const faq = row ? answerFaq(row) : [];
  const delta = row ? weekDelta(row, prev) : null;
  const stale = row != null && row.answer_date !== romeToday();
  const compareUrl = "/offer-compare?cap=" + ANSWER_PROFILE.cap;

  const jsonLd = row
    ? {
        "@context": "https://schema.org",
        "@graph": [
          {
            "@type": "WebPage",
            "@id": url,
            url,
            name: q.question,
            description: q.description,
            inLanguage: "it-IT",
            dateModified: row.computed_at,
            isPartOf: { "@type": "WebSite", name: "kilowatt e banane", url: publicSiteUrl() },
            publisher: { "@type": "Organization", name: "kilowatt e banane", url: publicSiteUrl() },
          },
          {
            "@type": "FAQPage",
            "@id": url + "#faq",
            dateModified: row.computed_at,
            mainEntity: [{ q: q.question, a: row.answer_text }, ...faq].map((item) => ({
              "@type": "Question",
              name: item.q,
              acceptedAnswer: { "@type": "Answer", text: item.a },
            })),
          },
        ],
      }
    : null;

  return (
    <SignupProvider>
      <div className="flex min-h-full flex-1 flex-col bg-background font-sans text-foreground">
        <Header />
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pb-16 pt-10 sm:px-6 sm:pt-12">
          {jsonLd ? (
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
          ) : null}
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            <Link className="underline" href="/domande">
              Domande frequenti
            </Link>
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">{q.question}</h1>
          {row ? (
            <p className="mt-2 text-sm text-neutral-500 dark:text-neutral-400">
              aggiornato al <time dateTime={row.computed_at}>{italianDate(row.answer_date)}</time>
              {stale ? " · il calcolo di oggi non è ancora disponibile, questo è l'ultimo" : ""}
            </p>
          ) : null}

          {row ? (
            <>
              <p className="mt-6 text-pretty text-lg leading-relaxed text-foreground sm:text-xl">{row.answer_text}</p>
              {delta ? <p className="mt-3 text-sm text-neutral-600 dark:text-neutral-400">{delta}</p> : null}
              <AnswerBody row={row} />
              <p className="mt-4 text-sm text-neutral-600 dark:text-neutral-400">
                I tuoi consumi sono diversi?{" "}
                <Link className="text-foreground underline" href={compareUrl}>
                  Confronta le offerte con i tuoi kWh e il tuo CAP
                </Link>
                .
              </p>

              <h2 className="mt-10 text-xl font-semibold tracking-tight">Come calcoliamo</h2>
              <p className="mt-3 text-pretty text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                {row.source_note} Stesso calcolo del confronto offerte e del server MCP di kilowatt e banane. È una stima,
                non una consulenza.
              </p>

              {faq.length > 0 ? (
                <section aria-labelledby="faq-heading" className="mt-10 border-t border-neutral-200 pt-8 dark:border-neutral-800">
                  <h2 id="faq-heading" className="text-xl font-semibold tracking-tight">
                    Domande
                  </h2>
                  <dl className="mt-6 space-y-6">
                    {faq.map((item) => (
                      <div key={item.q}>
                        <dt className="text-sm font-medium text-foreground">{item.q}</dt>
                        <dd className="mt-1.5 text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">{item.a}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ) : null}
            </>
          ) : (
            <p className="mt-6 text-base text-neutral-600 dark:text-neutral-400">
              La risposta non è ancora disponibile. Intanto puoi{" "}
              <Link className="text-foreground underline" href={compareUrl}>
                confrontare le offerte
              </Link>
              .
            </p>
          )}

          <section className="mt-10 rounded-lg border border-neutral-200 p-5 dark:border-neutral-800">
            <h2 className="text-lg font-semibold tracking-tight">Ricevi i prezzi della luce ogni giorno</h2>
            <p className="mt-2 text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
              Una mail al giorno con i prezzi all&apos;ingrosso di domani per la tua zona e le ore in cui conviene consumare.
              Oppure attiva un avviso quando esce un&apos;offerta migliore della tua.
            </p>
            <div className="mt-4 flex flex-wrap gap-3 text-sm">
              <Link className="rounded-full bg-foreground px-4 py-2 font-medium text-background" href="/#iscriviti">
                Iscriviti alla mail quotidiana
              </Link>
              <Link className="rounded-full border border-neutral-300 px-4 py-2 font-medium dark:border-neutral-700" href={compareUrl}>
                Avvisami per un&apos;offerta migliore
              </Link>
            </div>
          </section>
        </main>
        <Footer />
      </div>
    </SignupProvider>
  );
}
