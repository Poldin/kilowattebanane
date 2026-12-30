import { Body, Container, Head, Hr, Html, Link, Preview, Text } from "react-email";

export function AnnoLuceReminderEmail({
  pastePrompt,
  unsubscribeUrl,
}: {
  pastePrompt: string;
  unsubscribeUrl: string;
}) {
  return (
    <Html lang="it">
      <Head />
      <Preview>Aggiorna la stima di Stima Luce con i consumi del mese scorso.</Preview>
      <Body style={styles.body}>
        <Container style={styles.container}>
          <Text style={styles.brand}>Stima Luce by Kilowatt e Banane</Text>
          <Text style={styles.heading}>È ora di aggiornare Stima Luce</Text>
          <Text style={styles.lead}>
            È passato un mese dalla tua stima. Aggiornala con i kWh del mese scorso e, se è cambiata,
            con la nuova offerta. Copia il testo qui sotto e incollalo nel tuo assistente AI.
          </Text>
          {pastePrompt.split("\n").map((line) => (
            <Text key={line} style={styles.promptLine}>
              {line}
            </Text>
          ))}
          <Hr style={styles.hr} />
          <Text style={styles.footer}>
            Ricevi questo messaggio perché hai attivato gli aggiornamenti mensili di Stima Luce e hai
            confermato questo indirizzo. Non ti riscriviamo se non aggiorni la stima.{" "}
            <Link href={unsubscribeUrl} style={styles.link}>
              Annulla gli aggiornamenti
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
  heading: { color: "#111111", fontSize: "22px", fontWeight: 600, letterSpacing: "-0.02em", margin: "0 0 8px" },
  lead: { color: "#404040", fontSize: "15px", lineHeight: "22px", margin: "0 0 16px" },
  promptLine: {
    color: "#111111",
    fontSize: "13px",
    lineHeight: "20px",
    margin: "0 0 6px",
    backgroundColor: "#f5f5f5",
    padding: "4px 10px",
  },
  hr: { borderColor: "#e5e5e5", margin: "28px 0 16px" },
  footer: { color: "#737373", fontSize: "12px", lineHeight: "18px", margin: "0 0 8px" },
  link: { color: "#111111", textDecoration: "underline" },
} as const;
