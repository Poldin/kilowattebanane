import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { SignupProvider } from "@/components/SignupForm";
import { AnnoLuceAccountHome } from "@/components/anno-luce/AnnoLuceAccountHome";
import { AnnoLuceConnectedAssistants } from "@/components/anno-luce/AnnoLuceConnectedAssistants";
import { listConnectedAssistants } from "@/lib/anno-luce/oauth-grants";
import { AnnoLuceShareClose } from "@/components/anno-luce/AnnoLuceShareClose";
import { ensureAnnoLuceAccount, listOwnedForecasts } from "@/lib/anno-luce/account";
import { getAnnoLuceUser } from "@/lib/anno-luce/auth";
import {
  annoLuceFixtureEnabled,
  FIXTURE_FORECAST_A,
  FIXTURE_FORECAST_B,
} from "@/lib/anno-luce/fixture";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Account · Anno Luce",
  robots: { index: false, follow: false },
};

type Props = { searchParams: Promise<{ vista?: string }> };

export default async function AnnoLuceAccountPage({ searchParams }: Props) {
  const { vista } = await searchParams;
  if (annoLuceFixtureEnabled()) {
    const forecasts =
      vista === "picker"
        ? [
            { id: FIXTURE_FORECAST_A, label: "Casa", annualEur: 1200 },
            { id: FIXTURE_FORECAST_B, label: "Simulazione", annualEur: 980 },
          ]
        : [];
    return accountShell(forecasts, [
      { clientId: "fixture-claude", name: "Claude", grantedAt: "2026-12-20T10:00:00.000Z" },
      { clientId: "fixture-chatgpt", name: "ChatGPT", grantedAt: "2026-12-22T10:00:00.000Z" },
    ]);
  }

  const user = await getAnnoLuceUser();
  if (!user) redirect("/anno-luce/accedi?next=/anno-luce/account");

  try {
    await ensureAnnoLuceAccount(user.id, user.email);
  } catch (error) {
    console.error("anno-luce account", error instanceof Error ? error.message : "error");
  }

  let forecasts: Awaited<ReturnType<typeof listOwnedForecasts>> = [];
  try {
    forecasts = await listOwnedForecasts(user.id);
  } catch (error) {
    console.error("anno-luce forecasts", error instanceof Error ? error.message : "error");
  }

  let assistants: Awaited<ReturnType<typeof listConnectedAssistants>> = [];
  try {
    assistants = await listConnectedAssistants();
  } catch (error) {
    console.error("anno-luce assistants", error instanceof Error ? error.message : "error");
  }

  return accountShell(
    forecasts.map((row) => ({
      id: row.id,
      label: row.label,
      annualEur: row.last_annual_eur,
    })),
    assistants,
  );
}

function accountShell(
  forecasts: Array<{ id: string; label: string | null; annualEur: number | null }>,
  assistants: Array<{ clientId: string; name: string; grantedAt: string }>,
) {
  return (
    <SignupProvider>
      <div className="flex min-h-full flex-1 flex-col bg-background font-sans text-foreground">
        <Header />
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pb-16 pt-10 sm:px-6 sm:pt-12">
          <AnnoLuceAccountHome forecasts={forecasts} />
          <AnnoLuceConnectedAssistants assistants={assistants} />
          <AnnoLuceShareClose />
        </main>
        <Footer />
      </div>
    </SignupProvider>
  );
}
