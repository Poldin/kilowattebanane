/** Longest cleaned name that still fits the landing marquee in Bungee. */
export const LANDING_SUPPLIER_NAME_MAX = 24;
export const LANDING_SUPPLIER_LIMIT = 30;
export const LANDING_SUPPLIER_FETCH = 60;

const LEGAL_SUFFIX =
  /(?:[\s,;:./()-]+)?(?:s\.?\s*c\.?\s*p\.?\s*a\.?|s\.?\s*p\.?\s*a\.?|spa|s\.?\s*r\.?\s*l\.?|srl|unipersonale|societ[aà]\s+benefit|\bsb\b|societ[aà]\s+a\s+responsabilit[aà]\s+limitata|societ[aà]'?\s+cooperativa)\s*\.?$/iu;

/**
 * Display name for a supplier: commercial name when present, otherwise legal name,
 * with trailing legal-form suffixes removed. Does not invent or rewrite the brand.
 */
export function cleanSupplierDisplayName(raw: string) {
  let name = raw.replace(/\s+/g, " ").trim();
  if (!name) return "";
  for (let i = 0; i < 8; i++) {
    const next = name.replace(LEGAL_SUFFIX, "").replace(/[\s,;:./()-]+$/g, "").trim();
    if (next === name) break;
    name = next;
  }
  return name;
}

export function landingSupplierDisplayName(row: {
  nome_commerciale: string | null;
  ragione_sociale: string | null;
}) {
  const raw = row.nome_commerciale?.trim() || row.ragione_sociale?.trim() || "";
  const cleaned = cleanSupplierDisplayName(raw);
  if (!cleaned || cleaned.length > LANDING_SUPPLIER_NAME_MAX) return null;
  return cleaned;
}

export function pickLandingSupplierNames(
  rows: Array<{
    nome_commerciale: string | null;
    ragione_sociale: string | null;
  }>,
) {
  const names: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const name = landingSupplierDisplayName(row);
    if (!name) continue;
    const key = name.toLocaleLowerCase("it");
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(name);
    if (names.length >= LANDING_SUPPLIER_LIMIT) break;
  }
  return names;
}
