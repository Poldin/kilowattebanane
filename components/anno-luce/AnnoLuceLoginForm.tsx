"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Mode = "passkey" | "otp" | "password" | "signup";
type OtpKind = "email" | "signup";

async function passkeysAvailable() {
  if (typeof window === "undefined") return false;
  if (!window.PublicKeyCredential) return false;
  try {
    if (typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === "function") {
      return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    }
  } catch {
    return false;
  }
  return true;
}

export function AnnoLuceLoginForm() {
  const router = useRouter();
  const [hasPasskey, setHasPasskey] = useState(false);
  const [mode, setMode] = useState<Mode>("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpKind, setOtpKind] = useState<OtpKind>("email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offerPasskey, setOfferPasskey] = useState(false);

  useEffect(() => {
    void passkeysAvailable().then((ok) => {
      setHasPasskey(ok);
      setMode(ok ? "passkey" : "password");
    });
  }, []);

  async function afterSignIn() {
    if (hasPasskey) {
      setOfferPasskey(true);
      return;
    }
    await goAfterLogin();
  }

  async function signInPasskey() {
    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      const { error: passkeyError } = await supabase.auth.signInWithPasskey();
      if (passkeyError) {
        setError("Accesso con passkey non riuscito. Usa l'email.");
        setMode("otp");
        return;
      }
      await goAfterLogin();
    } catch {
      setError("Accesso con passkey non riuscito. Usa l'email.");
      setMode("otp");
    } finally {
      setBusy(false);
    }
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

  async function sendOtp() {
    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      const { error: otpError } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: { shouldCreateUser: hasPasskey },
      });
      if (otpError) {
        setError(
          hasPasskey
            ? "Invio del codice non riuscito."
            : "Invio del codice non riuscito. Se non hai un account, creane uno.",
        );
        return;
      }
      setOtpKind("email");
      setOtpSent(true);
    } catch {
      setError("Invio del codice non riuscito.");
    } finally {
      setBusy(false);
    }
  }

  async function verifyOtp() {
    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      const { error: verifyError } = await supabase.auth.verifyOtp({
        email: email.trim(),
        token: otp.trim(),
        type: otpKind,
      });
      if (verifyError) {
        setError("Codice non valido.");
        return;
      }
      await afterSignIn();
    } catch {
      setError("Codice non valido.");
    } finally {
      setBusy(false);
    }
  }

  async function signInPassword() {
    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (signInError) {
        setError("Email o password non validi.");
        return;
      }
      await afterSignIn();
    } catch {
      setError("Email o password non validi.");
    } finally {
      setBusy(false);
    }
  }

  async function createAccount() {
    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      const created = await supabase.auth.signUp({
        email: email.trim(),
        password,
      });
      if (created.error) {
        setError("Creazione account non riuscita.");
        return;
      }
      if (created.data.user?.identities?.length === 0) {
        setError("Questo indirizzo ha già un account. Accedi.");
        return;
      }
      if (created.data.session) {
        await afterSignIn();
        return;
      }
      setOtpKind("signup");
      setMode("otp");
      setOtpSent(true);
    } catch {
      setError("Creazione account non riuscita.");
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

  if (offerPasskey) {
    return (
      <div className="space-y-4">
        <p className="text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
          Accesso effettuato. Puoi attivare una passkey su questo dispositivo. Se perdi il
          dispositivo, rientri con un codice inviato alla tua email.
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={() => void registerPasskey()}
          className="inline-flex w-full items-center justify-center rounded-full bg-neutral-900 px-5 py-3 text-sm font-semibold text-yellow-50 disabled:opacity-60 sm:w-auto dark:bg-neutral-100 dark:text-neutral-900"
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
          Continua senza passkey
        </button>
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
      </div>
    );
  }

  const showOtp = mode === "otp";
  const showPassword = !hasPasskey && (mode === "password" || mode === "signup");

  return (
    <div className="space-y-6">
      {hasPasskey && mode === "passkey" ? (
        <div className="space-y-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => void signInPasskey()}
            className="inline-flex w-full items-center justify-center rounded-full bg-neutral-900 px-5 py-3 text-sm font-semibold text-yellow-50 disabled:opacity-60 sm:w-auto dark:bg-neutral-100 dark:text-neutral-900"
          >
            Accedi con passkey
          </button>
          <p className="text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
            Al primo accesso, o se perdi il dispositivo, continua con l&apos;email. Ti inviamo un codice.
          </p>
          <button
            type="button"
            onClick={() => {
              setMode("otp");
              setOtpSent(false);
              setOtpKind("email");
              setError(null);
            }}
            className="text-sm text-neutral-700 underline dark:text-neutral-300"
          >
            Continua con l&apos;email
          </button>
        </div>
      ) : hasPasskey && mode === "otp" ? (
        <div className="space-y-3">
          <p className="text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
            Inserisci l&apos;email. Ti inviamo un codice per il primo accesso o per rientrare se hai perso il dispositivo.
          </p>
          <button
            type="button"
            onClick={() => {
              setMode("passkey");
              setOtpSent(false);
              setError(null);
            }}
            className="text-sm text-neutral-700 underline dark:text-neutral-300"
          >
            Torna alla passkey
          </button>
        </div>
      ) : (
        <p className="text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
          {mode === "signup"
            ? "Crea un account con email e password. Ti invieremo un codice per confermare l'indirizzo."
            : mode === "otp"
              ? "Inserisci l'email. Ti inviamo un codice per rientrare."
              : "Entra con email e password, oppure con un codice inviato alla tua email."}
        </p>
      )}

      {showOtp ? (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (otpSent) void verifyOtp();
            else void sendOtp();
          }}
        >
          <label className="block text-sm">
            Email
            <input
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="mt-1 w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 dark:border-neutral-700"
            />
          </label>
          {otpSent ? (
            <label className="block text-sm">
              Codice
              <input
                inputMode="numeric"
                required
                value={otp}
                onChange={(event) => setOtp(event.target.value)}
                className="mt-1 w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 dark:border-neutral-700"
              />
            </label>
          ) : null}
          <button
            type="submit"
            disabled={busy}
            className="inline-flex w-full items-center justify-center rounded-full border border-neutral-300 px-5 py-3 text-sm font-semibold disabled:opacity-60 sm:w-auto dark:border-neutral-700"
          >
            {otpSent ? "Conferma codice" : "Invia codice"}
          </button>
        </form>
      ) : null}

      {showPassword ? (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (mode === "signup") void createAccount();
            else void signInPassword();
          }}
        >
          <label className="block text-sm">
            Email
            <input
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="mt-1 w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 dark:border-neutral-700"
            />
          </label>
          <label className="block text-sm">
            Password
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="mt-1 w-full rounded-md border border-neutral-300 bg-transparent px-3 py-2 dark:border-neutral-700"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex w-full items-center justify-center rounded-full bg-neutral-900 px-5 py-3 text-sm font-semibold text-yellow-50 disabled:opacity-60 sm:w-auto dark:bg-neutral-100 dark:text-neutral-900"
          >
            {mode === "signup" ? "Crea un account" : "Accedi"}
          </button>
          {mode === "signup" ? (
            <button
              type="button"
              onClick={() => {
                setMode("password");
                setError(null);
              }}
              className="block text-sm text-neutral-700 underline dark:text-neutral-300"
            >
              Ho già un account
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  setMode("otp");
                  setOtpSent(false);
                  setError(null);
                }}
                className="block text-sm text-neutral-700 underline dark:text-neutral-300"
              >
                Usa un codice email
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("signup");
                  setError(null);
                }}
                className="block text-sm text-neutral-700 underline dark:text-neutral-300"
              >
                Crea un account
              </button>
            </>
          )}
        </form>
      ) : null}

      {error ? <p className="text-sm text-red-600">{error}</p> : null}
    </div>
  );
}
