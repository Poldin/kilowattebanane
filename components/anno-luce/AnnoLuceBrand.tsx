export function AnnoLuceBrand({
  className = "",
  children,
  lockup = false,
}: {
  className?: string;
  children?: string;
  lockup?: boolean;
}) {
  const wordmarkClass =
    `font-[family-name:var(--font-bungee)] font-normal uppercase tracking-normal ${className}`.trim();

  if (lockup) {
    return (
      <span className={`inline-flex max-w-full flex-col items-start ${className}`.trim()}>
        <span className="font-[family-name:var(--font-bungee)] text-[1em] font-normal uppercase leading-none tracking-normal">
          STIMA LUCE
        </span>
        <span className="mt-1.5 font-sans text-[0.28em] font-medium normal-case leading-tight tracking-normal text-neutral-600 sm:mt-2 dark:text-neutral-400">
          by Kilowatt e Banane
        </span>
      </span>
    );
  }

  return <span className={wordmarkClass}>{children ?? "STIMA LUCE"}</span>;
}
