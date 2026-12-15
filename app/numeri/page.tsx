import type { Metadata } from "next";
import Link from "next/link";
import { loadForPrerender } from "@/lib/build-fallback";
import { publicSiteUrl } from "@/lib/app-url";
import { getPlatformStats, italianLongDate, type PlatformStats } from "@/lib/stats/platform";

export const revalidate = 86400;

export const metadata: Metadata = {
  title: "Numeri della piattaforma",
  description: "I numeri di kilowatt e banane, pubblici e aggiornati ogni giorno: offerte monitorate, risposte calcolate, uso dell'MCP.",
  alternates: { canonical: publicSiteUrl() + "/numeri" },
};

const nf = new Intl.NumberFormat("it-IT");

type Item = { value: string; label: string };

function sections(s: PlatformStats): { title: string; items: Item[] }[] {
  return [
    {
      title: "Copertura",
      items: [
        { value: nf.format(s.offers_live), label: "offerte luce monitorate oggi" },
        { value: nf.format(s.suppliers), label: "fornitori" },
        { value: s.last_import_date ? italianLongDate(s.last_import_date + "T12:00:00Z") : "—", label: "ultimo import ARERA" },
      ],
    },
    {
      title: "Lavoro fatto",
      items: [
        { value: nf.format(s.answers_total), label: "risposte calcolate" },
        { value: nf.format(s.answers_days), label: "giorni coperti dalle risposte" },
        { value: nf.format(s.discounts_analyzed), label: "sconti analizzati" },
        { value: nf.format(s.update_streak_days), label: "giorni consecutivi di aggiornamento" },
      ],
    },
    {
      title: "Uso MCP · ultimi 30 giorni",
      items: [
        { value: nf.format(s.mcp_requests_30d), label: "richieste, test nostri esclusi" },
        { value: nf.format(s.mcp_tool_calls_30d), label: "chiamate agli strumenti" },
        { value: nf.format(s.mcp_clients_30d), label: "client AI che li hanno usati" },
        { value: nf.format(s.active_alerts), label: "avvisi attivi" },
      ],
    },
  ];
}

export default async function NumeriPage() {
  const stats = await loadForPrerender("numeri", getPlatformStats);

  return (
    <div className="min-h-full flex-1 bg-black font-sans text-neutral-100">
      <main className="mx-auto w-full max-w-4xl px-6 py-14 sm:py-20">
        <Link href="/" className="text-sm text-neutral-500 transition-colors hover:text-neutral-200">
          kilowatt e banane
        </Link>
        <h1 className="mt-10 text-sm font-medium text-neutral-400">Numeri</h1>
        {stats ? (
          <>
            {sections(stats).map((section) => (
              <section key={section.title} className="mt-14" aria-label={section.title}>
                <h2 className="border-b border-neutral-800 pb-3 text-xs uppercase tracking-widest text-neutral-500">{section.title}</h2>
                <dl className="mt-8 grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-3">
                  {section.items.map((item) => (
                    <div key={item.label}>
                      <dd className="text-4xl font-semibold tabular-nums tracking-tight text-white sm:text-5xl">{item.value}</dd>
                      <dt className="mt-2 text-sm text-neutral-500">{item.label}</dt>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
            <p className="mt-16 text-xs text-neutral-600">aggiornato al {italianLongDate(stats.generated_at)}</p>
          </>
        ) : (
          <p className="mt-14 text-neutral-500">Numeri non disponibili al momento.</p>
        )}
      </main>
    </div>
  );
}
