"use client";

import { Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import {
  AnnoLuceConnectedAssistants,
  type AssistantItem,
} from "@/components/anno-luce/AnnoLuceConnectedAssistants";
import {
  passwordMeetsRequirements,
  passwordRequirements,
} from "@/lib/anno-luce/password";
import { createClient } from "@/lib/supabase/client";

const primaryButtonClass =
  "inline-flex w-full items-center justify-center rounded-full bg-neutral-900 px-5 py-3 text-sm font-semibold text-yellow-50 disabled:opacity-60 sm:w-auto dark:bg-neutral-100 dark:text-neutral-900";

export type PasskeyItem = {
  id: string;
  friendlyName: string;
  createdAt: string;
};

export function AnnoLuceProfile({
  email,
  assistants,
  fixturePasskeys,
}: {
  email: string | null;
  assistants: AssistantItem[];
  fixturePasskeys?: PasskeyItem[];
}) {
  const router = useRouter();
  const passwordHintId = useId();
  const [passkeys, setPasskeys] = useState<PasskeyItem[]>(fixturePasskeys ?? []);
  const [passkeysReady, setPasskeysReady] = useState(Boolean(fixturePasskeys));
  const [passkeyMessage, setPasskeyMessage] = useState<string | null>(null);
  const [passkeyBusy, setPasskeyBusy] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  useEffect(() => {
    if (fixturePasskeys) return;
    let cancelled = false;
    void (async () => {
      try {
        const supabase = createClient();
        const { data, error } = await supabase.auth.passkey.list();
        if (cancelled) return;
        if (error) {
          setPasskeyMessage("Elenco passkey non disponibile.");
          setPasskeysReady(true);
          return;
        }
        setPasskeys(
          (data ?? []).map((item) => ({
            id: item.id,
            friendlyName: item.friendly_name?.trim() || "Passkey",
            createdAt: item.created_at,
          })),
        );
        setPasskeysReady(true);
      } catch {
        if (!cancelled) {
          setPasskeyMessage("Elenco passkey non disponibile.");
          setPasskeysReady(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fixturePasskeys]);

  async function registerPasskey() {
    setPasskeyBusy("register");
    setPasskeyMessage(null);
    if (fixturePasskeys) {
      setPasskeys((current) => [
        ...current,
        {
          id: `fixture-${current.length + 1}`,
          friendlyName: "Questo dispositivo",
          createdAt: new Date().toISOString(),
        },
      ]);
      setPasskeyMessage("Passkey attivata su questo dispositivo.");
      setPasskeyBusy(null);
      return;
    }
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.registerPasskey();
      if (error) {
        setPasskeyMessage("Passkey non attivata.");
        return;
      }
      const listed = await supabase.auth.passkey.list();
      if (!listed.error) {
        setPasskeys(
          (listed.data ?? []).map((item) => ({
            id: item.id,
            friendlyName: item.friendly_name?.trim() || "Passkey",
            createdAt: item.created_at,
          })),
        );
      }
      setPasskeyMessage("Passkey attivata su questo dispositivo.");
    } catch {
      setPasskeyMessage("Passkey non attivata.");
    } finally {
      setPasskeyBusy(null);
    }
  }

  async function removePasskey(passkeyId: string) {
    setPasskeyBusy(passkeyId);
    setPasskeyMessage(null);
    if (fixturePasskeys) {
      setPasskeys((current) => current.filter((item) => item.id !== passkeyId));
      setPasskeyBusy(null);
      return;
    }
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.passkey.delete({ passkeyId });
      if (error) {
        setPasskeyMessage("Rimozione della passkey non riuscita.");
        return;
      }
      setPasskeys((current) => current.filter((item) => item.id !== passkeyId));
    } catch {
      setPasskeyMessage("Rimozione della passkey non riuscita.");
    } finally {
      setPasskeyBusy(null);
    }
  }

  async function savePassword() {
    if (!passwordMeetsRequirements(password)) {
      setPasswordError("La password non rispetta tutti i requisiti.");
      setPasswordMessage(null);
      return;
    }
    setPasswordBusy(true);
    setPasswordError(null);
    setPasswordMessage(null);
    if (fixturePasskeys) {
      setPassword("");
      setPasswordMessage("Password aggiornata.");
      setPasswordBusy(false);
      return;
    }
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.updateUser({ password });
      if (error) {
        if (error.code === "weak_password") {
          setPasswordError("La password non rispetta tutti i requisiti.");
          return;
        }
        setPasswordError("Aggiornamento della password non riuscito.");
        return;
      }
      setPassword("");
      setPasswordMessage("Password aggiornata.");
    } catch {
      setPasswordError("Aggiornamento della password non riuscito.");
    } finally {
      setPasswordBusy(false);
    }
  }

  async function signOut() {
    if (!fixturePasskeys) {
      const supabase = createClient();
      await supabase.auth.signOut({ scope: "local" });
    }
    router.replace("/stima-luce");
    router.refresh();
  }

  const requirements = passwordRequirements(password);

  return (
    <div>
      <h1 className="text-3xl font-semibold tracking-tight">Profilo</h1>

      <section className="mt-8">
        <h2 className="text-lg font-medium">Email</h2>
        <p className="mt-2 text-base text-foreground">{email?.trim() || "Email non disponibile"}</p>
      </section>

      <section className="mt-10">
        <h2 className="text-lg font-medium">Passkey</h2>
        <p className="mt-2 text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
          Una passkey ti permette di entrare più rapidamente da questo dispositivo.
        </p>
        {!passkeysReady ? (
          <p className="mt-4 text-sm text-neutral-600 dark:text-neutral-400">Caricamento…</p>
        ) : passkeys.length === 0 ? (
          <p className="mt-4 text-sm text-neutral-600 dark:text-neutral-400">Nessuna passkey attiva.</p>
        ) : (
          <ul className="mt-4 divide-y divide-neutral-200 border-y border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
            {passkeys.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-3 py-3">
                <div>
                  <p className="text-sm font-medium">{item.friendlyName}</p>
                  <p className="text-xs text-neutral-500">
                    Attivata il {new Date(item.createdAt).toLocaleDateString("it-IT")}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={passkeyBusy === item.id}
                  onClick={() => void removePasskey(item.id)}
                  className="text-sm underline"
                >
                  Rimuovi
                </button>
              </li>
            ))}
          </ul>
        )}
        <button
          type="button"
          disabled={passkeyBusy === "register"}
          onClick={() => void registerPasskey()}
          className="mt-4 text-sm underline"
        >
          Attiva la passkey su questo dispositivo
        </button>
        {passkeyMessage ? (
          <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">{passkeyMessage}</p>
        ) : null}
      </section>

      <section className="mt-10">
        <h2 className="text-lg font-medium">Password</h2>
        <form
          className="mt-4 space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void savePassword();
          }}
        >
          <div className="text-sm">
            <label htmlFor="anno-luce-new-password">Nuova password</label>
            <span className="relative mt-1 block">
              <input
                id="anno-luce-new-password"
                type={showPassword ? "text" : "password"}
                required
                autoComplete="new-password"
                aria-describedby={passwordHintId}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="w-full rounded-md border border-neutral-300 bg-transparent py-2 pl-3 pr-11 dark:border-neutral-700"
              />
              <button
                type="button"
                onClick={() => setShowPassword((current) => !current)}
                className="absolute inset-y-0 right-0 flex items-center px-3 text-neutral-500"
                aria-label={showPassword ? "Nascondi password" : "Mostra password"}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </span>
          </div>
          <ul id={passwordHintId} className="space-y-1 text-sm" aria-live="polite">
            {requirements.map((rule) => (
              <li
                key={rule.id}
                className={rule.met ? "text-green-700 dark:text-green-400" : "text-neutral-500"}
              >
                {rule.met ? "✓" : "○"} {rule.label}
              </li>
            ))}
          </ul>
          <button
            type="submit"
            disabled={passwordBusy || !passwordMeetsRequirements(password)}
            className={primaryButtonClass}
          >
            Salva password
          </button>
          {passwordMessage ? (
            <p className="text-sm text-neutral-600 dark:text-neutral-400">{passwordMessage}</p>
          ) : null}
          {passwordError ? (
            <p className="text-sm text-red-600" role="alert">
              {passwordError}
            </p>
          ) : null}
        </form>
      </section>

      <AnnoLuceConnectedAssistants assistants={assistants} />

      <p className="mt-10">
        <Link href="/stima-luce/account" className="text-sm underline">
          Le tue stime
        </Link>
      </p>

      <button
        type="button"
        onClick={() => void signOut()}
        className="mt-6 text-sm text-neutral-700 underline dark:text-neutral-300"
      >
        Esci
      </button>
    </div>
  );
}
