import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { SignupProvider } from "@/components/SignupForm";
import { AnnoLuceView } from "@/components/anno-luce/AnnoLuceView";
import { SAMPLE_PAST_BILL, pastMonthsFromBills } from "@/lib/anno-luce/bills";
import { fixtureForecast } from "@/lib/anno-luce/fixture";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Anteprima bollette",
  robots: { index: false, follow: false },
};

function previewEnabled() {
  return process.env.NODE_ENV === "development" || process.env.VERCEL_ENV === "preview";
}

export default function PastBillsPreviewPage() {
  if (!previewEnabled()) notFound();
  const forecast = fixtureForecast();
  const input = { ...forecast.input, past_bills: [SAMPLE_PAST_BILL] };
  return (
    <SignupProvider>
      <div className="flex min-h-full flex-1 flex-col bg-background font-sans text-foreground">
        <Header />
        <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 pb-16 pt-10 sm:px-6 sm:pt-12">
          <p className="mb-4 text-sm text-neutral-500">
            Anteprima con una bolletta di esempio, senza database. Visibile solo in sviluppo e sulle preview Vercel.
          </p>
          <AnnoLuceView
            forecast={{
              ...forecast,
              input,
              pastMonths: pastMonthsFromBills([SAMPLE_PAST_BILL], forecast.window.startMonth),
            }}
            mode="public"
          />
        </main>
        <Footer />
      </div>
    </SignupProvider>
  );
}
