import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  passwordMeetsRequirements,
  passwordRequirements,
  SUPABASE_PASSWORD_SYMBOLS,
} from "./password";

function unmet(password: string) {
  return passwordRequirements(password)
    .filter((rule) => !rule.met)
    .map((rule) => rule.id);
}

describe("Stima Luce password rules", () => {
  it("accepts a password with length, cases, digit, and a Supabase symbol", () => {
    assert.equal(passwordMeetsRequirements("Banana12!"), true);
    assert.deepEqual(unmet("Banana12!"), []);
  });

  it("requires each Supabase character class", () => {
    assert.deepEqual(unmet("Ban1!"), ["length"]);
    assert.deepEqual(unmet("BANANA12!"), ["lowercase"]);
    assert.deepEqual(unmet("banana12!"), ["uppercase"]);
    assert.deepEqual(unmet("Bananaaa!"), ["digit"]);
    assert.deepEqual(unmet("Banana123"), ["symbol"]);
  });

  it("counts only Supabase symbols, including colon, and ignores spaces", () => {
    assert.equal(SUPABASE_PASSWORD_SYMBOLS.includes(":"), true);
    assert.equal(passwordMeetsRequirements("Banana12:"), true);
    assert.equal(passwordMeetsRequirements("Banana12 "), false);
    assert.equal(passwordMeetsRequirements("Banana12€"), false);
    assert.equal(passwordMeetsRequirements("Banana12\\"), false);
  });

  it("does not treat accented letters as a-z or A-Z", () => {
    assert.deepEqual(unmet("ÀÈÌÒÙ12!"), ["lowercase", "uppercase"]);
    assert.equal(passwordMeetsRequirements("Àbanana12!"), false);
  });

  it("rejects passwords longer than 72 characters", () => {
    const tooLong = `Aa1!${"x".repeat(69)}`;
    assert.equal(tooLong.length, 73);
    assert.equal(passwordMeetsRequirements(tooLong), false);
  });
});
