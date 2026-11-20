import { describe, it, expect } from "vitest";
import {
  all, any, optional, withCode, required, minLength, maxLength, matches, oneOf, range,
  isEmail, isUrl, isPhone, normalizePhone, isZaId, parseZaId, luhn, validateObject,
} from "./index";

describe("combinators", () => {
  it("all returns the first error", () => {
    const v = all<string>(required, minLength(3), maxLength(5));
    expect(v("")).toBe("required");
    expect(v("ab")).toBe("minLength");
    expect(v("abcdef")).toBe("maxLength");
    expect(v("abcd")).toBeNull();
  });
  it("any passes if one passes, else first code", () => {
    const v = any<string>(isEmail, isUrl());
    expect(v("a@b.co")).toBeNull();
    expect(v("https://x.io")).toBeNull();
    expect(v("nope")).toBe("email.invalid");
  });
  it("optional skips empties only", () => {
    const v = optional(isEmail);
    for (const e of [undefined, null, "", "   ", []]) expect(v(e as never)).toBeNull();
    expect(v("bad")).toBe("email.invalid");
  });
  it("withCode replaces the code", () => {
    expect(withCode("mine", isEmail)("x")).toBe("mine");
    expect(withCode("mine", isEmail)("a@b.co")).toBeNull();
  });
});

describe("basic validators", () => {
  it("required", () => {
    for (const e of [undefined, null, "", "  ", []]) expect(required(e)).toBe("required");
    for (const ok of [0, false, "x", [1]]) expect(required(ok)).toBeNull();
  });
  it("length, matches, oneOf, range", () => {
    expect(minLength(2)("a")).toBe("minLength");
    expect(minLength(2)(5 as never)).toBe("minLength");
    expect(maxLength(2)("abc")).toBe("maxLength");
    const re = /^a/g;
    expect(matches(re)("abc")).toBeNull();
    expect(matches(re)("abc")).toBeNull(); // global regex lastIndex reset
    expect(matches(/^a/, "bad")("b")).toBe("bad");
    expect(oneOf(["a", "b"])("c")).toBe("oneOf");
    expect(oneOf(["a", "b"])("a")).toBeNull();
    expect(range(1, 5)(5)).toBeNull();
    expect(range(1, 5)(6)).toBe("range");
    expect(range(1, 5)("3" as never)).toBe("range");
  });
});

describe("isEmail", () => {
  it.each(["a@b.co", "first.last+tag@sub.example.com", "x_y@a-b.io", "A@B.COM", "o'brien@example.ie"])(
    "accepts %s",
    (e) => expect(isEmail(e)).toBeNull()
  );
  it.each([
    "", "plain", "@b.co", "a@", "a@b", "a@b.", "a@.co", "a..b@c.co", ".a@b.co", "a.@b.co",
    "a b@c.co", "a@b..co", "a@-b.co", "a@b-.co", "a@b.123", "a@@b.co", "a@b c.co",
    "a".repeat(65) + "@b.co", "a@" + "b".repeat(64) + ".co", "a@b.co" + "x".repeat(260),
  ])("rejects %s", (e) => expect(isEmail(e)).toBe("email.invalid"));
  it("rejects non-strings", () => {
    expect(isEmail(null)).toBe("email.invalid");
    expect(isEmail(5)).toBe("email.invalid");
  });
});

describe("isUrl", () => {
  it("accepts http(s) by default", () => {
    for (const u of ["https://example.com", "http://localhost:3000/a?b=1#c", "https://a.b/c d".replace(" ", "%20")])
      expect(isUrl()(u)).toBeNull();
  });
  it("rejects bad or disallowed urls", () => {
    for (const u of ["", " https://a.b", "example.com", "ftp://a.b", "javascript:alert(1)", "https://", "//a.b", "http:/a"])
      expect(isUrl()(u), u).toBe("url.invalid");
    expect(isUrl()(5)).toBe("url.invalid");
  });
  it("supports custom protocols", () => {
    expect(isUrl({ protocols: ["ftp", "https:"] })("ftp://a.b/file")).toBeNull();
    expect(isUrl({ protocols: ["ftp"] })("https://a.b")).toBe("url.invalid");
    expect(isUrl({ protocols: ["mailto"] })("mailto:a@b.co")).toBeNull();
  });
});

describe("phone", () => {
  it("normalises E.164 and formatting", () => {
    expect(normalizePhone("+27 82 123 4567")).toBe("+27821234567");
    expect(normalizePhone("+1 (415) 555-2671")).toBe("+14155552671");
    expect(normalizePhone("0044 20 7946 0958")).toBe("+442079460958");
    expect(normalizePhone("+44.20.7946.0958")).toBe("+442079460958");
  });
  it("ZA national format needs defaultRegion", () => {
    expect(normalizePhone("082 123 4567")).toBeNull();
    expect(normalizePhone("082 123 4567", { defaultRegion: "ZA" })).toBe("+27821234567");
    expect(normalizePhone("011 123 4567", { defaultRegion: "ZA" })).toBe("+27111234567");
    expect(normalizePhone("0821234", { defaultRegion: "ZA" })).toBeNull();
    expect(normalizePhone("+270821234567")).toBeNull();
    expect(normalizePhone("+27921234567")).toBeNull(); // first digit 9 invalid
    expect(normalizePhone("+2782123456")).toBeNull(); // too short for ZA
  });
  it("rejects garbage", () => {
    for (const p of ["", "abc", "+", "+0123456789", "+1234567", "+1234567890123456", "12+345678901", "+1 555 abc 1234", "++27821234567"])
      expect(normalizePhone(p), p).toBeNull();
    expect(normalizePhone(5 as never)).toBeNull();
  });
  it("isPhone returns codes", () => {
    expect(isPhone()("+27821234567")).toBeNull();
    expect(isPhone()("x")).toBe("phone.invalid");
    expect(isPhone({ defaultRegion: "ZA" })("0821234567")).toBeNull();
    expect(isPhone()(1 as never)).toBe("phone.invalid");
  });
});

describe("ZA ID", () => {
  // Constructs a valid ID: YYMMDD SSSS C 8 + Luhn
  const make = (body12: string): string => {
    for (let d = 0; d < 10; d++) if (luhn(body12 + d)) return body12 + d;
    throw new Error("unreachable");
  };
  const now = new Date(2026, 5, 1);

  it("luhn", () => {
    expect(luhn("4539578763621486")).toBe(true);
    expect(luhn("4539578763621487")).toBe(false);
    expect(luhn("12a")).toBe(false);
  });

  it("parses a valid ID", () => {
    const id = make("800101500908"); // 1980-01-01, male, citizen
    const info = parseZaId(id, now)!;
    expect(info.gender).toBe("male");
    expect(info.citizen).toBe(true);
    expect(info.birthDate).toEqual(new Date(1980, 0, 1));
    expect(isZaId(id)).toBeNull();
    expect(parseZaId(id.replace(/^(\d{6})(\d{7})$/, "$1 $2"), now)).not.toBeNull();
  });

  it("female, resident and 2000s century inference", () => {
    const f = parseZaId(make("050229000118"), now)!; // 29 Feb 2005? invalid, 2005 not leap
    expect(f).toBeNull();
    const g = parseZaId(make("040229000118"), now)!; // 2004 leap
    expect(g.gender).toBe("female");
    expect(g.citizen).toBe(false);
    expect(g.birthDate).toEqual(new Date(2004, 1, 29));
  });

  it("year in the future maps to the previous century", () => {
    expect(parseZaId(make("300101500908"), now)!.birthDate.getFullYear()).toBe(1930);
    expect(parseZaId(make("260101500908"), now)!.birthDate.getFullYear()).toBe(2026);
    expect(parseZaId(make("260701500908"), now)!.birthDate.getFullYear()).toBe(1926);
  });

  it("rejects bad length, check digit, date, citizenship digit", () => {
    const id = make("800101500908");
    expect(isZaId(id.slice(0, 12))).toBe("zaId.invalid");
    expect(isZaId(id + "0")).toBe("zaId.invalid");
    const bad = id.slice(0, 12) + ((Number(id[12]) + 1) % 10);
    expect(isZaId(bad)).toBe("zaId.invalid");
    expect(isZaId(make("801301500908"))).toBe("zaId.invalid"); // month 13
    expect(isZaId(make("800230500908"))).toBe("zaId.invalid"); // 30 Feb
    expect(isZaId(make("800101500928"))).toBe("zaId.invalid"); // citizenship digit 2
    expect(isZaId("abcdefghijklm")).toBe("zaId.invalid");
    expect(isZaId(8001015009087 as never)).toBe("zaId.invalid");
  });
});

describe("validateObject", () => {
  it("collects errors per field or returns null", () => {
    const schema = {
      email: all<string>(required, isEmail),
      phone: optional(isPhone({ defaultRegion: "ZA" })),
    };
    expect(validateObject({ email: "a@b.co", phone: "" }, schema)).toBeNull();
    expect(validateObject({ email: "", phone: "12" }, schema)).toEqual({
      email: "required",
      phone: "phone.invalid",
    });
  });
});
