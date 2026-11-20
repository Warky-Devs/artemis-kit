/**
 * Composable validators.
 *
 * A `Validator<T>` returns `null` when the value is valid, otherwise a stable
 * error code (e.g. `"email.invalid"`) that apps can map to localised text.
 * Format validators reject non-strings; use `optional()` to allow empty values.
 */

export type Validator<T = unknown> = (value: T) => string | null;

const isEmpty = (v: unknown): boolean =>
  v === null ||
  v === undefined ||
  (typeof v === "string" && v.trim() === "") ||
  (Array.isArray(v) && v.length === 0);

// ---- Combinators ----------------------------------------------------------

/** First failing validator's code, or null if all pass. */
export const all =
  <T>(...validators: Validator<T>[]): Validator<T> =>
  (value) => {
    for (const v of validators) {
      const err = v(value);
      if (err) return err;
    }
    return null;
  };

/** Passes if any validator passes; otherwise returns the first validator's code. */
export const any =
  <T>(...validators: Validator<T>[]): Validator<T> =>
  (value) => {
    let first: string | null = null;
    for (const v of validators) {
      const err = v(value);
      if (!err) return null;
      first ??= err;
    }
    return first;
  };

/** Skips the validator when the value is empty (null, undefined, blank, []). */
export const optional =
  <T>(validator: Validator<T>): Validator<T> =>
  (value) =>
    isEmpty(value) ? null : validator(value);

/** Replaces the error code of a validator. */
export const withCode =
  <T>(code: string, validator: Validator<T>): Validator<T> =>
  (value) =>
    validator(value) ? code : null;

// ---- Basic validators -----------------------------------------------------

export const required: Validator = (value) => (isEmpty(value) ? "required" : null);

export const minLength =
  (n: number): Validator<string> =>
  (value) =>
    typeof value === "string" && value.length >= n ? null : "minLength";

export const maxLength =
  (n: number): Validator<string> =>
  (value) =>
    typeof value === "string" && value.length <= n ? null : "maxLength";

export const matches =
  (pattern: RegExp, code = "pattern"): Validator<string> =>
  (value) => {
    if (typeof value !== "string") return code;
    pattern.lastIndex = 0;
    return pattern.test(value) ? null : code;
  };

export const oneOf =
  <T>(allowed: readonly T[]): Validator<T> =>
  (value) =>
    allowed.includes(value) ? null : "oneOf";

export const range =
  (min: number, max: number): Validator<number> =>
  (value) =>
    typeof value === "number" && value >= min && value <= max ? null : "range";

// ---- Email ----------------------------------------------------------------

const EMAIL =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

/**
 * Pragmatic email check (ASCII only; IDN / quoted local parts are rejected):
 * length limits, no leading/trailing/consecutive dots in the local part,
 * dotted domain whose last label is not purely numeric.
 */
export const isEmail: Validator = (value) => {
  if (typeof value !== "string" || value.length > 254) return "email.invalid";
  if (!EMAIL.test(value)) return "email.invalid";
  const at = value.lastIndexOf("@");
  const local = value.slice(0, at);
  const tld = value.slice(value.lastIndexOf(".") + 1);
  if (local.length > 64 || local.startsWith(".") || local.endsWith(".") || local.includes("..")) {
    return "email.invalid";
  }
  if (/^\d+$/.test(tld)) return "email.invalid";
  return null;
};

// ---- URL ------------------------------------------------------------------

/** Absolute URL with an allowed protocol (default http/https) and a host. */
export const isUrl =
  (options: { protocols?: string[] } = {}): Validator =>
  (value) => {
    if (typeof value !== "string" || value !== value.trim() || value === "") return "url.invalid";
    const protocols = (options.protocols ?? ["http", "https"]).map((p) => p.replace(/:$/, "").toLowerCase());
    try {
      const u = new URL(value);
      const scheme = u.protocol.slice(0, -1);
      if (!["mailto", "tel"].includes(scheme) && !/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
        return "url.invalid";
      }
      if (!protocols.includes(u.protocol.slice(0, -1))) return "url.invalid";
      if (!u.hostname && !["mailto", "tel", "file"].includes(u.protocol.slice(0, -1))) return "url.invalid";
      return null;
    } catch {
      return "url.invalid";
    }
  };

// ---- Phone ----------------------------------------------------------------

const E164 = /^\+[1-9]\d{7,14}$/;

/**
 * Normalises a phone number to E.164, or returns null. Spaces, dashes, dots
 * and parentheses are ignored. `+...` / `00...` numbers must be valid E.164
 * (8-15 digits). With `defaultRegion: "ZA"`, national numbers (`0821234567`)
 * become `+27821234567`.
 */
export const normalizePhone = (
  value: string,
  options: { defaultRegion?: "ZA" } = {}
): string | null => {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!/^\+?[\d\s\-().]+$/.test(raw)) return null;
  let digits = raw.replace(/[^\d+]/g, "");
  if (digits.includes("+", 1)) return null;

  if (digits.startsWith("00")) digits = `+${digits.slice(2)}`;
  else if (!digits.startsWith("+") && options.defaultRegion === "ZA") {
    if (!/^0\d{9}$/.test(digits)) return null;
    digits = `+27${digits.slice(1)}`;
  }
  if (!E164.test(digits)) return null;
  // South African numbers are always +27 followed by exactly 9 digits (first 1-8).
  if (digits.startsWith("+27") && !/^\+27[1-8]\d{8}$/.test(digits)) return null;
  return digits;
};

/** Valid phone number (see `normalizePhone`). */
export const isPhone =
  (options: { defaultRegion?: "ZA" } = {}): Validator =>
  (value) =>
    typeof value === "string" && normalizePhone(value, options) ? null : "phone.invalid";

// ---- South African ID -----------------------------------------------------

/** Luhn checksum over a digit string. */
export const luhn = (digits: string): boolean => {
  if (!/^\d+$/.test(digits)) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
};

export interface ZaIdInfo {
  /** Local-calendar birth date; century inferred (latest one not in the future) */
  birthDate: Date;
  gender: "female" | "male";
  citizen: boolean;
}

const validDay = (y: number, m: number, d: number): boolean => {
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
};

/**
 * Parses a 13-digit South African ID: YYMMDD SSSS C A Z (SSSS >= 5000 male;
 * C 0 = citizen, 1 = resident; Z = Luhn check digit). Returns null if invalid.
 * Spaces are ignored. The century is the latest one not in the future.
 */
export const parseZaId = (value: string, now: Date = new Date()): ZaIdInfo | null => {
  if (typeof value !== "string") return null;
  const id = value.replace(/\s/g, "");
  if (!/^\d{13}$/.test(id) || !luhn(id)) return null;
  const yy = Number(id.slice(0, 2));
  const mm = Number(id.slice(2, 4));
  const dd = Number(id.slice(4, 6));
  const citizenDigit = id[10];
  if (citizenDigit !== "0" && citizenDigit !== "1") return null;

  let year = Math.floor(now.getFullYear() / 100) * 100 + yy;
  if (new Date(year, mm - 1, dd) > now) year -= 100;
  if (!validDay(year, mm, dd)) return null;
  const birthDate = new Date(year, mm - 1, dd);

  return {
    birthDate,
    gender: Number(id.slice(6, 10)) >= 5000 ? "male" : "female",
    citizen: citizenDigit === "0",
  };
};

/** Valid South African ID number (format, birth date and Luhn check digit). */
export const isZaId: Validator = (value) =>
  typeof value === "string" && parseZaId(value) ? null : "zaId.invalid";

// ---- Objects --------------------------------------------------------------

export type Schema<T> = { [K in keyof T]?: Validator<T[K]> };

/**
 * Validates an object against a schema of per-field validators. Returns a map
 * of field -> error code, or null when everything is valid.
 */
export const validateObject = <T extends Record<string, unknown>>(
  value: T,
  schema: Schema<T>
): Partial<Record<keyof T, string>> | null => {
  const errors: Partial<Record<keyof T, string>> = {};
  for (const key of Object.keys(schema) as (keyof T)[]) {
    const err = schema[key]?.(value[key]);
    if (err) errors[key] = err;
  }
  return Object.keys(errors).length ? errors : null;
};
