import { AnnoLuceCopyAiButton } from "@/components/anno-luce/AnnoLuceCopyAiButton";
import { annoLuceOwnedNotificationsPrompt } from "@/lib/mcp/connect-prompt";

export function AnnoLuceOwnerSettings({
  forecastId,
  lines,
}: {
  forecastId: string;
  lines: string[];
}) {
  const prompt = annoLuceOwnedNotificationsPrompt(forecastId);

  return (
    <section className="mt-10">
      <h2 className="text-xl font-medium text-foreground">Aggiornamenti e notifiche</h2>
      <ul className="mt-4 space-y-2">
        {lines.map((line) => (
          <li key={line} className="text-base leading-relaxed text-neutral-800 dark:text-neutral-200">
            {line}
          </li>
        ))}
      </ul>
      <div className="mt-4">
        <AnnoLuceCopyAiButton
          text={prompt}
          className="inline-flex items-center gap-1.5 text-sm text-neutral-700 underline underline-offset-2 hover:text-foreground dark:text-neutral-300"
        />
      </div>
    </section>
  );
}
