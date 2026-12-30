import { Body, Container, Head, Hr, Html, Link, Preview, Text } from "react-email";

export function AnnoLuceWelcomeEmail({ accountUrl }: { accountUrl: string }) {
  return (
    <Html lang="it">
      <Head />
      <Preview>Account di Stima Luce creato.</Preview>
      <Body style={styles.body}>
        <Container style={styles.container}>
          <Text style={styles.brand}>Stima Luce by Kilowatt e Banane</Text>
          <Text style={styles.heading}>Account di Stima Luce creato</Text>
          <Text style={styles.lead}>
            L&apos;account è attivo. Le stime collegate restano visibili solo dopo l&apos;accesso.
            Per crearne una, apri la tua area e copia le istruzioni per l&apos;assistente AI.
          </Text>
          <Text style={styles.lead}>
            <Link href={accountUrl} style={styles.button}>
              Apri Stima Luce
            </Link>
          </Text>
          <Hr style={styles.hr} />
          <Text style={styles.footer}>
            Ricevi questo messaggio una sola volta, alla creazione dell&apos;account.{" "}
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
