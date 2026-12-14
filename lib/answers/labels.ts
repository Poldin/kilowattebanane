/** Short Italian price label for tables and MCP: "Fisso 36 mesi", "Fisso senza scadenza indicata", "Variabile (PUN + spread)". */
export function priceLabel(o: {
  price_type: "fixed" | "variable";
  band_structure: string | null;
  conditions_duration_months?: number | null;
  conditions_duration_label: string | null;
  price_label?: string;
}): string {
  if (o.price_label) return o.price_label;
  if (o.price_type === "variable") {
    return o.band_structure === "dinamica" ? "Variabile oraria (PUN + spread)" : "Variabile (PUN + spread)";
  }
  const label = o.conditions_duration_label ?? "";
  const months = o.conditions_duration_months ?? (Number(/(\d+) months?/.exec(label)?.[1]) || null);
  if (/PLACET/.test(label)) return "Fisso PLACET 12 mesi";
  if (months && months > 0) return "Fisso " + months + (months === 1 ? " mese" : " mesi");
  if (/no set duration/.test(label)) return "Fisso senza scadenza indicata";
  return "Fisso, durata non indicata";
}
