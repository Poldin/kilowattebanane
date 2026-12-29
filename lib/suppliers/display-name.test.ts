import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  LANDING_SUPPLIER_NAME_MAX,
  cleanSupplierDisplayName,
  landingSupplierDisplayName,
  pickLandingSupplierNames,
} from "./display-name.ts";

describe("cleanSupplierDisplayName", () => {
  it("strips common Italian legal-form suffixes without renaming the brand", () => {
    assert.equal(cleanSupplierDisplayName("Pulsee S.r.l."), "Pulsee");
    assert.equal(cleanSupplierDisplayName("Enel Energia S.p.A"), "Enel Energia");
    assert.equal(cleanSupplierDisplayName("Duferco Energia Spa"), "Duferco Energia");
    assert.equal(cleanSupplierDisplayName("SOCIETA ELETTRICA SRL"), "SOCIETA ELETTRICA");
    assert.equal(cleanSupplierDisplayName("Consorzio per le Risorse Energetiche S.C.p.A."), "Consorzio per le Risorse Energetiche");
    assert.equal(cleanSupplierDisplayName("Energia Corrente S.r.l. Unipersonale"), "Energia Corrente");
    assert.equal(cleanSupplierDisplayName("ENERGY LIGHT S.p.A. Società Benefit"), "ENERGY LIGHT");
    assert.equal(cleanSupplierDisplayName("START SRL - SB UNIPERSONALE"), "START");
    assert.equal(cleanSupplierDisplayName("ègreen società a responsabilità limitata"), "ègreen");
    assert.equal(cleanSupplierDisplayName("AZIENDA ENERGIA E GAS SOCIETA' COOPERATIVA"), "AZIENDA ENERGIA E GAS");
    assert.equal(cleanSupplierDisplayName("Iren Mercato S.p.A."), "Iren Mercato");
    assert.equal(cleanSupplierDisplayName("ATTIVA PIU' SRL"), "ATTIVA PIU'");
  });

  it("leaves names that have no legal suffix unchanged", () => {
    assert.equal(cleanSupplierDisplayName("Sunrise Energia"), "Sunrise Energia");
    assert.equal(cleanSupplierDisplayName("  A2A Energia  "), "A2A Energia");
  });
});

describe("landingSupplierDisplayName", () => {
  it("prefers nome_commerciale when present", () => {
    assert.equal(
      landingSupplierDisplayName({
        nome_commerciale: "Pulsee",
        ragione_sociale: "Pulsee S.r.l.",
      }),
      "Pulsee",
    );
  });

  it("skips names that stay too long after cleanup", () => {
    const longName = "A".repeat(LANDING_SUPPLIER_NAME_MAX + 1);
    assert.equal(
      landingSupplierDisplayName({
        nome_commerciale: null,
        ragione_sociale: `${longName} S.r.l.`,
      }),
      null,
    );
  });
});

describe("pickLandingSupplierNames", () => {
  it("keeps order, drops duplicates and overlong names, and stops at 30", () => {
    const rows = [
      { nome_commerciale: null, ragione_sociale: "Pulsee S.r.l." },
      { nome_commerciale: null, ragione_sociale: "PULSEE SPA" },
      { nome_commerciale: null, ragione_sociale: "Consorzio per le Risorse Energetiche S.C.p.A." },
      ...Array.from({ length: 40 }, (_, index) => ({
        nome_commerciale: null,
        ragione_sociale: `Fornitore ${index + 1} S.r.l.`,
      })),
    ];
    const names = pickLandingSupplierNames(rows);
    assert.equal(names[0], "Pulsee");
    assert.equal(names.includes("Consorzio per le Risorse Energetiche"), false);
    assert.equal(names.length, 30);
    assert.equal(new Set(names.map((name) => name.toLocaleLowerCase("it"))).size, 30);
  });
});
