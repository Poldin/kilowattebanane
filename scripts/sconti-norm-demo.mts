/**
 * Before/after of the discount normalization on the offer found in the 13/12/2026 audit
 * (000535ESVFL01XXCHRISTMASFLEXEEV1, "Sconto Promozionale"). Run: node scripts/sconti-norm-demo.mts
 * Old text rules read "120,00 €/anno" from the description; the normalized row says 36 €/anno for 6 months = 18 €.
 */
import assert from "node:assert/strict";
import { year1ScontoEur, type ScontoInput } from "../lib/offerte/sconto.ts";

const raw: ScontoInput = {
  nome: "Sconto Promozionale",
  descrizione:
    "sconto applicato nei primi 6 mesi di fornitura sul corrispettivo di commercializzazione, che sara' ridotto da 120,00 €/anno a 84,00 €/anno, per uno sconto",
  valore: "36",
  unita_misura: "01",
  tipologia_prezzo: "01",
  validita: "02",
  condizione_applicazione: "00",
  descrizione_condizione: null,
  iva_sconto: "02",
};
const normalized: ScontoInput = {
  ...raw,
  norm: { importo: 36, unita: "eur_anno", mesi: [1, 2, 3, 4, 5, 6], liquido: true, condizioni: [], affidabilita: "media" },
};
const profile = { consumoKwh: 2700, potenzaKw: 3 };
const before = year1ScontoEur([raw], profile);
const after = year1ScontoEur([normalized], profile);
console.log("prima (regole testuali):", before.eur.toFixed(2), "€ stima:", before.stima);
console.log("dopo (normalizzato):   ", after.eur.toFixed(2), "€ stima:", after.stima);
assert.equal(Math.round(after.eur * 100) / 100, 18);
assert.equal(after.stima, false);
assert.equal(before.stima, true);

const excluded = year1ScontoEur(
  [{ ...raw, norm: { importo: 5, unita: "percentuale", mesi: [1], liquido: false, motivo_esclusione: "sconto percentuale" } }],
  profile,
);
assert.equal(excluded.eur, 0);
console.log("ok");
