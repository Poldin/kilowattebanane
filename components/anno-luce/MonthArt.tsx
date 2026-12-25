const SKY: Record<number, string> = {
  1: "#D9E4EE",
  2: "#E4E0EA",
  3: "#E7F0D8",
  4: "#F3E6F0",
  5: "#DDEED8",
  6: "#F7E7B0",
  7: "#F6D98A",
  8: "#F0D7A2",
  9: "#E8D3B0",
  10: "#E8C9A0",
  11: "#D5D0C8",
  12: "#D4DCE6",
};

function Scene({ month }: { month: number }) {
  if (month === 1) {
    return (
      <>
        <circle cx="78" cy="22" r="8" fill="#F4F1EA" />
        <path d="M8 62 L28 38 L46 62 Z" fill="#9AABBA" />
        <path d="M34 62 L58 32 L86 62 Z" fill="#7F93A6" />
        <path d="M0 62 H96 V80 H0 Z" fill="#EEF3F7" />
        <circle cx="18" cy="18" r="1.4" fill="#fff" />
        <circle cx="40" cy="12" r="1.2" fill="#fff" />
        <circle cx="62" cy="20" r="1.3" fill="#fff" />
      </>
    );
  }
  if (month === 2) {
    return (
      <>
        <circle cx="70" cy="24" r="10" fill="#F3E6C8" />
        <path d="M0 58 Q24 46 48 58 T96 56 V80 H0 Z" fill="#C9C2D4" />
        <path d="M20 58 V40" stroke="#6B6258" strokeWidth="2" />
        <path d="M20 44 Q28 40 32 46" stroke="#6B6258" strokeWidth="1.5" fill="none" />
        <path d="M0 66 H96 V80 H0 Z" fill="#EFEAF3" />
      </>
    );
  }
  if (month === 3) {
    return (
      <>
        <circle cx="74" cy="20" r="9" fill="#F5D547" />
        <path d="M0 60 Q30 48 60 60 T96 58 V80 H0 Z" fill="#B7D39A" />
        <path d="M22 62 V42" stroke="#6A7A4A" strokeWidth="2" />
        <circle cx="22" cy="38" r="5" fill="#E7B7C8" />
        <circle cx="30" cy="42" r="3.5" fill="#F0C9D4" />
      </>
    );
  }
  if (month === 4) {
    return (
      <>
        <circle cx="20" cy="20" r="8" fill="#F5D547" />
        <path d="M0 58 Q32 44 64 58 T96 54 V80 H0 Z" fill="#9FCB86" />
        <circle cx="58" cy="40" r="7" fill="#F2B6C8" />
        <circle cx="68" cy="36" r="5" fill="#F7D0DC" />
        <path d="M62 46 V62" stroke="#6A7A4A" strokeWidth="2" />
      </>
    );
  }
  if (month === 5) {
    return (
      <>
        <circle cx="76" cy="18" r="10" fill="#F5D547" />
        <path d="M0 56 Q28 40 56 56 T96 52 V80 H0 Z" fill="#7FBF6A" />
        <path d="M0 66 Q40 58 96 66 V80 H0 Z" fill="#5EA354" />
        <circle cx="30" cy="48" r="3" fill="#F2E27A" />
        <circle cx="42" cy="52" r="2.5" fill="#F4E9A0" />
      </>
    );
  }
  if (month === 6) {
    return (
      <>
        <circle cx="48" cy="22" r="14" fill="#F5D547" />
        <path d="M0 60 H96 V80 H0 Z" fill="#E2C56A" />
        <path d="M0 60 Q24 50 48 60 T96 58" fill="#C9D97A" />
        <path d="M18 60 V46" stroke="#8A7A32" strokeWidth="1.5" />
        <path d="M30 60 V44" stroke="#8A7A32" strokeWidth="1.5" />
        <path d="M42 60 V47" stroke="#8A7A32" strokeWidth="1.5" />
      </>
    );
  }
  if (month === 7) {
    return (
      <>
        <circle cx="72" cy="20" r="13" fill="#F0B429" />
        <path d="M0 58 Q30 50 60 60 T96 56 V80 H0 Z" fill="#E0B85A" />
        <path d="M12 70 Q28 62 44 70" stroke="#C4923A" strokeWidth="2" fill="none" />
        <path d="M52 68 Q70 60 88 68" stroke="#C4923A" strokeWidth="2" fill="none" />
      </>
    );
  }
  if (month === 8) {
    return (
      <>
        <circle cx="24" cy="22" r="11" fill="#E8A317" />
        <path d="M0 56 H96 V80 H0 Z" fill="#D7B06A" />
        <path d="M60 56 L72 34 L84 56 Z" fill="#C4A15A" />
        <rect x="68" y="48" width="8" height="8" fill="#8C6A32" />
      </>
    );
  }
  if (month === 9) {
    return (
      <>
        <circle cx="70" cy="20" r="9" fill="#E8B84A" />
        <path d="M0 58 Q32 46 64 58 T96 54 V80 H0 Z" fill="#C9A36A" />
        <circle cx="28" cy="50" r="6" fill="#C45C3E" />
        <circle cx="38" cy="54" r="5" fill="#D4784A" />
        <path d="M32 44 Q36 38 40 44" stroke="#6A7A4A" fill="none" />
      </>
    );
  }
  if (month === 10) {
    return (
      <>
        <circle cx="22" cy="20" r="8" fill="#E0A14A" />
        <path d="M0 60 Q30 48 60 60 T96 56 V80 H0 Z" fill="#C4844A" />
        <path d="M48 60 V36" stroke="#6B4A2A" strokeWidth="2" />
        <circle cx="42" cy="34" r="7" fill="#C45C3E" />
        <circle cx="54" cy="32" r="6" fill="#D4784A" />
        <circle cx="36" cy="40" r="5" fill="#E0A14A" />
      </>
    );
  }
  if (month === 11) {
    return (
      <>
        <ellipse cx="30" cy="24" rx="16" ry="7" fill="#EEEAE4" />
        <ellipse cx="58" cy="20" rx="18" ry="8" fill="#E4DFD8" />
        <path d="M0 58 Q28 50 56 58 T96 56 V80 H0 Z" fill="#A39A8C" />
        <path d="M18 58 V42" stroke="#5C564C" strokeWidth="2" />
        <path d="M18 46 Q10 42 8 50" stroke="#5C564C" strokeWidth="1.5" fill="none" />
      </>
    );
  }
  return (
    <>
      <circle cx="74" cy="20" r="8" fill="#F4F1EA" />
      <path d="M10 62 L30 40 L50 62 Z" fill="#8A9AAB" />
      <path d="M40 62 L64 34 L90 62 Z" fill="#6F8294" />
      <path d="M0 62 H96 V80 H0 Z" fill="#E8EEF3" />
      <path d="M22 62 V48" stroke="#4E5A46" strokeWidth="2" />
      <path d="M16 52 L22 40 L28 52 Z" fill="#3F5A45" />
    </>
  );
}

export function MonthArt({ month, label }: { month: number; label: string }) {
  const sky = SKY[month] ?? "#EEEAE4";
  return (
    <svg viewBox="0 0 96 80" role="img" aria-label={label} className="block h-20 w-full sm:h-28">
      <rect width="96" height="80" fill={sky} />
      <Scene month={month} />
    </svg>
  );
}
