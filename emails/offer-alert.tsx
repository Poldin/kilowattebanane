import { Body, Container, Hr, Html, Link, Preview, Section, Text } from "react-email";

export type AlertMailOffer = {
  name: string;
  seller: string;
  annualEur: number | null;
  savingsEur: number | null;
  savingsPct: number | null;
  detail: string;
  url: string;
};

export type AlertMailProps = {
  preview: string;
  heading: string;
  intro: string;
  offers: AlertMailOffer[];
  more: number;
  /** PUN alerts: one plain line instead of offers. */
  punLine: string | null;
  criteria: string[];
  expiresOn: string;
  compareUrl: string;
  unsubscribeUrl: string;
};

export function OfferAlertEmail(p: AlertMailProps) {
  return (
    <Html lang="it">
      <Preview>{p.preview}</Preview>
      <Body style={styles.body}>
        <Container style={styles.container}>
          <Text style={styles.brand}>kilowatt e banane</Text>
          <Text style={styles.heading}>{p.heading}</Text>
          <Text style={styles.lead}>{p.intro}</Text>
          {p.punLine ? <Text style={styles.pun}>{p.punLine}</Text> : null}
          {p.offers.map((o, i) => (
            <Section key={i} style={styles.offer}>
              <Text style={styles.offerName}>
                {o.name} <span style={styles.seller}>· {o.seller}</span>
              </Text>
              {o.annualEur != null ? (
                <Text style={styles.cost}>
                  {fmt(o.annualEur)} €/anno stimati
                  {o.savingsEur != null && o.savingsPct != null
                    ? ` · risparmi ${fmt(o.savingsEur)} € (${fmt(o.savingsPct, 1)}%) rispetto alla tua offerta`
                    : ""}
                </Text>
              ) : null}
              <Text style={styles.detail}>{o.detail}</Text>
              <Link href={o.url} style={styles.link}>
                Vedi l&apos;offerta
              </Link>
            </Section>
          ))}
          {p.more > 0 ? (
            <Text style={styles.detail}>
              + altre {p.more} corrispondenze: chiedile al tuo assistente (check_offer_alerts) o
              confronta su{" "}
              <Link href={p.compareUrl} style={styles.link}>
                kilowattebanane.it
              </Link>
              .
            </Text>
          ) : null}
          <Hr style={styles.hr} />
          <Text style={styles.footer}>
            Perché ricevi questa mail: hai attivato un avviso offerte tramite un assistente AI e hai
            confermato questo indirizzo con un codice. L&apos;avviso scade il {p.expiresOn}; per
            rinnovarlo chiedilo al tuo assistente.
          </Text>
          {p.criteria.map((c, i) => (
            <Text key={i} style={styles.footer}>
              {c}
            </Text>
          ))}
          <Text style={styles.footer}>
            Stime indicative da dati Portale Offerte (ARERA), IVA inclusa, non sono consulenza. Non
            cambiamo fornitore e non contattiamo i venditori per te.
          </Text>
          <Text style={styles.footer}>
            <Link href={p.unsubscribeUrl} style={styles.link}>
              Cancella questo avviso
            </Link>
            {" · "}
            <Link href="https://www.kilowattebanane.it" style={styles.link}>
              kilowattebanane.it
            </Link>
          </Text>
        </Container>
      </Body>
    </Html>
  );
}

function fmt(value: number, digits = 0) {
  return value.toLocaleString("it-IT", { minimumFractionDigits: digits, maximumFractionDigits: digits });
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
  brand: { color: "#111111", fontSize: "16px", fontWeight: 600, letterSpacing: "-0.02em", margin: "0 0 20px" },
  heading: { color: "#111111", fontSize: "20px", fontWeight: 600, letterSpacing: "-0.02em", margin: "0 0 8px" },
  lead: { color: "#404040", fontSize: "15px", lineHeight: "22px", margin: "0 0 16px" },
  pun: { color: "#111111", fontSize: "18px", fontWeight: 600, margin: "0 0 12px" },
  offer: { border: "1px solid #e5e5e5", borderRadius: "6px", margin: "0 0 12px", padding: "12px 14px" },
  offerName: { color: "#111111", fontSize: "15px", fontWeight: 600, margin: "0 0 4px" },
  seller: { color: "#737373", fontWeight: 400 },
  cost: { color: "#111111", fontSize: "15px", margin: "0 0 4px" },
  detail: { color: "#525252", fontSize: "13px", lineHeight: "19px", margin: "0 0 6px" },
  hr: { borderColor: "#e5e5e5", margin: "24px 0 16px" },
  footer: { color: "#737373", fontSize: "12px", lineHeight: "18px", margin: "0 0 8px" },
  link: { color: "#111111", textDecoration: "underline" },
} as const;
