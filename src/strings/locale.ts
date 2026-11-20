/**
 * Comprehensive localization utilities for handling text, numbers, dates, and currencies
 */
import { resolveLocale } from "./defaultLocale";

/**
 * Locale-aware formatters.
 *
 * `locale` is optional everywhere (pass `undefined`) and falls back to the
 * default set with `setDefaultLocale`. Formatters that take a value accept
 * `{ fallback }`: for `null`, `undefined`, `''`, `NaN` or invalid dates the
 * fallback string is returned. Without a fallback, invalid numbers format as
 * `NaN` and invalid dates throw a `RangeError`.
 */
type Locale = string | null | undefined;
type WithFallback<T> = T & { /** Returned for null/undefined/''/NaN/invalid dates */ fallback?: string };

const fixSpaces = (s: string): string => s.replace(/\u202f/g, " ");

const toNumber = (value: unknown): number => {
  if (value === null || value === undefined || value === "") return NaN;
  return typeof value === "number" ? value : Number(value);
};

/**
 * Formats a number according to locale settings
 */
export const formatNumber = (
  value: number | null | undefined | "",
  locale?: Locale,
  options?: WithFallback<Intl.NumberFormatOptions>
): string => {
  const { fallback, ...opts } = options ?? {};
  const n = toNumber(value);
  if (Number.isNaN(n) && fallback !== undefined) return fallback;
  return fixSpaces(
    new Intl.NumberFormat(resolveLocale(locale), {
      ...opts,
      useGrouping: true,
    }).format(n)
  );
};

/**
 * Formats currency according to locale settings. Fraction digits come from
 * the currency itself via `Intl` (JPY 0, USD 2, KWD 3).
 */
export const formatCurrency = (
  value: number | null | undefined | "",
  locale: Locale,
  currency: string,
  options?: WithFallback<Intl.NumberFormatOptions>
): string => {
  const { fallback, ...opts } = options ?? {};
  const n = toNumber(value);
  if (Number.isNaN(n) && fallback !== undefined) return fallback;
  return fixSpaces(
    new Intl.NumberFormat(resolveLocale(locale), {
      currencyDisplay: "symbol",
      ...opts,
      style: "currency",
      currency,
    }).format(n)
  );
};

const BARE_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Converts Date | string | number to a valid Date or null. A bare
 * `YYYY-MM-DD` string is a local calendar day (not UTC midnight).
 */
const toDate = (value: unknown): { date: Date; bareDay: boolean } | null => {
  if (value === null || value === undefined || value === "") return null;
  let date: Date;
  let bareDay = false;
  if (value instanceof Date) {
    date = value;
  } else if (typeof value === "string") {
    const m = BARE_DAY.exec(value.trim());
    if (m) {
      const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
      date = new Date(y, mo - 1, d);
      if (y < 100) date.setFullYear(y);
      if (
        date.getFullYear() !== y ||
        date.getMonth() !== mo - 1 ||
        date.getDate() !== d
      ) {
        return null;
      }
      bareDay = true;
    } else {
      date = new Date(value);
    }
  } else if (typeof value === "number") {
    date = new Date(value);
  } else {
    return null;
  }
  return Number.isNaN(date.getTime()) ? null : { date, bareDay };
};

const DATE_FIELDS = [
  "dateStyle",
  "timeStyle",
  "weekday",
  "era",
  "year",
  "month",
  "day",
  "dayPeriod",
  "hour",
  "minute",
  "second",
  "fractionalSecondDigits",
  "timeZoneName",
] as const;

const hasFields = (o: Intl.DateTimeFormatOptions): boolean =>
  DATE_FIELDS.some((k) => (o as Record<string, unknown>)[k] !== undefined);

const formatDateWith = (
  value: unknown,
  locale: Locale,
  options: WithFallback<Intl.DateTimeFormatOptions> | undefined,
  defaults: Intl.DateTimeFormatOptions
): string => {
  const { fallback, ...opts } = options ?? {};
  const parsed = toDate(value);
  if (!parsed) {
    if (fallback !== undefined) return fallback;
    throw new RangeError("Invalid date");
  }
  const merged: Intl.DateTimeFormatOptions = hasFields(opts)
    ? opts
    : { ...defaults, ...opts };
  // A bare calendar day has no zone: never shift it with timeZone.
  if (parsed.bareDay) delete merged.timeZone;
  return new Intl.DateTimeFormat(resolveLocale(locale), merged).format(
    parsed.date
  );
};

/**
 * Formats a date according to locale settings. Accepts Date | string | number;
 * bare `YYYY-MM-DD` is a local calendar day (`timeZone` is ignored for it).
 */
export const formatDate = (
  date: Date | string | number | null | undefined,
  locale?: Locale,
  options?: WithFallback<Intl.DateTimeFormatOptions>
): string => formatDateWith(date, locale, options, {});

/**
 * Formats date and time (default `dateStyle: "medium"`, `timeStyle: "short"`).
 * Supports `timeZone`.
 */
export const formatDateTime = (
  date: Date | string | number | null | undefined,
  locale?: Locale,
  options?: WithFallback<Intl.DateTimeFormatOptions>
): string =>
  formatDateWith(date, locale, options, {
    dateStyle: "medium",
    timeStyle: "short",
  });

/**
 * Formats time of day (default `timeStyle: "short"`). Supports `timeZone`.
 */
export const formatTime = (
  date: Date | string | number | null | undefined,
  locale?: Locale,
  options?: WithFallback<Intl.DateTimeFormatOptions>
): string => formatDateWith(date, locale, options, { timeStyle: "short" });

/**
 * Formats relative time (e.g., "2 days ago")
 */
export const formatRelativeTime = (
  value: number | null | undefined,
  unit: Intl.RelativeTimeFormatUnit,
  locale?: Locale,
  options?: { fallback?: string }
): string => {
  const n = toNumber(value);
  if (!Number.isFinite(n) && options?.fallback !== undefined) {
    return options.fallback;
  }
  return new Intl.RelativeTimeFormat(resolveLocale(locale), {
    numeric: "auto",
  }).format(n, unit);
};

/**
 * Handles plural forms based on locale rules
 */
export const getPlural = (
  count: number,
  locale: Locale,
  forms: { [key: string]: string }
): string => {
  const pluralRules = new Intl.PluralRules(resolveLocale(locale));
  const rule = pluralRules.select(count);
  return forms[rule] || forms["other"];
};

/**
 * Formats lists according to locale conventions
 */
export const formatList = (
  items: string[],
  locale?: Locale,
  type: "conjunction" | "disjunction" = "conjunction"
): string => {
  return new Intl.ListFormat(resolveLocale(locale), { type }).format(items);
};

/**
 * Compares strings according to locale rules
 */
export const compareStrings = (
  str1: string,
  str2: string,
  locale?: Locale
): number => {
  return new Intl.Collator(resolveLocale(locale)).compare(str1, str2);
};

/**
 * Formats percentages according to locale
 */
export const formatPercent = (
  value: number | null | undefined | "",
  locale?: Locale,
  decimals: number = 0,
  options?: { fallback?: string }
): string => {
  const n = toNumber(value);
  if (Number.isNaN(n) && options?.fallback !== undefined) {
    return options.fallback;
  }
  return new Intl.NumberFormat(resolveLocale(locale), {
    style: "percent",
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(n);
};

/**
 * Formats units according to locale
 */
export const formatUnit = (
  value: number | null | undefined | "",
  unit: string,
  locale?: Locale,
  options?: { fallback?: string }
): string => {
  const n = toNumber(value);
  if (Number.isNaN(n) && options?.fallback !== undefined) {
    return options.fallback;
  }
  return new Intl.NumberFormat(resolveLocale(locale), {
    style: "unit",
    unit: unit,
  }).format(n);
};

/**
 * Converts number words to digits based on locale
 */
export const parseNumberWords = (
  text: string,
  locale: string
): number | null => {
  const numberWords: { [locale: string]: { [key: string]: number } } = {
    "en-US": {
      zero: 0,
      one: 1,
      two: 2,
      three: 3,
      four: 4,
      five: 5,
      six: 6,
      seven: 7,
      eight: 8,
      nine: 9,
    },
    "af-ZA": {
      nul: 0,
      een: 1,
      twee: 2,
      drie: 3,
      vier: 4,
      vyf: 5,
      ses: 6,
      sewe: 7,
      agt: 8,
      nege: 9,
    },
  };

  const localeWords = numberWords[locale] || numberWords["en-US"];
  const normalizedText = text.toLowerCase().trim();

  for (const [word, number] of Object.entries(localeWords)) {
    if (normalizedText === word) {
      return number;
    }
  }
  return null;
};

/**
 * Handles bi-directional text
 */
export const handleBiDi = (text: string): string => {
  return `\u202A${text}\u202C`;
};
