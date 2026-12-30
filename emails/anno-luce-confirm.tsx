import { Body, Container, Head, Hr, Html, Link, Preview, Text } from "react-email";

export function AnnoLuceConfirmEmail({
  confirmUrl,
  unsubscribeUrl,
}: {
  confirmUrl: string;
  unsubscribeUrl: string;
}) {
  return (
    <Html lang="it">
      <Head />
      <Preview>Conferma l&apos;email per gli aggiornamenti mensili di Stima Luce.</Preview>
      <Body style={styles.body}>
        <Container style={styles.container}>
          <Text style={styles.brand}>Stima Luce by Kilowatt e Banane</Text>
          <Text style={styles.heading}>Conferma la tua email</Text>
          <Text style={styles.lead}>
            Un assistente AI ha chiesto di ricordarti ogni mese di aggiornare la stima di Stima Luce.
            Conferma questo indirizzo con il pulsante qui sotto. Finché non confermi non ti mandiamo
            altri messaggi.
          </Text>
          <Text style={styles.lead}>
            <Link href={confirmUrl} style={styles.button}>
              Conferma email
            </Link>
          </Text>
          <Hr style={styles.hr} />
          <Text style={styles.footer}>
            Se non sei stato tu, ignora il messaggio. Senza conferma non partono i promemoria e
            l&apos;indirizzo viene cancellato entro 24 ore.{" "}
            <Link href={unsubscribeUrl} style={styles.link}>
              Annulla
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
  lead: { color: "#404040", fontSize: "15px", lineHeight: "22px", margin: "0 0 20px" },
  button: {
    display: "inline-block",
    backgroundColor: "#171717",
    color: "#ffffff",
    padding: "10px 16px",
    borderRadius: "8px",
    textDecoration: "none",
    fontWeight: 600,
  },
  hr: { borderColor: "#e5e5e5", margin: "28px 0 16px" },
  footer: { color: "#737373", fontSize: "12px", lineHeight: "18px", margin: "0 0 8px" },
  link: { color: "#111111", textDecoration: "underline" },
} as const;
