import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { SignupProvider } from "@/components/SignupForm";
import { AnnoLuceBrand } from "@/components/anno-luce/AnnoLuceBrand";
import { AnnoLuceConsentForm } from "@/components/anno-luce/AnnoLuceConsentForm";
import { getAnnoLuceUser } from "@/lib/anno-luce/auth";
import { annoLuceFixtureEnabled } from "@/lib/anno-luce/fixture";
import { createClient } from "@/lib/supabase/server";
import { safeOAuthRedirect } from "@/lib/anno-luce/oauth-redirect";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Autorizza assistente · Stima Luce",
  robots: { index: false, follow: false },
};

function redirectHost(uri: string) {
  try {
    return new URL(uri).host;
  } catch {
    return uri;
  }
}

export default async function AnnoLuceConsentPage({
  searchParams,
}: {
  searchParams: Promise<{ authorization_id?: string }>;
}) {
  const { authorization_id: authorizationId } = await searchParams;
  const consentPath = authorizationId
    ? `/stima-luce/oauth/consent?authorization_id=${encodeURIComponent(authorizationId)}`
    : "/stima-luce/oauth/consent";

  if (annoLuceFixtureEnabled()) {
    return consentShell({
      email: "mario@example.com",
      clientName: "Claude",
      host: "claude.ai",
      authorizationId: authorizationId || "fixture-authorization",
    });
  }

  if (!authorizationId) {
    return consentShell({ error: "Manca la richiesta di autorizzazione." });
  }

  const user = await getAnnoLuceUser();
  if (!user) redirect(`/stima-luce/accedi?next=${encodeURIComponent(consentPath)}`);

  const supabase = await createClient();
  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId);
  if (error || !data) {
    return consentShell({ error: "La richiesta di autorizzazione non è valida o è scaduta." });
  }
  if (!("authorization_id" in data)) {
    const redirectUrl = safeOAuthRedirect(data.redirect_url);
    if (!redirectUrl) return consentShell({ error: "Il reindirizzamento dell'assistente non è accettato." });
    redirect(redirectUrl);
  }

  return consentShell({
    email: data.user.email || user.email || "",
    clientName: data.client.name?.trim() || "Assistente",
    host: redirectHost(data.redirect_uri),
    authorizationId,
  });
}

function consentShell(options: {
  email?: string;
  clientName?: string;
  host?: string;
  authorizationId?: string;
  error?: string;
}) {
  return (
    <SignupProvider>
      <div className="flex min-h-full flex-1 flex-col bg-background font-sans text-foreground">
        <Header accountSignedIn />
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pb-16 pt-10 sm:px-6 sm:pt-12">
          <h1 className="text-3xl leading-none">
            <AnnoLuceBrand />
          </h1>
          <h2 className="mt-6 text-2xl font-semibold tracking-tight">Autorizza l&apos;assistente</h2>
          {options.error ? (
            <p className="mt-4 text-base leading-relaxed text-neutral-600 dark:text-neutral-400">{options.error}</p>
          ) : (
            <>
              <p className="mt-4 text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
                Stai per collegare un assistente all&apos;account <span className="text-foreground">{options.email}</span>.
              </p>
              <dl className="mt-6 space-y-3 text-sm">
                <div>
                  <dt className="text-neutral-500">Assistente</dt>
                  <dd className="mt-1 text-base">{options.clientName}</dd>
                </div>
                <div>
                  <dt className="text-neutral-500">Destinazione</dt>
                  <dd className="mt-1 text-base">{options.host}</dd>
                </div>
              </dl>
              <p className="mt-4 text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                Il nome dell&apos;assistente non è verificato. Controlla la destinazione prima di continuare.
              </p>
              <p className="mt-4 text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
                Se consenti, l&apos;assistente può vedere, creare e aggiornare le stime private di questo
                account e vedere l&apos;email. Condivisione, webhook e impostazioni restano sul sito.
              </p>
              {options.authorizationId ? <AnnoLuceConsentForm authorizationId={options.authorizationId} /> : null}
            </>
          )}
        </main>
        <Footer />
      </div>
    </SignupProvider>
  );
}
