"use client";

import {
  FormEvent,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { RegionSelect } from "@/components/RegionSelect";
import { TariffSelect } from "@/components/TariffSelect";
import {
  MAIL_DEFAULT_TARIFF_PLAN,
  tariffMailPhrase,
  tariffPlanLabel,
  type TariffPlanId,
} from "@/lib/fasce";
import { persistTariffPref, readTariffPref, TARIFF_PREF_EVENT } from "@/lib/tariff-pref";
import { zoneNameForRegion } from "@/lib/regions";
import { FasciaBadgeGroup } from "@/components/TariffSelect";

type SignupContextValue = {
  openSignup: () => void;
};

const SignupContext = createContext<SignupContextValue | null>(null);

export function SignupProvider({ children }: { children: React.ReactNode }) {
  const openSignup = useCallback(() => {
    document.getElementById("iscriviti")?.scrollIntoView({ behavior: "smooth" });
  }, []);

  return (
    <SignupContext.Provider value={{ openSignup }}>
      {children}
    </SignupContext.Provider>
  );
}

export function useSignup() {
  const context = useContext(SignupContext);
  if (!context) {
    throw new Error("useSignup must be used within SignupProvider");
  }
  return context;
}

export function SignupSlot({
  className = "mx-auto mt-10 w-full max-w-md scroll-mt-20 sm:mt-12",
}: {
  className?: string;
}) {
  return (
    <div id="iscriviti" className={className}>
      <SignupForm />
    </div>
  );
}

type ConfirmedSignup = {
  email: string;
  region: string;
  tariff: TariffPlanId;
  mode: "new" | "already" | "updated";
};

type SubscribeResponse = {
  ok?: boolean;
  status?: string;
  purpose?: string;
  error?: string;
};

export function SignupForm() {
  const [region, setRegion] = useState("");
  const [tariff, setTariff] = useState<TariffPlanId>(MAIL_DEFAULT_TARIFF_PLAN);
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [step, setStep] = useState<"details" | "code">("details");
  const [codePurpose, setCodePurpose] = useState<"signup" | "change">("signup");
  const [confirmed, setConfirmed] = useState<ConfirmedSignup | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    const stored = readTariffPref();
    if (stored) setTariff(stored);

    function onPref(event: Event) {
      const next = (event as CustomEvent<TariffPlanId>).detail;
      if (next) setTariff(next);
    }

    window.addEventListener(TARIFF_PREF_EVENT, onPref);
    return () => window.removeEventListener(TARIFF_PREF_EVENT, onPref);
  }, []);

  function handleTariffChange(next: TariffPlanId) {
    setTariff(next);
    persistTariffPref(next);
  }

  async function requestCode(website: string) {
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          region,
          contractType: tariff,
          website,
        }),
      });
      const payload = (await response.json().catch(() => null)) as SubscribeResponse | null;
      if (!response.ok || !payload?.ok) {
        setError(payload?.error ?? "Non è stato possibile inviare il codice. Riprova.");
        return;
      }
      if (payload.status === "already") {
        persistTariffPref(tariff);
        setConfirmed({ email, region, tariff, mode: "already" });
        return;
      }
      setCodePurpose(payload.purpose === "change" ? "change" : "signup");
      setOtp("");
      setStep("code");
    } catch {
      setError("Non è stato possibile inviare il codice. Riprova.");
    } finally {
      setPending(false);
    }
  }

  async function verifyCode(website: string) {
    if (!/^\d{6}$/.test(otp)) {
      setError("Inserisci il codice a 6 cifre.");
      return;
    }
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/subscribe/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, otp, website }),
      });
      const payload = (await response.json().catch(() => null)) as SubscribeResponse | null;
      if (!response.ok || !payload?.ok) {
        setError(payload?.error ?? "Non è stato possibile verificare il codice. Riprova.");
        return;
      }
      persistTariffPref(tariff);
      setConfirmed({
        email,
        region,
        tariff,
        mode:
          payload.status === "already"
            ? "already"
            : payload.status === "updated"
              ? "updated"
              : "new",
      });
    } catch {
      setError("Non è stato possibile verificare il codice. Riprova.");
    } finally {
      setPending(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!region || !email || pending) return;
    const honeypot = new FormData(event.currentTarget).get("website");
    const website = typeof honeypot === "string" ? honeypot : "";
    if (step === "code") {
      await verifyCode(website);
      return;
    }
    await requestCode(website);
  }

  function handleConfirmedClose() {
    setConfirmed(null);
    setRegion("");
    setTariff(readTariffPref() ?? MAIL_DEFAULT_TARIFF_PLAN);
    setEmail("");
    setOtp("");
    setStep("details");
    setCodePurpose("signup");
    setError(null);
  }

  return (
    <section
      aria-labelledby="signup-heading"
      className="w-full rounded-lg border border-neutral-800 bg-[#111111] p-5 text-[#f5f5f5] sm:p-6 dark:border-neutral-200 dark:bg-[#f5f5f5] dark:text-[#111111]"
    >
      <h2
        id="signup-heading"
        className="text-3xl font-bold tracking-tight leading-tight sm:text-4xl"
      >
        {step === "code"
          ? codePurpose === "change"
            ? "Conferma la modifica"
            : "Controlla la posta"
          : "Monitora i prezzi dell'energia"}
      </h2>
      <p className="mt-2 text-sm text-neutral-300 dark:text-neutral-600">
        {step === "code"
          ? codePurpose === "change"
            ? `Per cambiare regione o piano ti abbiamo mandato un codice a 6 cifre a ${email.trim()}. Scade tra 10 minuti. Fino a quando non lo inserisci, la mail resta quella di adesso.`
            : `Ti abbiamo mandato un codice a 6 cifre a ${email.trim()}. Scade tra 10 minuti.`
          : "💌 Iscriviti e ricevi ogni giorno una mail con i prezzi dell'energia nella tua zona. Gratis."}
      </p>

      <form ref={formRef} onSubmit={handleSubmit} className="relative mt-5 flex flex-col gap-3">
        <div className="hidden" aria-hidden="true">
          <label>
            Sito web
            <input type="text" name="website" tabIndex={-1} autoComplete="off" />
          </label>
        </div>

        {step === "details" ? (
          <>
            <RegionSelect required value={region} onChange={setRegion} variant="inverted" />

            <TariffSelect
              value={tariff}
              onChange={handleTariffChange}
              variant="inverted"
              align="left"
              hideLabel={false}
              label="Come vuoi vedere i prezzi in mail?"
            />

            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-neutral-400 dark:text-neutral-600">
                Email
              </span>
              <input
                required
                type="email"
                autoComplete="email"
                placeholder="tu@email.it"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setError(null);
                }}
                className="h-10 w-full rounded-md border border-neutral-700 bg-neutral-900 px-3 text-sm text-neutral-100 outline-none transition-colors placeholder:text-neutral-500 focus:border-neutral-500 dark:border-neutral-300 dark:bg-white dark:text-[#111111] dark:placeholder:text-neutral-400 dark:focus:border-neutral-400"
              />
            </label>
          </>
        ) : (
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-neutral-400 dark:text-neutral-600">
              Codice
            </span>
            <input
              required
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              maxLength={6}
              pattern="[0-9]{6}"
              placeholder="000000"
              aria-label="Codice di verifica"
              value={otp}
              onChange={(e) => {
                setOtp(e.target.value.replace(/\D/g, "").slice(0, 6));
                setError(null);
              }}
              className="h-12 w-full max-w-48 rounded-md border border-neutral-700 bg-neutral-900 px-3 text-center text-2xl font-semibold tracking-[0.28em] text-neutral-100 outline-none transition-colors placeholder:tracking-normal placeholder:text-neutral-500 focus:border-neutral-500 dark:border-neutral-300 dark:bg-white dark:text-[#111111] dark:placeholder:text-neutral-400 dark:focus:border-neutral-400"
            />
          </label>
        )}

        {error ? (
          <p className="text-sm text-red-400 dark:text-red-600" role="alert">
            {error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={pending}
          className="mt-1 h-10 w-full rounded-md bg-[#f5f5f5] text-sm font-medium text-[#111111] transition-opacity hover:opacity-90 disabled:opacity-60 dark:bg-[#111111] dark:text-[#f5f5f5]"
        >
          {pending
            ? step === "code"
              ? "Verifica…"
              : "Invio codice…"
            : step === "code"
              ? "Conferma"
              : "💌 Iscriviti gratis"}
        </button>

        {step === "code" ? (
          <div className="flex items-center justify-between gap-3 text-sm">
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                const honeypot = formRef.current
                  ? new FormData(formRef.current).get("website")
                  : "";
                void requestCode(typeof honeypot === "string" ? honeypot : "");
              }}
              className="font-medium text-neutral-200 underline-offset-2 hover:underline disabled:opacity-60 dark:text-neutral-700"
            >
              Invia di nuovo
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                setStep("details");
                setOtp("");
                setError(null);
              }}
              className="font-medium text-neutral-200 underline-offset-2 hover:underline disabled:opacity-60 dark:text-neutral-700"
            >
              Cambia email
            </button>
          </div>
        ) : null}
      </form>

      <p className="mt-4 text-center text-xs text-neutral-400 dark:text-neutral-500">
        {step === "code"
          ? codePurpose === "change"
            ? "Senza il codice non cambiamo nulla: continui a ricevere la mail come prima."
            : "Senza il codice non ti iscriviamo e non ti mandiamo la mail quotidiana."
          : "Ti mandiamo un codice per confermare l'email. Se sei già iscritto e cambi regione o piano, serve lo stesso codice. Poi annulli quando vuoi, dal link in fondo a ogni mail."}
      </p>

      <SignupConfirmDialog confirmed={confirmed} onClose={handleConfirmedClose} />
    </section>
  );
}

function SignupConfirmDialog({
  confirmed,
  onClose,
}: {
  confirmed: ConfirmedSignup | null;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const zoneName = confirmed ? zoneNameForRegion(confirmed.region) : undefined;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (confirmed) {
      if (!dialog.open) dialog.showModal();
      return;
    }
    if (dialog.open) dialog.close();
  }, [confirmed]);

  function requestClose() {
    dialogRef.current?.close();
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className="signup-dialog"
      onClose={onClose}
      onCancel={(event) => {
        event.preventDefault();
        requestClose();
      }}
    >
      <div className="relative flex h-full min-h-0 w-full flex-1 flex-col">
        <button
          type="button"
          onClick={requestClose}
          className="absolute right-3 top-3 z-10 inline-flex h-11 w-11 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-foreground sm:right-4 sm:top-4 sm:h-10 sm:w-10 dark:hover:bg-neutral-900"
          aria-label="Chiudi"
        >
          <svg
            aria-hidden
            viewBox="0 0 16 16"
            className="h-5 w-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
          >
            <path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" />
          </svg>
        </button>

        <div className="flex min-h-0 flex-1 flex-col px-6 pb-4 pt-16 sm:px-8 sm:pb-2 sm:pt-10">
          <h2 id={titleId} className="pr-10 text-2xl font-semibold tracking-tight">
            {confirmed?.mode === "already"
              ? "Sei già iscritto"
              : confirmed?.mode === "updated"
                ? "Modifica confermata"
                : "Iscrizione confermata"}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
            {confirmed?.mode === "already"
              ? "Regione e piano sono già questi. Non serve un codice. La mail quotidiana continua come prima."
              : confirmed?.mode === "updated"
                ? `Da ora la mail quotidiana usa i prezzi${
                    confirmed ? ` ${tariffMailPhrase(confirmed.tariff)}` : ""
                  } nella regione che hai appena confermato.`
                : `Tutto pronto. Ogni giorno ti mandiamo i prezzi${
                    confirmed ? ` ${tariffMailPhrase(confirmed.tariff)}` : ""
                  } nella tua zona. Controlla la casella: ti arriva a breve una mail di benvenuto con i prezzi di oggi.`}
          </p>

          {confirmed ? (
            <dl className="mt-6 divide-y divide-neutral-200 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
              <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
                <dt className="text-xs font-medium tracking-wide text-neutral-500 uppercase">
                  Email
                </dt>
                <dd className="text-sm break-all text-foreground">{confirmed.email}</dd>
              </div>
              <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
                <dt className="text-xs font-medium tracking-wide text-neutral-500 uppercase">
                  Regione
                </dt>
                <dd className="text-sm text-foreground">{confirmed.region}</dd>
              </div>
              <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
                <dt className="text-xs font-medium tracking-wide text-neutral-500 uppercase">
                  In mail
                </dt>
                <dd className="flex flex-wrap items-center gap-2 text-sm text-foreground">
                  <span>{tariffPlanLabel(confirmed.tariff)}</span>
                  <FasciaBadgeGroup planId={confirmed.tariff} />
                </dd>
              </div>
              {zoneName ? (
                <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
                  <dt className="text-xs font-medium tracking-wide text-neutral-500 uppercase">
                    Zona
                  </dt>
                  <dd className="text-sm text-foreground">{zoneName}</dd>
                </div>
              ) : null}
            </dl>
          ) : null}
        </div>

        <div className="mt-auto px-6 pb-6 pt-2 sm:px-8 sm:pb-8">
          <button
            type="button"
            onClick={requestClose}
            className="h-11 w-full rounded-md bg-foreground text-sm font-medium text-background transition-opacity hover:opacity-90"
          >
            Chiudi
          </button>
        </div>
      </div>
    </dialog>
  );
}
