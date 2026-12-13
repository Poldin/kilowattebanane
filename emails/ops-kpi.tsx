import {
  Body,
  Container,
  Head,
  Hr,
  Html,
  Link,
  Preview,
  Text,
} from "react-email";
import {
  formatCerKpi,
  formatLearnLine,
  shortItDate,
  type OpsKpiReport,
} from "@/lib/mail/ops-kpis";
import {
  feedbackItemLine,
  feedbackSummaryLine,
  feedbackTrendLine,
} from "@/lib/mail/ops-feedback";
import {
  supplierNewsLines,
  supplierNewsSummaryLine,
  supplierOutsideLine,
} from "@/lib/mail/ops-suppliers";
import { mcpAlertsLine, mcpCallsLine, mcpSummaryLine, mcpToolsLine } from "@/lib/mail/ops-mcp";

export function OpsKpiEmail({ report }: { report: OpsKpiReport }) {
  const sign = (value: number) => (value > 0 ? `+${value}` : String(value));

  return (
    <Html lang="it">
      <Head />
      <Preview>{report.subject}</Preview>
      <Body style={styles.body}>
        <Container style={styles.container}>
          <Text style={styles.brand}>kilowatt e banane · KPI</Text>
          <Text style={styles.date}>{shortItDate(report.reportDate)}</Text>

          {report.alerts.length > 0 ? (
            <Text style={styles.alert}>{report.alerts.join(" · ")}</Text>
          ) : (
            <Text style={styles.ok}>Tutto ok</Text>
          )}

          <Text style={styles.row}>
            <span style={styles.label}>CER</span>
            {formatCerKpi(report.cer)}
          </Text>
          <Text style={styles.row}>
            <span style={styles.label}>ISCRITTI</span>
            {report.subscribers.active} attivi ({sign(report.subscribers.newToday)} /{" "}
            {sign(-report.subscribers.unsubscribedToday)} oggi)
          </Text>
          <Text style={styles.row}>
            <span style={styles.label}>DIGEST {shortItDate(report.digest.deliveryDate)}</span>
            {report.digest.status ?? "assente"}
            {report.digest.lastError ? ` · ${report.digest.lastError}` : ""}
            {` · ${report.digest.sent}/${report.digest.sent + report.digest.failed + report.digest.pending} inviate`}
          </Text>
          <Text style={styles.row}>
            <span style={styles.label}>ENTSO oggi</span>
            {completenessLine(report.entsoToday)}
          </Text>
          <Text style={styles.row}>
            <span style={styles.label}>ENTSO {shortItDate(report.entsoTomorrow.date)}</span>
            {completenessLine(report.entsoTomorrow)}
          </Text>
          <Text style={styles.row}>
            <span style={styles.label}>OFFERTE</span>
            {offerteLine(report)}
          </Text>
          <Text style={styles.row}>
            <span style={styles.label}>FORWARD</span>
            {forwardLine(report)}
          </Text>
          <Text style={styles.row}>
            <span style={styles.label}>LEARN</span>
            {formatLearnLine(report.learn)}
          </Text>

          <Text style={styles.row}>
            <span style={styles.label}>SEGNALAZIONI</span>
            {feedbackSummaryLine(report.feedback)}
          </Text>
          {report.feedback.available && report.feedback.total > 0 ? (
            <>
              <Text style={styles.trend}>
                <span style={styles.label}>{"\u00a0"}</span>
                {feedbackTrendLine(report.feedback)}
              </Text>
              {report.feedback.latest.map((item) => (
                <Text key={item.id} style={styles.feedbackItem}>
                  <span style={styles.label}>{"\u00a0"}</span>
                  {feedbackItemLine(item)}
                </Text>
              ))}
            </>
          ) : null}

          <Text style={styles.row}>
            <span style={styles.label}>FORNITORI</span>
            {supplierNewsSummaryLine(report.suppliers)}
          </Text>
          {supplierNewsLines(report.suppliers).map((line, index) => (
            <Text key={"supplier-" + index} style={styles.feedbackItem}>
              <span style={styles.label}>{"\u00a0"}</span>
              {line}
            </Text>
          ))}
          {supplierOutsideLine(report.suppliers) ? (
            <Text style={styles.feedbackItem}>
              <span style={styles.label}>{"\u00a0"}</span>
              {supplierOutsideLine(report.suppliers)}
            </Text>
          ) : null}

          <Text style={styles.row}>
            <span style={styles.label}>MCP</span>
            {mcpSummaryLine(report.mcp)}
          </Text>
          {[mcpCallsLine(report.mcp), mcpToolsLine(report.mcp), mcpAlertsLine(report.mcp)]
            .filter(Boolean)
            .map((line, index) => (
              <Text key={"mcp-" + index} style={styles.feedbackItem}>
                <span style={styles.label}>{"\u00a0"}</span>
                {line}
              </Text>
            ))}

          <Hr style={styles.hr} />
          <Text style={styles.footer}>
            Solo a te.{" "}
            <Link href="https://kilowattebanane.it" style={styles.link}>
              kilowattebanane.it
            </Link>
          </Text>
        </Container>
      </Body>
    </Html>
  );
}

function completenessLine(row: OpsKpiReport["entsoToday"]) {
  if (row.missing.length === 0) return `${row.complete}/${row.total} complete`;
  if (row.missing.length === row.total) {
    return `${row.complete}/${row.total} complete (mancano tutte)`;
  }
  return `${row.complete}/${row.total} complete (${row.missing.join(", ")})`;
}

function offerteLine(report: OpsKpiReport) {
  if (!report.offerte.lastOkDate) return "nessun sync";
  const inserted = report.offerte.runs.reduce((sum, run) => sum + run.inserted, 0);
  const delisted = report.offerte.runs.reduce((sum, run) => sum + run.delisted, 0);
  const freshness =
    report.offerte.staleDays > 0
      ? `ultimo ok ${shortItDate(report.offerte.lastOkDate)}`
      : "oggi";
  return `${freshness} · ${report.offerte.runs.map((run) => `${run.label} ${run.status}`).join(", ")} · ${inserted} nuove / ${delisted} uscite`;
}

function forwardSourceLine(row: OpsKpiReport["forward"]["gme"]) {
  if (!row.asOf) return `${row.label} assente`;
  return `${row.label} ${shortItDate(row.asOf)} (${row.months} mesi)`;
}

function forwardLine(report: OpsKpiReport) {
  return `${forwardSourceLine(report.forward.gme)} · ${forwardSourceLine(report.forward.cme)}`;
}

const styles = {
  body: {
    backgroundColor: "#fafafa",
    color: "#111111",
    fontFamily:
      'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
    margin: 0,
    padding: "24px 12px",
  },
  container: {
    backgroundColor: "#ffffff",
    border: "1px solid #e5e5e5",
    borderRadius: "8px",
    margin: "0 auto",
    maxWidth: "560px",
    padding: "28px 24px",
  },
  brand: {
    color: "#111111",
    fontSize: "16px",
    fontWeight: 600,
    letterSpacing: "-0.02em",
    margin: "0 0 4px",
  },
  date: {
    color: "#737373",
    fontSize: "13px",
    margin: "0 0 16px",
  },
  alert: {
    backgroundColor: "#fff1f2",
    borderRadius: "6px",
    color: "#9f1239",
    fontSize: "14px",
    fontWeight: 600,
    lineHeight: "20px",
    margin: "0 0 20px",
    padding: "10px 12px",
  },
  ok: {
    backgroundColor: "#f0fdf4",
    borderRadius: "6px",
    color: "#166534",
    fontSize: "14px",
    fontWeight: 600,
    margin: "0 0 20px",
    padding: "10px 12px",
  },
  row: {
    color: "#111111",
    fontSize: "14px",
    lineHeight: "22px",
    margin: "0 0 8px",
  },
  label: {
    color: "#737373",
    display: "inline-block",
    fontSize: "11px",
    fontWeight: 600,
    letterSpacing: "0.08em",
    marginRight: "10px",
    minWidth: "108px",
    textTransform: "uppercase" as const,
  },
  trend: {
    color: "#525252",
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
    fontSize: "13px",
    letterSpacing: "1px",
    lineHeight: "20px",
    margin: "0 0 6px",
  },
  feedbackItem: {
    color: "#404040",
    fontSize: "12px",
    lineHeight: "18px",
    margin: "0 0 4px",
  },
  hr: {
    borderColor: "#e5e5e5",
    margin: "24px 0 12px",
  },
  footer: {
    color: "#737373",
    fontSize: "12px",
    lineHeight: "18px",
    margin: 0,
  },
  link: {
    color: "#111111",
    textDecoration: "underline",
  },
} as const;
