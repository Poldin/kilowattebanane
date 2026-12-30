import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { SignupProvider } from "@/components/SignupForm";
import { AnnoLuceProfile } from "@/components/anno-luce/AnnoLuceProfile";
import { listConnectedAssistants } from "@/lib/anno-luce/oauth-grants";
import { getAnnoLuceUser } from "@/lib/anno-luce/auth";
import {
  annoLuceFixtureEnabled,
  FIXTURE_ACCOUNT_EMAIL,
  FIXTURE_ASSISTANTS,
  FIXTURE_PASSKEYS,
} from "@/lib/anno-luce/fixture";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Profilo · Stima Luce",
  robots: { index: false, follow: false },
};

export default async function AnnoLuceProfilePage() {
  if (annoLuceFixtureEnabled()) {
    return profileShell({
      email: FIXTURE_ACCOUNT_EMAIL,
      assistants: [...FIXTURE_ASSISTANTS],
      fixturePasskeys: FIXTURE_PASSKEYS.map((item) => ({
        id: item.id,
        friendlyName: item.friendlyName,
        createdAt: item.createdAt,
      })),
    });
  }

  const user = await getAnnoLuceUser();
  if (!user) redirect("/stima-luce/accedi?next=/stima-luce/profilo");

  let assistants: Awaited<ReturnType<typeof listConnectedAssistants>> = [];
  try {
    assistants = await listConnectedAssistants();
  } catch (error) {
    console.error("anno-luce assistants", error instanceof Error ? error.message : "error");
  }

  return profileShell({
    email: user.email,
    assistants,
  });
}

function profileShell(options: {
  email: string | null;
  assistants: Array<{ clientId: string; name: string; grantedAt: string }>;
  fixturePasskeys?: Array<{ id: string; friendlyName: string; createdAt: string }>;
}) {
  return (
    <SignupProvider>
      <div className="flex min-h-full flex-1 flex-col bg-background font-sans text-foreground">
        <Header accountSignedIn />
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 pb-16 pt-10 sm:px-6 sm:pt-12">
          <AnnoLuceProfile
            email={options.email}
            assistants={options.assistants}
            fixturePasskeys={options.fixturePasskeys}
          />
        </main>
        <Footer />
      </div>
    </SignupProvider>
  );
}
