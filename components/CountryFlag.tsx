type FlagId = "fr" | "ch" | "at" | "si" | "gr" | "me" | "mt";

const FLAG_BY_COUNTRY: Record<string, FlagId> = {
  francia: "fr",
  france: "fr",
  corsica: "fr",
  svizzera: "ch",
  switzerland: "ch",
  suisse: "ch",
  austria: "at",
  österreich: "at",
  osterreich: "at",
  slovenia: "si",
  slovenija: "si",
  grecia: "gr",
  greece: "gr",
  montenegro: "me",
  malta: "mt",
};

function flagIdFor(country: string): FlagId | null {
  return FLAG_BY_COUNTRY[country.trim().toLowerCase()] ?? null;
}

function FlagSvg({ id }: { id: FlagId }) {
  switch (id) {
    case "fr":
      return (
        <>
          <rect width="5.333" height="12" fill="#0055A4" />
          <rect x="5.333" width="5.334" height="12" fill="#FFFFFF" />
          <rect x="10.667" width="5.333" height="12" fill="#EF4135" />
        </>
      );
    case "ch":
      return (
        <>
          <rect width="16" height="12" fill="#D52B1E" />
          <rect x="6.7" y="2.1" width="2.6" height="7.8" fill="#FFFFFF" />
          <rect x="4.1" y="4.7" width="7.8" height="2.6" fill="#FFFFFF" />
        </>
      );
    case "at":
      return (
        <>
          <rect width="16" height="12" fill="#ED2939" />
          <rect y="4" width="16" height="4" fill="#FFFFFF" />
        </>
      );
    case "si":
      return (
        <>
          <rect width="16" height="12" fill="#FFFFFF" />
          <rect y="4" width="16" height="4" fill="#005DA4" />
          <rect y="8" width="16" height="4" fill="#ED1C24" />
          <path
            d="M1.15 0.55h2.7v2.15c0 1.15-1.35 1.85-1.35 1.85S1.15 3.85 1.15 2.7V0.55z"
            fill="#005DA4"
          />
          <path d="M1.45 2.55 2.5 1.35 3.55 2.55v0.7H1.45z" fill="#FFFFFF" />
          <path d="M1.55 3.35h1.9v0.28h-1.9z" fill="#ED1C24" />
        </>
      );
    case "gr":
      return (
        <>
          <rect width="16" height="12" fill="#0D5EAF" />
          <rect y="1.333" width="16" height="1.333" fill="#FFFFFF" />
          <rect y="4" width="16" height="1.333" fill="#FFFFFF" />
          <rect y="6.667" width="16" height="1.333" fill="#FFFFFF" />
          <rect y="9.333" width="16" height="1.333" fill="#FFFFFF" />
          <rect width="6.667" height="6.667" fill="#0D5EAF" />
          <rect x="2.667" width="1.333" height="6.667" fill="#FFFFFF" />
          <rect y="2.667" width="6.667" height="1.333" fill="#FFFFFF" />
        </>
      );
    case "me":
      return (
        <>
          <rect width="16" height="12" fill="#C40308" />
          <rect
            x="0.45"
            y="0.45"
            width="15.1"
            height="11.1"
            fill="none"
            stroke="#D4AF37"
            strokeWidth="0.7"
          />
          <path
            d="M8 3.15c.55 0 .95.28 1.15.7.35-.18.78-.12 1.05.18.22-.42.7-.62 1.15-.48-.12.42-.48.72-.92.78.38.22.58.62.5 1.05-.42-.08-.78-.38-.92-.78-.18.48-.62.82-1.15.88v.55h1.15v.55H8.7v.72H7.3v-.72H6.15v-.55H7.3v-.55c-.53-.06-.97-.4-1.15-.88-.14.4-.5.7-.92.78-.08-.43.12-.83.5-1.05-.44-.06-.8-.36-.92-.78.45-.14.93.06 1.15.48.27-.3.7-.36 1.05-.18.2-.42.6-.7 1.15-.7z"
            fill="#D4AF37"
          />
        </>
      );
    case "mt":
      return (
        <>
          <rect width="8" height="12" fill="#FFFFFF" />
          <rect x="8" width="8" height="12" fill="#CF142B" />
          <path
            d="M1.15 0.85h1.15v1.05H3.35v1.15H2.3V4.1H1.15V3.05H0.1V1.9h1.05V0.85z"
            fill="#9EA2A2"
          />
        </>
      );
  }
}

export function CountryFlag({
  country,
  fallback,
}: {
  country: string;
  fallback?: string;
}) {
  const id = flagIdFor(country) ?? (fallback ? flagIdFor(fallback) : null);
  if (!id) return null;

  return (
    <svg
      width={16}
      height={12}
      viewBox="0 0 16 12"
      className="inline-block h-3 w-4 shrink-0 rounded-[2px] ring-1 ring-black/10"
      aria-hidden="true"
      focusable="false"
    >
      <FlagSvg id={id} />
    </svg>
  );
}
