export function AnnoLuceOwnerSettings({ lines }: { lines: string[] }) {
  return (
    <section className="mt-10">
      <h2 className="text-xl font-medium text-foreground">Aggiornamenti e notifiche</h2>
      <p className="mt-2 text-sm leading-relaxed text-neutral-500 dark:text-neutral-400">
        Ti avvisiamo quando è il momento di aggiornare la stima o cambia qualcosa. Puoi modificarli con il tuo agente
        AI.
      </p>
      <ul className="mt-4 space-y-2">
        {lines.map((line) => (
          <li key={line} className="text-base leading-relaxed text-neutral-800 dark:text-neutral-200">
            {line}
          </li>
        ))}
      </ul>
    </section>
  );
}
