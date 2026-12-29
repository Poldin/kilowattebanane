export function AnnoLuceBrand({
  className = "",
  children = "ANNO LUCE",
}: {
  className?: string;
  children?: string;
}) {
  return (
    <span
      className={`font-[family-name:var(--font-bungee)] font-normal uppercase tracking-normal ${className}`.trim()}
    >
      {children}
    </span>
  );
}
