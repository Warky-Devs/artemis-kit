import { describe, it, expect, afterEach } from "vitest";
import {
  formatNumber,
  formatCurrency,
  formatDate,
  formatDateTime,
  formatTime,
  formatRelativeTime,
  formatPercent,
  formatUnit,
  formatList,
} from "./locale";
import {
  setDefaultLocale,
  getDefaultLocale,
  onDefaultLocaleChange,
} from "./defaultLocale";

const origTZ = process.env.TZ;
afterEach(() => {
  if (origTZ === undefined) delete process.env.TZ;
  else process.env.TZ = origTZ;
  setDefaultLocale("en-US");
});

describe("default locale", () => {
  it("is used when locale is omitted and normalises tags", () => {
    setDefaultLocale("de_de");
    expect(getDefaultLocale()).toBe("de-DE");
    expect(formatNumber(1234.5)).toBe("1.234,5");
    expect(formatNumber(1234.5, undefined)).toBe("1.234,5");
    expect(formatNumber(1234.5, "en-US")).toBe("1,234.5");
    expect(formatList(["a", "b"])).toBe("a und b");
  });

  it("notifies and unsubscribes", () => {
    const seen: string[] = [];
    const off = onDefaultLocaleChange((l) => seen.push(l));
    setDefaultLocale("fr-FR");
    setDefaultLocale("fr-FR");
    off();
    setDefaultLocale("ja-JP");
    expect(seen).toEqual(["fr-FR"]);
  });

  it("rejects invalid tags", () => {
    expect(() => setDefaultLocale("not a locale!")).toThrow(RangeError);
  });
});

describe("currency across locales", () => {
  it("formats per-currency decimals and negatives", () => {
    expect(formatCurrency(1234.5, "en-US", "USD")).toBe("$1,234.50");
    expect(formatCurrency(-1234.5, "en-US", "USD")).toBe("-$1,234.50");
    expect(formatCurrency(1234.5, "ja-JP", "JPY")).toMatch(/1,235$/);
    expect(formatCurrency(1.5, "en-US", "KWD")).toBe("KWD\u00a01.500");
    expect(formatCurrency(0, "en-US", "USD")).toBe("$0.00");
    expect(formatCurrency(1234.5, "de-DE", "EUR")).toBe("1.234,50\u00a0€");
    expect(formatCurrency(1234.5, "fr-FR", "EUR")).toBe("1 234,50\u00a0€");
    expect(formatCurrency(1234.5, "af-ZA", "ZAR")).toBe("R\u00a01\u00a0234,50");
    expect(formatCurrency(-1234.5, "ar-EG", "EGP")).toContain("١٬٢٣٤٫٥٠");
  });
  it("uses default locale", () => {
    setDefaultLocale("de-DE");
    expect(formatCurrency(5, undefined, "EUR")).toBe("5,00\u00a0€");
  });
});

describe("fallbacks", () => {
  it("returns fallback for invalid values", () => {
    const fb = { fallback: "—" };
    for (const v of [null, undefined, "", NaN] as const) {
      expect(formatNumber(v, "en-US", fb)).toBe("—");
      expect(formatCurrency(v, "en-US", "USD", fb)).toBe("—");
      expect(formatPercent(v, "en-US", 0, fb)).toBe("—");
      expect(formatUnit(v, "kilometer", "en-US", fb)).toBe("—");
      expect(formatRelativeTime(v as number, "day", "en-US", fb)).toBe("—");
    }
    for (const d of [null, undefined, "", "garbage", new Date("x"), "2024-02-30", NaN]) {
      expect(formatDate(d as never, "en-US", fb)).toBe("—");
      expect(formatDateTime(d as never, "en-US", fb)).toBe("—");
      expect(formatTime(d as never, "en-US", fb)).toBe("—");
    }
  });
  it("still formats valid input and zero", () => {
    expect(formatNumber(0, "en-US", { fallback: "—" })).toBe("0");
    expect(formatPercent(0, "en-US", 0, { fallback: "—" })).toBe("0%");
  });
  it("throws RangeError for invalid dates without fallback", () => {
    expect(() => formatDate(new Date("x"), "en-US")).toThrow(RangeError);
    expect(() => formatDate(null, "en-US")).toThrow(RangeError);
  });
});

describe("formatDate input handling", () => {
  it("accepts Date, ISO string and epoch number", () => {
    const d = new Date(Date.UTC(2024, 5, 15, 12));
    const opts = { timeZone: "UTC" };
    expect(formatDate(d, "en-US", opts)).toBe("6/15/2024");
    expect(formatDate(d.toISOString(), "en-US", opts)).toBe("6/15/2024");
    expect(formatDate(d.getTime(), "en-US", opts)).toBe("6/15/2024");
  });

  it.each(["America/Los_Angeles", "Pacific/Auckland", "UTC"])(
    "bare YYYY-MM-DD is a local calendar day in %s",
    (tz) => {
      process.env.TZ = tz;
      expect(formatDate("2024-01-15", "en-US")).toBe("1/15/2024");
      expect(formatDate("2024-12-31", "en-US", { dateStyle: "medium" })).toBe(
        "Dec 31, 2024"
      );
      // timeZone is ignored for a calendar day
      expect(
        formatDate("2024-01-15", "en-US", { timeZone: "Pacific/Kiritimati" })
      ).toBe("1/15/2024");
    }
  );

  it("formats across locales", () => {
    expect(formatDate("2024-03-05", "de-DE")).toBe("5.3.2024");
    expect(formatDate("2024-03-05", "fr-FR")).toBe("05/03/2024");
    expect(formatDate("2024-03-05", "ja-JP")).toBe("2024/3/5");
    expect(formatDate("2024-03-05", "af-ZA")).toMatch(/2024/);
    expect(formatDate("2024-03-05", "ar-EG")).toContain("٢٠٢٤");
  });
});

describe("formatDateTime / formatTime", () => {
  const d = new Date(Date.UTC(2024, 0, 15, 18, 30));
  it("applies defaults and timeZone", () => {
    expect(formatDateTime(d, "en-US", { timeZone: "UTC" })).toMatch(
      /^Jan 15, 2024,? 6:30\sPM$/
    );
    expect(formatDateTime(d, "en-US", { timeZone: "Asia/Tokyo" })).toMatch(
      /^Jan 16, 2024,? 3:30\sAM$/
    );
    expect(formatTime(d, "en-US", { timeZone: "UTC" })).toMatch(/^6:30\sPM$/);
    expect(formatTime(d, "de-DE", { timeZone: "UTC" })).toBe("18:30");
  });
  it("explicit fields replace the defaults (no mixing error)", () => {
    expect(
      formatDateTime(d, "en-US", { timeZone: "UTC", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    ).toBe("18:30");
  });
});
