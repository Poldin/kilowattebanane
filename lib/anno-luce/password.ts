/** Minimum length the redesigned signup and reset forms enforce. */
export const ANNO_LUCE_PASSWORD_MIN_LENGTH = 8;

/** GoTrue rejects passwords longer than 72 bytes (bcrypt). */
export const ANNO_LUCE_PASSWORD_MAX_LENGTH = 72;

/**
 * Character classes from Supabase Auth's strongest password-requirements option
 * (`lower_upper_letters_digits_symbols`). Matching is exact, as in GoTrue's
 * `strings.ContainsAny`: only a-z, A-Z, 0-9, and this symbol set count.
 *
 * Symbols: `!@#$%^&*()_+-=[]{};':"|<>?,./`~`
 * Colon is included; GoTrue stores it escaped as `\:` in the config string.
 */
export const SUPABASE_PASSWORD_LOWERCASE = "abcdefghijklmnopqrstuvwxyz";
export const SUPABASE_PASSWORD_UPPERCASE = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
export const SUPABASE_PASSWORD_DIGITS = "0123456789";
export const SUPABASE_PASSWORD_SYMBOLS = "!@#$%^&*()_+-=[]{};':\"|<>?,./`~";

export type PasswordRequirementId = "length" | "lowercase" | "uppercase" | "digit" | "symbol";

export type PasswordRequirement = {
  id: PasswordRequirementId;
  label: string;
  met: boolean;
};

function containsAny(password: string, charset: string) {
  for (const char of password) {
    if (charset.includes(char)) return true;
  }
  return false;
}

export function passwordRequirements(password: string): PasswordRequirement[] {
  return [
    {
      id: "length",
      label: "Almeno 8 caratteri",
      met: [...password].length >= ANNO_LUCE_PASSWORD_MIN_LENGTH,
    },
    {
      id: "lowercase",
      label: "Una lettera minuscola",
      met: containsAny(password, SUPABASE_PASSWORD_LOWERCASE),
    },
    {
      id: "uppercase",
      label: "Una lettera maiuscola",
      met: containsAny(password, SUPABASE_PASSWORD_UPPERCASE),
    },
    {
      id: "digit",
      label: "Un numero",
      met: containsAny(password, SUPABASE_PASSWORD_DIGITS),
    },
    {
      id: "symbol",
      label: "Un simbolo",
      met: containsAny(password, SUPABASE_PASSWORD_SYMBOLS),
    },
  ];
}

export function passwordMeetsRequirements(password: string) {
  if ([...password].length > ANNO_LUCE_PASSWORD_MAX_LENGTH) return false;
  return passwordRequirements(password).every((rule) => rule.met);
}
