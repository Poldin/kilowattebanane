"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Mode = "passkey" | "otp" | "password";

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
    const supabase = createClient();
    if (hasPasskey) {
      setOfferPasskey(true);
      return;
    }
    await goAfterLogin();
    void supabase;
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
        options: { shouldCreateUser: true },
      });
      if (otpError) {
        setError("Invio del codice non riuscito.");
        return;
      }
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
        type: "email",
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
      const signed = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (!signed.error) {
        await afterSignIn();
        return;
      }
      const created = await supabase.auth.signUp({
        email: email.trim(),
        password,
      });
      if (created.error) {
        setError("Accesso non riuscito.");
        return;
      }
      if (created.data.session) {
        await afterSignIn();
        return;
      }
      setMode("otp");
      setOtpSent(true);
      setError(null);
    } catch {
      setError("Accesso non riuscito.");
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

  return (
    <div className="space-y-6">
      {hasPasskey ? (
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
            Se perdi il dispositivo, puoi rientrare con un codice inviato alla tua email.
          </p>
          <button
            type="button"
            onClick={() => setMode("otp")}
            className="text-sm text-neutral-700 underline dark:text-neutral-300"
          >
            Accedi con email
          </button>
        </div>
      ) : (
        <p className="text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
          Questo dispositivo non supporta le passkey. Entra con email e password. Se perdi
          l&apos;accesso, puoi usare un codice inviato alla tua email.
        </p>
      )}

      {mode === "otp" || (!hasPasskey && mode !== "password") ? (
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

      {!hasPasskey ? (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            void signInPassword();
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
            Accedi
          </button>
          <button
            type="button"
            onClick={() => setMode("otp")}
            className="block text-sm text-neutral-700 underline dark:text-neutral-300"
          >
            Usa un codice email
          </button>
        </form>
      ) : null}

      {error ? <p className="text-sm text-red-600">{error}</p> : null}
    </div>
  );
}
