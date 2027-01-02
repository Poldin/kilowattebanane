import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { SignupProvider } from "@/components/SignupForm";
import { AnnoLuceView } from "@/components/anno-luce/AnnoLuceView";
import { pastMonthsFromBills } from "@/lib/anno-luce/bills";
import { fixtureForecast } from "@/lib/anno-luce/fixture";
import type { AnnoLucePastBillInput } from "@/lib/anno-luce/types";

const SAMPLE_2025_KWH = [580, 520, 410, 300, 230, 190, 250, 210, 240, 310, 540, 600];
const SAMPLE_2025_EUR = [232, 208, 168, 126, 98, 84, 108, 92, 104, 132, 220, 246];

const SAMPLE_PREVIEW_PAST_BILLS: AnnoLucePastBillInput[] = [
  ...SAMPLE_2025_KWH.map((kwh, index) => {
    const month = String(index + 1).padStart(2, "0");
    const lastDay = new Date(Date.UTC(2025, index + 1, 0)).getUTCDate();
    return {
      id: `BILL_2025_${month}`,
      period_from: `2025-${month}-01`,
      period_to: `2025-${month}-${String(lastDay).padStart(2, "0")}`,
      kwh,
      eur: SAMPLE_2025_EUR[index],
      supplier: "Hera",
      tariff: "Servizio Tutele Graduali",
    };
  }),
  {
    id: "BILL_2026_01",
    period_from: "2026-01-01",
    period_to: "2026-01-31",
    kwh: 612.4,
    eur: 248.1,
    bands: { f1: 214.3, f2: 176.8, f3: 221.3 },
    supplier: "Hera",
    tariff: "Servizio Tutele Graduali",
  },
  {
    id: "BILL_2026_02",
    period_from: "2026-02-01",
    period_to: "2026-02-28",
    kwh: 548.7,
    eur: 226.4,
    bands: { f1: 192.1, f23: 356.6 },
    supplier: "Hera",
    tariff: "Servizio Tutele Graduali",
  },
  {
    id: "BILL_2026_03",
    period_from: "2026-03-01",
    period_to: "2026-03-31",
    kwh: 401.2,
    eur: 171.8,
    bands: { f1: 138.4, f2: 121.5, f3: 141.3 },
    supplier: "Hera",
    tariff: "Servizio Tutele Graduali",
  },
  {
    id: "BILL_2026_04",
    period_from: "2026-04-01",
    period_to: "2026-04-30",
    kwh: 286.5,
    eur: 128.9,
    supplier: "Hera",
    tariff: "Servizio Tutele Graduali",
  },
  {
    id: "BILL_2026_05",
    period_from: "2026-05-01",
    period_to: "2026-05-31",
    kwh: 214.8,
    eur: 102.3,
    bands: { f1: 72.4, f2: 64.1, f3: 78.3 },
    supplier: "Hera",
    tariff: "Servizio Tutele Graduali",
  },
  {
    id: "BILL_2026_06",
    period_from: "2026-06-01",
    period_to: "2026-06-30",
    kwh: 168.3,
    supplier: "Hera",
    tariff: "Servizio Tutele Graduali",
  },
  {
    id: "BILL_2026_07",
    period_from: "2026-07-01",
    period_to: "2026-07-31",
    kwh: 241.6,
    eur: 118.7,
    bands: { f1: 80.2, f23: 161.4 },
    supplier: "Enel Energia",
    tariff: "Fixa Time",
  },
  {
    id: "BILL_2026_08",
    period_from: "2026-08-01",
    period_to: "2026-08-31",
    kwh: 198.9,
    eur: 99.4,
    supplier: "Enel Energia",
    tariff: "Fixa Time",
  },
  {
    id: "BILL_2026_09",
    period_from: "2026-09-01",
    period_to: "2026-09-30",
    kwh: 198.4,
    bands: { f1: 70.2, f23: 128.2 },
    supplier: "Enel Energia",
    tariff: "Fixa Time",
  },
  {
    id: "BILL_2026_10_11",
    period_from: "2026-10-01",
    period_to: "2026-11-30",
    kwh: 842.185,
    eur: 347.96,
    supplier: "Enel Energia",
    tariff: "Fixa Time",
    monthly_kwh: [
      { month: "2026-10", kwh: 285.333, eur: 120, bands: { f1: 110.1, f2: 80.2, f3: 95.033 } },
      { month: "2026-11", kwh: 556.852, eur: 227.96, bands: { f1: 190.4, f2: 160.452, f3: 206 } },
    ],
  },
  {
    id: "BILL_2026_12",
    period_from: "2026-12-01",
    period_to: "2026-12-31",
    kwh: 590.2,
    eur: 241.5,
    bands: { f1: 205.6, f2: 178.4, f3: 206.2 },
    supplier: "Enel Energia",
    tariff: "Fixa Time",
  },
];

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
  const pastBills = SAMPLE_PREVIEW_PAST_BILLS;
  const input = { ...forecast.input, past_bills: pastBills };
  return (
    <SignupProvider>
      <div className="flex min-h-full flex-1 flex-col bg-background font-sans text-foreground">
        <Header />
        <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-4 pb-16 pt-10 sm:px-6 sm:pt-12">
          <p className="mb-4 text-sm text-neutral-500">
            Anteprima con bollette di esempio, senza database. Due anni reali, 2025 e 2026: nel 2026 giugno e settembre non hanno euro, e i contratti passati sono due. Poi le stime 2027. Visibile solo in sviluppo e sulle preview Vercel.
          </p>
          <AnnoLuceView
            forecast={{
              ...forecast,
              input,
              pastMonths: pastMonthsFromBills(pastBills, forecast.window.startMonth),
            }}
            mode="public"
          />
        </main>
        <Footer />
      </div>
    </SignupProvider>
  );
}
