import { Button, Column, Img, Link, Row, Section, Text } from "react-email";
import { MailPromoBanners } from "@/emails/promo-banners";
import type { PriceMailModel } from "@/lib/mail/content";
import { MAIL_CHART_DISPLAY_H, MAIL_CHART_DISPLAY_W } from "@/lib/mail/chart";
import {
  MAIL_MIX_DISPLAY_H,
  MAIL_MIX_DISPLAY_W,
} from "@/lib/mail/mix-chart";
import {
  MAIL_OUTLOOK_DISPLAY_H,
  MAIL_OUTLOOK_DISPLAY_W,
} from "@/lib/mail/outlook-chart";
import { LOOKBACK_SECTION_ID } from "@/lib/lookback";

const YEAR_TONE = {
  expensive: "#EF4444",
  cheap: "#F5D547",
  mid: "#A3A3A3",
} as const;

const DELTA_BADGE = {
  expensive: {
    backgroundColor: "rgba(239, 68, 68, 0.15)",
    color: "#B91C1C",
  },
  cheap: {
    backgroundColor: "rgba(245, 213, 71, 0.3)",
    color: "#111111",
  },
  mid: {
    backgroundColor: "#F5F5F5",
    color: "#525252",
  },
} as const;

const COUNTRY_FLAG_EMOJI: Record<string, string> = {
  francia: "🇫🇷",
  france: "🇫🇷",
  corsica: "🇫🇷",
  svizzera: "🇨🇭",
  switzerland: "🇨🇭",
  slovenia: "🇸🇮",
  austria: "🇦🇹",
  grecia: "🇬🇷",
  greece: "🇬🇷",
  montenegro: "🇲🇪",
  malta: "🇲🇹",
};

function countryFlagEmoji(...names: Array<string | undefined>) {
  for (const name of names) {
    if (!name) continue;
    const flag = COUNTRY_FLAG_EMOJI[name.trim().toLowerCase()];
    if (flag) return flag;
  }
  return "";
}

function countryWithFlag(country: string, countryIt: string) {
  const flag = countryFlagEmoji(country, countryIt);
  return flag ? `${flag} ${countryIt}` : countryIt;
}

function flowDirectionLabel(direction: "Importato" | "Esportato") {
  const imported = direction === "Importato";
  return (
    <>
      <span
        style={{
          color: imported ? "#dc2626" : "#059669",
          fontWeight: 600,
        }}
      >
        {imported ? "↓" : "↑"}
      </span>{" "}
      {direction}
    </>
  );
}

function lookbackHref(ctaUrl: string) {
  try {
    const url = new URL(ctaUrl);
    url.hash = LOOKBACK_SECTION_ID;
    return url.toString();
  } catch {
    return `${ctaUrl.split("#")[0]}#${LOOKBACK_SECTION_ID}`;
  }
}

export function PriceDigestBody({
  model,
  intro,
}: {
  model: PriceMailModel;
  intro?: string;
}) {
  const hasHints = model.kpiColumns.some((column) => column.hint);

  return (
    <>
      {intro ? <Text style={styles.intro}>{intro}</Text> : null}
      <Text style={styles.kicker}>
        {model.dateLabel} · zona {model.zoneName} · {model.region} · {model.tariffLabel}
      </Text>
      <Link href={model.ctaUrl} style={styles.chartLink}>
        <Img
          src={model.chartUrl}
          alt={`Grafico dei prezzi ${model.dateLabel}, zona ${model.zoneName}, ${model.tariffLabel}`}
          width={MAIL_CHART_DISPLAY_W}
          height={MAIL_CHART_DISPLAY_H}
          style={styles.chart}
        />
      </Link>
      <Text style={styles.tip}>{model.bestTip}</Text>
      {model.worstTip ? <Text style={styles.worst}>{model.worstTip}</Text> : null}

      {model.kpiColumns.length > 0 ? (
        <Section style={styles.kpiWrap}>
          <table style={styles.kpiTable} cellPadding={0} cellSpacing={0}>
            <thead>
              <tr>
                {model.kpiColumns.map((column, index) => (
                  <th
                    key={column.key}
                    style={{
                      ...styles.kpiHead,
                      ...(index > 0 ? styles.kpiDivider : {}),
                      ...(column.color ? { color: column.color } : {}),
                    }}
                  >
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                {model.kpiColumns.map((column, index) => (
                  <td
                    key={column.key}
                    style={{
                      ...styles.kpiValue,
                      ...(index > 0 ? styles.kpiDivider : {}),
                      ...(column.color ? { color: column.color } : {}),
                    }}
                  >
                    {column.value}
                  </td>
                ))}
              </tr>
              {hasHints ? (
                <tr>
                  {model.kpiColumns.map((column, index) => (
                    <td
                      key={column.key}
                      style={{
                        ...styles.kpiHint,
                        ...(index > 0 ? styles.kpiDivider : {}),
                      }}
                    >
                      {column.hint ?? ""}
                    </td>
                  ))}
                </tr>
              ) : null}
            </tbody>
          </table>
        </Section>
      ) : null}

      {model.yearPercentile ? (
        <Text style={styles.yearLine}>
          {model.yearPercentile.before}
          <span style={styles.yearBadge}>{model.yearPercentile.badge}</span>
          {" dell'ultimo anno: "}
          <span
            style={{
              ...styles.yearMark,
              textDecorationColor: YEAR_TONE[model.yearPercentile.tone],
            }}
          >
            {model.yearPercentile.mark}
          </span>
          {model.yearPercentile.after}{" "}
          <Link href={lookbackHref(model.ctaUrl)} style={styles.yearLink}>
            Approfondisci
          </Link>
        </Text>
      ) : null}

      {model.priceDeltas.length > 0 ? (
        <Section style={styles.deltaWrap}>
          <table style={styles.deltaTable} cellPadding={0} cellSpacing={0}>
            <tbody>
              <tr>
                <td
                  colSpan={model.priceDeltas.length}
                  style={styles.deltaCaption}
                >
                  Variazione % del prezzo medio del giorno rispetto al passato
                </td>
              </tr>
              <tr>
                {model.priceDeltas.map((column, index) => (
                  <th
                    key={column.key}
                    style={{
                      ...styles.deltaHead,
                      ...(index > 0 ? styles.kpiDivider : {}),
                    }}
                  >
                    {column.label}
                  </th>
                ))}
              </tr>
              <tr>
                {model.priceDeltas.map((column, index) => (
                  <td
                    key={column.key}
                    style={{
                      ...styles.deltaValue,
                      ...(index > 0 ? styles.kpiDivider : {}),
                    }}
                  >
                    <span
                      style={{
                        ...styles.deltaBadge,
                        ...DELTA_BADGE[column.tone],
                      }}
                    >
                      {column.value}
                    </span>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </Section>
      ) : null}

      <Link href={model.ctaUrl} style={styles.chartLink}>
        <Img
          src={model.outlookChartUrl}
          alt={`Prezzo medio mensile sull'ultimo anno, zona ${model.zoneName}, ${model.tariffLabel}`}
          width={MAIL_OUTLOOK_DISPLAY_W}
          height={MAIL_OUTLOOK_DISPLAY_H}
          style={styles.chart}
        />
      </Link>
      <Text style={styles.outlookNote}>
        Mese in corso: reale + forward.
      </Text>

      {model.mix ? (
        <>
          <Text style={styles.mixTitle}>Mix elettrico Italia · {model.mix.dateLabel}</Text>
          <Link href={model.ctaUrl} style={styles.chartLink}>
            <Img
              src={model.mix.chartUrl}
              alt={`Mix elettrico Italia ${model.mix.dateLabel}`}
              width={MAIL_MIX_DISPLAY_W}
              height={MAIL_MIX_DISPLAY_H}
              style={styles.chart}
            />
          </Link>
          <Text style={styles.mixLead}>
            {model.mix.lead} il{" "}
            <span style={styles.mixStrong}>{model.mix.renewable}</span>
            {" "}dell&apos;elettricità italiana è venuto da rinnovabili, il{" "}
            <span style={styles.mixStrong}>{model.mix.fossil}</span>
            {" "}da fonti fossili. In tutto{" "}
            <span style={styles.mixStrong}>{model.mix.energy}</span>.
          </Text>
          <Section style={styles.kpiWrap}>
            <table style={styles.kpiTable} cellPadding={0} cellSpacing={0}>
              <thead>
                <tr>
                  {model.mix.kpis.map((column, index) => (
                    <th
                      key={column.key}
                      style={{
                        ...styles.kpiHead,
                        ...(index > 0 ? styles.kpiDivider : {}),
                      }}
                    >
                      {column.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  {model.mix.kpis.map((column, index) => (
                    <td
                      key={column.key}
                      style={{
                        ...styles.kpiValue,
                        ...(index > 0 ? styles.kpiDivider : {}),
                      }}
                    >
                      {column.value}
                    </td>
                  ))}
                </tr>
                <tr>
                  {model.mix.kpis.map((column, index) => (
                    <td
                      key={column.key}
                      style={{
                        ...styles.kpiHint,
                        ...(index > 0 ? styles.kpiDivider : {}),
                      }}
                    >
                      {column.hint ?? ""}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </Section>
        </>
      ) : null}

      {model.terna ? (
        <Section style={styles.ternaSection}>
          <Text style={styles.mixTitle}>Il sistema elettrico italiano (Terna)</Text>

          {model.terna.load ? (
            <Section style={styles.ternaCard}>
              <Text style={styles.ternaLabel}>Consumi</Text>
              <Text style={styles.ternaText}>
                {model.terna.load.dateLabel} l&apos;Italia ha consumato{" "}
                <span style={styles.mixStrong}>{model.terna.load.consumption}</span>, con un
                picco di <span style={styles.mixStrong}>{model.terna.load.peak}</span> alle{" "}
                <span style={styles.mixStrong}>{model.terna.load.peakTime}</span>.
              </Text>
            </Section>
          ) : null}

          {model.terna.flow ? (
            <Section style={styles.ternaCard}>
              <Text style={styles.ternaLabel}>Scambi con l&apos;estero</Text>
              <Text style={styles.ternaText}>
                {model.terna.flow.dateLabel} abbiamo {model.terna.flow.direction}{" "}
                <span style={styles.mixStrong}>{model.terna.flow.netEnergy}</span> netti{" "}
                {model.terna.flow.direction === "importato"
                  ? "dall'estero"
                  : "verso l'estero"}{" "}
                (
                <span style={{ color: "#dc2626", fontWeight: 600 }}>↓</span>{" "}
                {model.terna.flow.importEnergy} importati
                {model.terna.flow.importShare ? ` · ${model.terna.flow.importShare}` : ""}
                ,{" "}
                <span style={{ color: "#059669", fontWeight: 600 }}>↑</span>{" "}
                {model.terna.flow.exportEnergy} esportati
                {model.terna.flow.exportShare ? ` · ${model.terna.flow.exportShare}` : ""}
                ).
              </Text>
              {model.terna.flow.rows.length > 0 ? (
                <table style={styles.ternaTable} cellPadding={0} cellSpacing={0}>
                  <thead>
                    <tr>
                      <th style={styles.ternaThLeft}>Paese</th>
                      <th style={styles.ternaThLeft}>Flusso</th>
                      <th style={styles.ternaThRight}>Energia</th>
                      <th style={styles.ternaThRight}>Quota</th>
                    </tr>
                  </thead>
                  <tbody>
                    {model.terna.flow.rows.map((row, index) => {
                      const isLast = index === model.terna!.flow!.rows.length - 1;
                      const tdLeft = isLast ? styles.ternaTdLeftLast : styles.ternaTdLeft;
                      const tdRight = isLast ? styles.ternaTdRightLast : styles.ternaTdRight;
                      return (
                        <tr key={row.country}>
                          <td style={tdLeft}>{countryWithFlag(row.country, row.countryIt)}</td>
                          <td style={tdLeft}>{flowDirectionLabel(row.direction)}</td>
                          <td style={tdRight}>{row.energy}</td>
                          <td style={tdRight}>{row.share}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : null}
            </Section>
          ) : null}

          {model.terna.wind ? (
            <Section style={styles.ternaCard}>
              <Text style={styles.ternaLabel}>Vento previsto</Text>
              <Text style={styles.ternaText}>
                Produzione eolica prevista:{" "}
                {model.terna.wind.days.map((d, i) => (
                  <span key={d.label}>
                    {i > 0
                      ? i === model.terna!.wind!.days.length - 1
                        ? " e "
                        : ", "
                      : ""}
                    {d.label} <span style={styles.mixStrong}>{d.energy}</span>
                  </span>
                ))}
                .
              </Text>
            </Section>
          ) : null}

          {model.terna.balance &&
          (model.terna.balance.costs || model.terna.balance.imbalance) ? (
            <Section style={styles.ternaCard}>
              <Text style={styles.ternaLabel}>Equilibrio della rete</Text>
              {model.terna.balance.costs ? (
                <Text
                  style={
                    model.terna.balance.imbalance
                      ? styles.ternaTextSpaced
                      : styles.ternaText
                  }
                >
                  <span style={styles.mixStrong}>Costi di bilanciamento:</span>{" "}
                  {model.terna.balance.costs.isCost ? (
                    <>
                      {model.terna.balance.costs.dateLabel} tenere in equilibrio la rete è
                      costato{" "}
                      <span style={styles.mixStrong}>{model.terna.balance.costs.net}</span>{" "}
                      netti
                    </>
                  ) : (
                    <>
                      {model.terna.balance.costs.dateLabel} il bilanciamento della rete ha
                      generato un saldo positivo di{" "}
                      <span style={styles.mixStrong}>{model.terna.balance.costs.net}</span>{" "}
                      netti
                    </>
                  )}{" "}
                  (
                  {model.terna.balance.costs.upIsPaid ? (
                    <>
                      <span style={styles.mixStrong}>{model.terna.balance.costs.up}</span>{" "}
                      pagati per far produrre di più le centrali
                    </>
                  ) : (
                    <>
                      <span style={styles.mixStrong}>{model.terna.balance.costs.up}</span>{" "}
                      incassati sulle centrali a salire
                    </>
                  )}
                  ,{" "}
                  {model.terna.balance.costs.downIsRecovered ? (
                    <>
                      <span style={styles.mixStrong}>{model.terna.balance.costs.down}</span>{" "}
                      recuperati facendole scendere
                    </>
                  ) : (
                    <>
                      <span style={styles.mixStrong}>{model.terna.balance.costs.down}</span>{" "}
                      pagati per farle scendere
                    </>
                  )}
                  ): è la voce che entra in bolletta negli oneri di dispacciamento.
                </Text>
              ) : null}
              {model.terna.balance.imbalance ? (
                <Text style={styles.ternaText}>
                  <span style={styles.mixStrong}>Sbilanciamento:</span>{" "}
                  {model.terna.balance.imbalance.dateLabel}{" "}
                  {model.terna.balance.imbalance.sign === "lunga" ? (
                    <>
                      in rete c&apos;è stata più energia del previsto (rete lunga per{" "}
                      <span style={styles.mixStrong}>
                        {model.terna.balance.imbalance.netMwh}
                      </span>
                      )
                    </>
                  ) : model.terna.balance.imbalance.sign === "corta" ? (
                    <>
                      si è consumato più del previsto (rete corta per{" "}
                      <span style={styles.mixStrong}>
                        {model.terna.balance.imbalance.netMwh}
                      </span>
                      )
                    </>
                  ) : (
                    <>il sistema ha chiuso in pareggio</>
                  )}
                  {model.terna.balance.imbalance.avgPrice == null ? (
                    "."
                  ) : model.terna.balance.imbalance.avgPriceIsCredit ? (
                    <>
                      , con un prezzo medio di sbilanciamento a credito di{" "}
                      <span style={styles.mixStrong}>
                        {model.terna.balance.imbalance.avgPrice}
                      </span>
                      .
                    </>
                  ) : (
                    <>
                      , regolato in media a{" "}
                      <span style={styles.mixStrong}>
                        {model.terna.balance.imbalance.avgPrice}
                      </span>
                      .
                    </>
                  )}
                </Text>
              ) : null}
            </Section>
          ) : null}

          <Text style={styles.ternaSource}>Fonte: Terna</Text>
        </Section>
      ) : null}

      <Button href={model.ctaUrl} style={styles.button}>
        Vedi il grafico interattivo
      </Button>

      <MailPromoBanners
        learnUrl={model.learnUrl}
        offerCompareUrl={model.offerCompareUrl}
        offerStatsUrl={model.offerStatsUrl}
        shareUrl={model.shareUrl}
      />

      {model.tariff === "dinamica" ? (
        <Section style={styles.tableWrap}>
          {model.hourly.map((row) => (
            <Row key={row.hour} style={styles.tableRow}>
              <Column style={styles.hourCol}>
                <Text style={styles.cell}>{row.label}</Text>
              </Column>
              <Column>
                <Text style={styles.priceCell}>{row.priceLabel}</Text>
              </Column>
            </Row>
          ))}
        </Section>
      ) : null}
    </>
  );
}

const styles = {
  intro: {
    color: "#111111",
    fontSize: "16px",
    lineHeight: "24px",
    margin: "0 0 20px",
  },
  kicker: {
    color: "#737373",
    fontSize: "13px",
    margin: "0 0 12px",
  },
  chartLink: {
    display: "block",
    margin: "0 0 16px",
    textDecoration: "none",
  },
  chart: {
    borderRadius: "8px",
    display: "block",
    height: "auto",
    width: "100%",
  },
  outlookNote: {
    color: "#737373",
    fontSize: "12px",
    lineHeight: "18px",
    margin: "-8px 0 16px",
  },
  tip: {
    color: "#111111",
    fontSize: "18px",
    fontWeight: 600,
    lineHeight: "26px",
    margin: "0 0 6px",
  },
  worst: {
    color: "#525252",
    fontSize: "15px",
    lineHeight: "22px",
    margin: "0 0 12px",
  },
  kpiWrap: {
    margin: "0 0 16px",
  },
  kpiTable: {
    border: "1px solid #e5e5e5",
    borderCollapse: "collapse" as const,
    borderRadius: "6px",
  },
  kpiHead: {
    backgroundColor: "#fafafa",
    borderBottom: "1px solid #e5e5e5",
    color: "#737373",
    fontSize: "10px",
    fontWeight: 600,
    letterSpacing: "0.06em",
    padding: "6px 10px",
    textAlign: "left" as const,
    textTransform: "uppercase" as const,
  },
  kpiValue: {
    color: "#111111",
    fontSize: "16px",
    fontWeight: 600,
    padding: "4px 10px",
    textAlign: "left" as const,
  },
  kpiHint: {
    borderTop: "1px solid #f5f5f5",
    color: "#a3a3a3",
    fontSize: "10px",
    padding: "2px 10px 6px",
    textAlign: "left" as const,
  },
  kpiDivider: {
    borderLeft: "1px solid #e5e5e5",
  },
  yearLine: {
    color: "#111111",
    fontSize: "15px",
    fontWeight: 600,
    lineHeight: "24px",
    margin: "0 0 16px",
  },
  yearBadge: {
    backgroundColor: "#F5D547",
    borderRadius: "999px",
    color: "#111111",
    display: "inline-block",
    fontWeight: 600,
    padding: "1px 8px",
  },
  yearMark: {
    textDecoration: "underline",
    textDecorationThickness: "2px",
    textUnderlineOffset: "2px",
  },
  yearLink: {
    color: "#737373",
    fontWeight: 500,
    textDecoration: "underline",
    textUnderlineOffset: "2px",
  },
  deltaWrap: {
    margin: "0 0 16px",
  },
  deltaTable: {
    border: "1px solid #e5e5e5",
    borderCollapse: "collapse" as const,
    borderRadius: "6px",
  },
  deltaCaption: {
    backgroundColor: "#fafafa",
    borderBottom: "1px solid #e5e5e5",
    color: "#737373",
    fontSize: "12px",
    fontWeight: 500,
    padding: "6px 10px",
    textAlign: "left" as const,
  },
  deltaHead: {
    backgroundColor: "#fafafa",
    borderBottom: "1px solid #e5e5e5",
    color: "#525252",
    fontSize: "13px",
    fontWeight: 500,
    padding: "6px 10px",
    textAlign: "left" as const,
  },
  deltaValue: {
    padding: "6px 10px",
    textAlign: "left" as const,
  },
  deltaBadge: {
    borderRadius: "999px",
    display: "inline-block",
    fontSize: "14px",
    fontVariantNumeric: "tabular-nums",
    fontWeight: 600,
    lineHeight: "20px",
    padding: "2px 8px",
  },
  mixTitle: {
    color: "#111111",
    fontSize: "15px",
    fontWeight: 600,
    margin: "0 0 8px",
  },
  mixLead: {
    color: "#111111",
    fontSize: "15px",
    lineHeight: "22px",
    margin: "0 0 12px",
  },
  mixStrong: {
    fontVariantNumeric: "tabular-nums",
    fontWeight: 600,
  },
  ternaSection: {
    margin: "4px 0 18px",
  },
  ternaCard: {
    border: "1px solid #e5e5e5",
    borderRadius: "8px",
    margin: "0 0 10px",
    padding: "10px 12px",
  },
  ternaLabel: {
    color: "#737373",
    fontSize: "11px",
    fontWeight: 600,
    letterSpacing: "0.06em",
    margin: "0 0 4px",
    textTransform: "uppercase" as const,
  },
  ternaText: {
    color: "#111111",
    fontSize: "14px",
    lineHeight: "20px",
    margin: "0",
  },
  ternaTextSpaced: {
    color: "#111111",
    fontSize: "14px",
    lineHeight: "20px",
    margin: "0 0 8px",
  },
  ternaTable: {
    borderCollapse: "collapse" as const,
    marginTop: "8px",
    width: "100%",
  },
  ternaThLeft: {
    borderBottom: "1px solid #e5e5e5",
    color: "#737373",
    fontSize: "11px",
    fontWeight: 500,
    padding: "4px 8px 4px 0",
    textAlign: "left" as const,
  },
  ternaThRight: {
    borderBottom: "1px solid #e5e5e5",
    color: "#737373",
    fontSize: "11px",
    fontWeight: 500,
    padding: "4px 0 4px 8px",
    textAlign: "right" as const,
  },
  ternaTdLeft: {
    borderBottom: "1px solid #f5f5f5",
    color: "#111111",
    fontSize: "13px",
    padding: "4px 8px 4px 0",
    textAlign: "left" as const,
  },
  ternaTdLeftLast: {
    color: "#111111",
    fontSize: "13px",
    padding: "4px 8px 0 0",
    textAlign: "left" as const,
  },
  ternaTdRight: {
    borderBottom: "1px solid #f5f5f5",
    color: "#111111",
    fontSize: "13px",
    fontVariantNumeric: "tabular-nums",
    padding: "4px 0 4px 8px",
    textAlign: "right" as const,
  },
  ternaTdRightLast: {
    color: "#111111",
    fontSize: "13px",
    fontVariantNumeric: "tabular-nums",
    padding: "4px 0 0 8px",
    textAlign: "right" as const,
  },
  ternaSource: {
    color: "#737373",
    fontSize: "11px",
    margin: "2px 0 0",
  },
  button: {
    backgroundColor: "#111111",
    borderRadius: "6px",
    color: "#ffffff",
    display: "inline-block",
    fontSize: "14px",
    fontWeight: 500,
    lineHeight: "20px",
    margin: "0 0 22px",
    padding: "12px 16px",
    textDecoration: "none",
  },
  tableWrap: {
    border: "1px solid #e5e5e5",
    borderRadius: "8px",
    margin: "0 0 22px",
    padding: "4px 12px",
  },
  tableRow: {
    borderBottom: "1px solid #f5f5f5",
  },
  hourCol: {
    width: "80px",
  },
  cell: {
    color: "#525252",
    fontSize: "13px",
    margin: "6px 0",
  },
  priceCell: {
    color: "#111111",
    fontSize: "13px",
    fontVariantNumeric: "tabular-nums",
    margin: "6px 0",
    textAlign: "right" as const,
  },
} as const;
