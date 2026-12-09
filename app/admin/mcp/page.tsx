import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { McpAdminLogin } from "@/components/admin/McpAdminLogin";
import { fetchMcpStats, type McpStats } from "@/lib/mcp/metrics";
import { adminAuthConfigured, verifyAdminToken } from "@/lib/offerte/admin-auth";
import { OFFERTE_ADMIN_COOKIE } from "@/lib/offerte/admin-constants";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Uso MCP",
  robots: { index: false, follow: false },
};

const RANGES = [7, 30, 90] as const;
const nf = new Intl.NumberFormat("it-IT");
const dtf = new Intl.DateTimeFormat("it-IT", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Rome",
});

function pct(part: number, total: number) {
  return total > 0 ? `${((part / total) * 100).toFixed(1).replace(".", ",")}%` : "—";
}

function ms(value: number | null) {
  return value == null ? "—" : `${nf.format(Number(value))} ms`;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-sm font-semibold uppercase tracking-[0.12em] text-neutral-500 dark:text-neutral-400">{title}</h2>
      <div className="mt-2 overflow-x-auto">{children}</div>
    </section>
  );
}

function Table({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  if (rows.length === 0) return <p className="text-sm text-neutral-500">Nessun dato.</p>;
  return (
    <table className="w-full text-left text-sm tabular-nums">
      <thead>
        <tr className="border-b border-neutral-200 text-xs text-neutral-500 dark:border-neutral-800">
          {head.map((h, i) => (
            <th key={h} className={`py-1.5 pr-4 font-medium ${i > 0 ? "text-right" : ""}`}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((cells, r) => (
          <tr key={r} className="border-b border-neutral-100 dark:border-neutral-900">
            {cells.map((cell, i) => (
              <td key={i} className={`py-1.5 pr-4 ${i > 0 ? "text-right" : ""}`}>
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-full flex-1 flex-col bg-background font-sans text-foreground">
      <main className="mx-auto w-full max-w-4xl flex-1 px-1 pb-16 pt-10 sm:px-6 sm:pt-12">
        <p className="text-[11px] uppercase tracking-[0.16em] text-neutral-500 dark:text-neutral-400">Admin</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">Uso dell&apos;MCP</h1>
        {children}
      </main>
    </div>
  );
}

function Dashboard({ stats, days }: { stats: McpStats; days: number }) {
  const t = stats.totals;
  const maxDay = Math.max(1, ...stats.days.map((d) => d.calls));
  return (
    <>
      <nav className="mt-4 flex gap-2 text-sm">
        {RANGES.map((r) => (
          <Link
            key={r}
            href={`/admin/mcp?d=${r}`}
            className={`rounded-full border px-3 py-1 ${
              r === days
                ? "border-neutral-900 bg-neutral-900 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-900"
                : "border-neutral-300 dark:border-neutral-700"
            }`}
          >
            {r} giorni
          </Link>
        ))}
      </nav>

      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          ["Richieste", nf.format(t.calls)],
          ["Chiamate tool", nf.format(t.tool_calls)],
          ["Sessioni (giorno)", nf.format(t.sessions)],
          ["Errori", `${nf.format(t.errors)} · ${pct(t.errors, t.calls)}`],
          ["Latenza p50 / p95", `${t.p50 ?? "—"} / ${t.p95 ?? "—"} ms`],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg border border-neutral-200 p-3 dark:border-neutral-800">
            <div className="text-xs text-neutral-500">{label}</div>
            <div className="mt-1 text-lg font-semibold tabular-nums">{value}</div>
          </div>
        ))}
      </div>

      <Section title="Chiamate per giorno">
        <Table
          head={["Giorno", "Richieste", "Errori", "Sessioni", ""]}
          rows={stats.days
            .slice()
            .reverse()
            .map((d) => [
              d.d,
              nf.format(d.calls),
              nf.format(d.errors),
              nf.format(d.sessions),
              <div key={d.d} className="ml-auto h-2 rounded bg-amber-400" style={{ width: `${Math.max(2, (d.calls / maxDay) * 120)}px` }} />,
            ])}
        />
      </Section>

      <Section title="Per tool">
        <Table
          head={["Tool", "Chiamate", "Errori", "% errori", "Vuote", "p50", "p95"]}
          rows={stats.tools.map((x) => [x.tool, nf.format(x.calls), nf.format(x.errors), pct(x.errors, x.calls), nf.format(x.empty), ms(x.p50), ms(x.p95)])}
        />
      </Section>

      <Section title="Per client (clientInfo, altrimenti user-agent)">
        <Table
          head={["Client", "Richieste", "Errori", "Sessioni"]}
          rows={stats.clients.map((x) => [x.client, nf.format(x.calls), nf.format(x.errors), nf.format(x.sessions)])}
        />
      </Section>

      <Section title={`Ricerche senza risultati (${nf.format(stats.empty_total)} totali)`}>
        <Table
          head={["Tool", "CAP", "Volte", "Ultima"]}
          rows={stats.empty_searches.map((x) => [x.tool, x.cap ?? "—", nf.format(x.calls), dtf.format(new Date(x.last))])}
        />
      </Section>

      <div className="grid gap-x-10 sm:grid-cols-2">
        <Section title="CAP più cercati">
          <Table head={["CAP", "Chiamate"]} rows={stats.top_cap.map((x) => [x.cap, nf.format(x.calls)])} />
        </Section>
        <Section title="Zone / regioni più richieste">
          <Table head={["Zona", "Chiamate"]} rows={stats.top_zone.map((x) => [x.zone, nf.format(x.calls)])} />
        </Section>
      </div>

      <Section title="Paesi">
        <Table head={["Paese", "Richieste"]} rows={stats.countries.map((x) => [x.country, nf.format(x.calls)])} />
      </Section>

      <Section title="Ultimi errori">
        <Table
          head={["Quando", "Cosa", "Errore", "ms", "Client", "Parametri"]}
          rows={stats.recent_errors.map((x) => [
            dtf.format(new Date(x.ts)),
            x.what,
            x.err ?? "—",
            nf.format(x.ms),
            x.client,
            <code key={x.ts} className="block max-w-[260px] truncate text-left text-xs">
              {x.args ? JSON.stringify(x.args) : "—"}
            </code>,
          ])}
        />
      </Section>
    </>
  );
}

export default async function McpAdminPage({ searchParams }: { searchParams: Promise<{ d?: string }> }) {
  const { d } = await searchParams;
  const days = RANGES.find((r) => String(r) === d) ?? 30;

  if (!adminAuthConfigured()) {
    return (
      <Shell>
        <p className="mt-4 text-sm">Admin non configurato.</p>
      </Shell>
    );
  }
  const token = (await cookies()).get(OFFERTE_ADMIN_COOKIE)?.value;
  if (!verifyAdminToken(token)) {
    return (
      <Shell>
        <p className="mt-3 text-sm text-neutral-600 dark:text-neutral-400">Accedi con la password admin.</p>
        <McpAdminLogin />
      </Shell>
    );
  }

  let stats: McpStats | null = null;
  let failure: string | null = null;
  try {
    stats = await fetchMcpStats(days);
  } catch (error) {
    failure = error instanceof Error ? error.message : "Errore";
  }
  return <Shell>{stats ? <Dashboard stats={stats} days={days} /> : <p className="mt-4 text-sm text-red-600">Statistiche non disponibili: {failure}</p>}</Shell>;
}
