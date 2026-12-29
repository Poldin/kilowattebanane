"use client";

import { Eye, EyeOff, Fingerprint } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useSyncExternalStore } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  passwordMeetsRequirements,
  passwordRequirements,
} from "@/lib/anno-luce/password";

type Tab = "accedi" | "registrati";
type Step = "form" | "signup-otp" | "reset-email" | "reset-otp" | "reset-password" | "passkey";
type OtpKind = "signup" | "email";

const inputClass =
  "mt-1 w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 dark:border-neutral-700";
const primaryButtonClass =
  "inline-flex w-full items-center justify-center rounded-full bg-neutral-900 px-5 py-3 text-sm font-semibold text-yellow-50 disabled:opacity-60 sm:w-auto dark:bg-neutral-100 dark:text-neutral-900";
const secondaryButtonClass =
  "inline-flex w-full items-center justify-center gap-2 rounded-full border border-neutral-300 px-5 py-3 text-sm font-semibold disabled:opacity-60 sm:w-auto dark:border-neutral-700";

function webAuthnSupported() {
  return typeof window !== "undefined" && typeof window.PublicKeyCredential !== "undefined";
}

function subscribeWebAuthn() {
  return () => {};
}

function webAuthnServerSnapshot() {
  return false;
}

async function deviceSupportsPasskeys() {
  if (!webAuthnSupported()) return false;
  try {
    if (typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === "function") {
      return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    }
  } catch {
    return false;
  }
  return true;
}

function authErrorCode(error: { code?: string; message?: string } | null) {
  return error?.code ?? "";
}

export function AnnoLuceLoginForm({
  initialTab = "accedi",
  oauthConsent = false,
}: {
  initialTab?: Tab;
  oauthConsent?: boolean;
}) {
  const router = useRouter();
  const passwordHintId = useId();
  const [tab, setTab] = useState<Tab>(initialTab);
  const [step, setStep] = useState<Step>("form");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [otpKind, setOtpKind] = useState<OtpKind>("signup");
  const [showPassword, setShowPassword] = useState(false);
  const webAuthn = useSyncExternalStore(subscribeWebAuthn, webAuthnSupported, webAuthnServerSnapshot);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  function switchTab(next: Tab) {
    setTab(next);
    setStep("form");
    setPassword("");
    setOtp("");
    setShowPassword(false);
    setError(null);
    setInfo(null);
    const url = new URL(window.location.href);
    if (next === "registrati") url.searchParams.set("tab", "registrati");
    else url.searchParams.delete("tab");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }

  async function goAfterLogin() {
    try {
      const response = await fetch("/api/anno-luce/account");
      const next = new URLSearchParams(window.location.search).get("next");
      if (next && next.startsWith("/anno-luce")) {
        router.replace(next);
        router.refresh();
        return;
      }
      const data = (await response.json()) as { forecasts?: Array<{ id: string }> };
      if (data.forecasts?.length === 1) {
        router.replace(`/anno-luce/f/${data.forecasts[0].id}`);
        router.refresh();
        return;
      }
    } catch {
      // Fall through to the account page.
    }
    router.replace("/anno-luce/account");
    router.refresh();
  }

  async function afterSignupConfirmed() {
    if (await deviceSupportsPasskeys()) {
      setStep("passkey");
      setError(null);
      return;
    }
    await goAfterLogin();
  }

  async function signInPasskey() {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const supabase = createClient();
      const { error: passkeyError } = await supabase.auth.signInWithPasskey();
      if (passkeyError) {
        setError("Accesso con passkey non riuscito.");
        return;
      }
      await goAfterLogin();
    } catch {
      setError("Accesso con passkey non riuscito.");
    } finally {
      setBusy(false);
    }
  }

  async function signInPassword() {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const supabase = createClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (signInError) {
        if (authErrorCode(signInError) === "email_not_confirmed") {
          const { error: resendError } = await supabase.auth.resend({
            type: "signup",
            email: email.trim(),
          });
          setOtpKind("signup");
          setOtp("");
          setStep("signup-otp");
          setTab("registrati");
          setError(resendError ? "Conferma l'email con il codice a 8 cifre." : null);
          setInfo("Conferma l'email con il codice a 8 cifre che ti abbiamo inviato.");
          return;
        }
        setError("Email o password non validi.");
        return;
      }
      await goAfterLogin();
    } catch {
      setError("Email o password non validi.");
    } finally {
      setBusy(false);
    }
  }

  async function createAccount() {
    if (!passwordMeetsRequirements(password)) {
      setError("La password non rispetta tutti i requisiti.");
      return;
    }
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const supabase = createClient();
      const created = await supabase.auth.signUp({
        email: email.trim(),
        password,
      });
      if (created.error) {
        if (authErrorCode(created.error) === "user_already_exists" || authErrorCode(created.error) === "email_exists") {
          setError("Questo indirizzo ha già un account. Accedi.");
          return;
        }
        if (authErrorCode(created.error) === "weak_password") {
          setError("La password non rispetta tutti i requisiti.");
          return;
        }
        setError("Creazione account non riuscita.");
        return;
      }
      if (created.data.user?.identities?.length === 0) {
        setError("Questo indirizzo ha già un account. Accedi.");
        return;
      }
      if (created.data.session) {
        await afterSignupConfirmed();
        return;
      }
      setOtpKind("signup");
      setOtp("");
      setStep("signup-otp");
      setInfo("Ti abbiamo inviato un codice a 8 cifre per confermare l'email.");
    } catch {
      setError("Creazione account non riuscita.");
    } finally {
      setBusy(false);
    }
  }

  async function sendResetCode() {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const supabase = createClient();
      const { error: otpError } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: { shouldCreateUser: false },
      });
      if (otpError) {
        setError("Invio del codice non riuscito. Controlla l'email o registrati.");
        return;
      }
      setOtpKind("email");
      setOtp("");
      setStep("reset-otp");
      setInfo("Se l'indirizzo è registrato, ti abbiamo inviato un codice a 8 cifre.");
    } catch {
      setError("Invio del codice non riuscito.");
    } finally {
      setBusy(false);
    }
  }

  async function resendCode() {
    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      if (otpKind === "signup") {
        const { error: resendError } = await supabase.auth.resend({
          type: "signup",
          email: email.trim(),
        });
        if (resendError) {
          setError("Invio del codice non riuscito.");
          return;
        }
      } else {
        const { error: otpError } = await supabase.auth.signInWithOtp({
          email: email.trim(),
          options: { shouldCreateUser: false },
        });
        if (otpError) {
          setError("Invio del codice non riuscito.");
          return;
        }
      }
      setInfo("Ti abbiamo inviato un nuovo codice.");
    } catch {
      setError("Invio del codice non riuscito.");
    } finally {
      setBusy(false);
    }
  }

  async function verifyOtp() {
    const token = otp.trim();
    if (!/^\d{8}$/.test(token)) {
      setError("Inserisci il codice a 8 cifre.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      const types: OtpKind[] = otpKind === "signup" ? ["signup", "email"] : ["email"];
      let verified = false;
      for (const type of types) {
        const { error: verifyError } = await supabase.auth.verifyOtp({
          email: email.trim(),
          token,
          type,
        });
        if (!verifyError) {
          verified = true;
          break;
        }
      }
      if (!verified) {
        setError("Codice non valido.");
        return;
      }
      if (step === "reset-otp") {
        setPassword("");
        setShowPassword(false);
        setStep("reset-password");
        setInfo("Scegli una nuova password.");
        return;
      }
      await afterSignupConfirmed();
    } catch {
      setError("Codice non valido.");
    } finally {
      setBusy(false);
    }
  }

  async function saveNewPassword() {
    if (!passwordMeetsRequirements(password)) {
      setError("La password non rispetta tutti i requisiti.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        if (authErrorCode(updateError) === "weak_password") {
          setError("La password non rispetta tutti i requisiti.");
          return;
        }
        setError("Aggiornamento della password non riuscito.");
        return;
      }
      await goAfterLogin();
    } catch {
      setError("Aggiornamento della password non riuscito.");
    } finally {
      setBusy(false);
    }
  }

  async function registerPasskey() {
    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      const { error: registerError } = await supabase.auth.registerPasskey();
      if (registerError) {
        setError("Passkey non attivata. Puoi riprovare dall'account.");
      }
      await goAfterLogin();
    } catch {
      await goAfterLogin();
    } finally {
      setBusy(false);
    }
  }

  const requirements = passwordRequirements(password);
  const showRequirements = tab === "registrati" || step === "reset-password";

  const heading =
    step === "passkey"
      ? "Account confermato"
      : step === "signup-otp" || step === "reset-otp"
        ? "Controlla la posta"
        : step === "reset-email" || step === "reset-password"
          ? "Password dimenticata"
          : tab === "registrati"
            ? "Registrati"
            : "Accedi";
  const intro =
    step === "form"
      ? oauthConsent
        ? "Entra o crea l'account per autorizzare l'assistente."
        : tab === "registrati"
          ? "Crea un account con email e password per vedere le tue stime Anno Luce."
          : "Entra con email e password, oppure crea un account per vedere le tue stime Anno Luce."
      : null;

  const header = (
    <div>
      <h1 className="text-3xl font-semibold tracking-tight">{heading}</h1>
      {intro ? (
        <p className="mt-3 max-w-xl text-base leading-relaxed text-neutral-600 dark:text-neutral-400">{intro}</p>
      ) : null}
    </div>
  );

  if (step === "passkey") {
    return (
      <div className="space-y-4">
        {header}
        <p className="text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
          Account confermato. Puoi attivare una passkey su questo dispositivo per entrare più
          rapidamente. Se salti questo passaggio, potrai attivarla in seguito dalla pagina Account.
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={() => void registerPasskey()}
          className={primaryButtonClass}
        >
          Attiva la passkey
        </button>
        <button
          type="button"
          onClick={() => {
            void goAfterLogin();
          }}
          className="block text-sm text-neutral-600 underline dark:text-neutral-400"
        >
          Salta
        </button>
        {error ? (
          <p className="text-sm text-red-600" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  if (step === "signup-otp" || step === "reset-otp") {
    return (
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void verifyOtp();
        }}
      >
        {header}
        <p className="text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
          Inserisci il codice a 8 cifre inviato a {email.trim()}.
        </p>
        <label className="block text-sm">
          Codice
          <input
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            maxLength={8}
            pattern="[0-9]{8}"
            value={otp}
            onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 8))}
            className={inputClass}
          />
        </label>
        <button type="submit" disabled={busy} className={primaryButtonClass}>
          Conferma codice
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void resendCode()}
          className="block text-sm text-neutral-700 underline dark:text-neutral-300"
        >
          Invia di nuovo il codice
        </button>
        <button
          type="button"
          onClick={() => {
            setStep(step === "reset-otp" ? "reset-email" : "form");
            setOtp("");
            setError(null);
            setInfo(null);
          }}
          className="block text-sm text-neutral-700 underline dark:text-neutral-300"
        >
          Indietro
        </button>
        {info ? <p className="text-sm text-neutral-600 dark:text-neutral-400">{info}</p> : null}
        {error ? (
          <p className="text-sm text-red-600" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    );
  }

  if (step === "reset-email") {
    return (
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void sendResetCode();
        }}
      >
        {header}
        <p className="text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
          Inserisci l&apos;email dell&apos;account. Ti inviamo un codice per scegliere una nuova
          password. Funziona anche se in passato sei entrato solo con un codice email.
        </p>
        <EmailField email={email} onChange={setEmail} />
        <button type="submit" disabled={busy} className={primaryButtonClass}>
          Invia codice
        </button>
        <button
          type="button"
          onClick={() => {
            setStep("form");
            setError(null);
            setInfo(null);
          }}
          className="block text-sm text-neutral-700 underline dark:text-neutral-300"
        >
          Torna all&apos;accesso
        </button>
        {error ? (
          <p className="text-sm text-red-600" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    );
  }

  if (step === "reset-password") {
    return (
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void saveNewPassword();
        }}
      >
        {header}
        <PasswordField
          label="Nuova password"
          autoComplete="new-password"
          password={password}
          showPassword={showPassword}
          describedBy={passwordHintId}
          onChange={setPassword}
          onToggle={() => setShowPassword((current) => !current)}
        />
        <PasswordRequirements id={passwordHintId} requirements={requirements} />
        <button
          type="submit"
          disabled={busy || !passwordMeetsRequirements(password)}
          className={primaryButtonClass}
        >
          Salva password
        </button>
        {info ? <p className="text-sm text-neutral-600 dark:text-neutral-400">{info}</p> : null}
        {error ? (
          <p className="text-sm text-red-600" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    );
  }

  return (
    <div className="space-y-6">
      {header}
      <div className="flex border-b border-neutral-200 dark:border-neutral-800" role="tablist" aria-label="Accesso o registrazione">
        <TabButton selected={tab === "accedi"} onClick={() => switchTab("accedi")}>
          Accedi
        </TabButton>
        <TabButton selected={tab === "registrati"} onClick={() => switchTab("registrati")}>
          Registrati
        </TabButton>
      </div>

      {tab === "accedi" ? (
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void signInPassword();
          }}
        >
          <EmailField email={email} onChange={setEmail} />
          <PasswordField
            label="Password"
            autoComplete="current-password"
            password={password}
            showPassword={showPassword}
            onChange={setPassword}
            onToggle={() => setShowPassword((current) => !current)}
          />
          <button
            type="button"
            onClick={() => {
              setStep("reset-email");
              setError(null);
              setInfo(null);
            }}
            className="block text-sm text-neutral-700 underline dark:text-neutral-300"
          >
            Password dimenticata?
          </button>
          <button type="submit" disabled={busy} className={primaryButtonClass}>
            Accedi
          </button>
        </form>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void createAccount();
          }}
        >
          <EmailField email={email} onChange={setEmail} autoComplete="email" />
          <PasswordField
            label="Password"
            autoComplete="new-password"
            password={password}
            showPassword={showPassword}
            describedBy={passwordHintId}
            onChange={setPassword}
            onToggle={() => setShowPassword((current) => !current)}
          />
          {showRequirements ? <PasswordRequirements id={passwordHintId} requirements={requirements} /> : null}
          <button
            type="submit"
            disabled={busy || !passwordMeetsRequirements(password)}
            className={primaryButtonClass}
          >
            Registrati
          </button>
          {error === "Questo indirizzo ha già un account. Accedi." ? (
            <button
              type="button"
              onClick={() => switchTab("accedi")}
              className="block text-sm text-neutral-700 underline dark:text-neutral-300"
            >
              Vai ad Accedi
            </button>
          ) : null}
        </form>
      )}

      {tab === "accedi" && webAuthn ? (
        <div className="space-y-4">
          <div className="flex items-center gap-3 text-sm text-neutral-500">
            <span className="h-px flex-1 bg-neutral-200 dark:bg-neutral-800" />
            oppure
            <span className="h-px flex-1 bg-neutral-200 dark:bg-neutral-800" />
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void signInPasskey()}
            className={secondaryButtonClass}
          >
            <Fingerprint className="h-4 w-4" aria-hidden />
            Accedi con passkey
          </button>
        </div>
      ) : null}

      {info ? <p className="text-sm text-neutral-600 dark:text-neutral-400">{info}</p> : null}
      {error ? (
        <p className="text-sm text-red-600" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function TabButton({
  selected,
  onClick,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      onClick={onClick}
      className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${
        selected
          ? "border-neutral-900 text-foreground dark:border-neutral-100"
          : "border-transparent text-neutral-500 hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}

function EmailField({
  email,
  onChange,
  autoComplete = "email",
}: {
  email: string;
  onChange: (value: string) => void;
  autoComplete?: string;
}) {
  const id = useId();
  return (
    <div className="text-sm">
      <label htmlFor={id}>Email</label>
      <input
        id={id}
        type="email"
        required
        autoComplete={autoComplete}
        value={email}
        onChange={(event) => onChange(event.target.value)}
        className={inputClass}
      />
    </div>
  );
}

function PasswordField({
  label,
  autoComplete,
  password,
  showPassword,
  describedBy,
  onChange,
  onToggle,
}: {
  label: string;
  autoComplete: "current-password" | "new-password";
  password: string;
  showPassword: boolean;
  describedBy?: string;
  onChange: (value: string) => void;
  onToggle: () => void;
}) {
  const id = useId();
  return (
    <div className="text-sm">
      <label htmlFor={id}>{label}</label>
      <span className="relative mt-1 block">
        <input
          id={id}
          type={showPassword ? "text" : "password"}
          required
          autoComplete={autoComplete}
          aria-describedby={describedBy}
          value={password}
          onChange={(event) => onChange(event.target.value)}
          className="w-full rounded-md border border-neutral-300 bg-transparent py-2 pl-3 pr-11 dark:border-neutral-700"
        />
        <button
          type="button"
          onClick={onToggle}
          className="absolute inset-y-0 right-0 flex items-center px-3 text-neutral-500"
          aria-label={showPassword ? "Nascondi password" : "Mostra password"}
        >
          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </span>
    </div>
  );
}

function PasswordRequirements({
  id,
  requirements,
}: {
  id: string;
  requirements: ReturnType<typeof passwordRequirements>;
}) {
  return (
    <ul id={id} className="space-y-1 text-sm" aria-live="polite">
      {requirements.map((rule) => (
        <li
          key={rule.id}
          className={rule.met ? "text-green-700 dark:text-green-400" : "text-neutral-500"}
        >
          {rule.met ? "✓" : "○"} {rule.label}
        </li>
      ))}
    </ul>
  );
}
