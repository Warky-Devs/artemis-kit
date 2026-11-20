import { describe, it, expect } from "vitest";
import { sqlString, likeEscape, sqlIdent, splitFilterValues } from "./sql";

describe("sqlString", () => {
  it("quotes and doubles single quotes", () => {
    expect(sqlString("abc")).toBe("'abc'");
    expect(sqlString("it's")).toBe("'it''s'");
    expect(sqlString("''")).toBe("''''''");
  });
  it("leaves backslashes, unicode and empty alone", () => {
    expect(sqlString("a\\b")).toBe("'a\\b'");
    expect(sqlString("héllo 日本")).toBe("'héllo 日本'");
    expect(sqlString("")).toBe("''");
  });
  it("rejects NUL", () => {
    expect(() => sqlString("a\0b")).toThrow();
  });
  it("never leaves an unescaped single quote (fuzz)", () => {
    const alphabet = ["'", "\\", "a", "%", "_", '"', " ", "é", ";", "-"];
    let seed = 12345;
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff);
    for (let i = 0; i < 2000; i++) {
      const len = rnd() % 12;
      let s = "";
      for (let j = 0; j < len; j++) s += alphabet[rnd() % alphabet.length];
      const out = sqlString(s);
      const inner = out.slice(1, -1);
      expect(out.startsWith("'") && out.endsWith("'")).toBe(true);
      // every quote in the body must come in an even run
      for (const run of inner.match(/'+/g) ?? []) {
        expect(run.length % 2).toBe(0);
      }
      expect(inner.replace(/''/g, "")).not.toContain("'");
      expect(inner.replace(/''/g, "'")).toBe(s);
    }
  });
});

describe("likeEscape", () => {
  it("escapes backslash, percent and underscore", () => {
    expect(likeEscape("50%_off\\")).toBe("50\\%\\_off\\\\");
  });
  it("leaves other text", () => {
    expect(likeEscape("plain é")).toBe("plain é");
    expect(likeEscape("")).toBe("");
  });
});

describe("sqlIdent", () => {
  it("quotes and doubles double quotes", () => {
    expect(sqlIdent("user")).toBe('"user"');
    expect(sqlIdent('we"ird')).toBe('"we""ird"');
  });
  it("rejects empty and NUL", () => {
    expect(() => sqlIdent("")).toThrow();
    expect(() => sqlIdent("a\0")).toThrow();
  });
});

describe("splitFilterValues", () => {
  it("passes arrays through", () => {
    expect(splitFilterValues(["a", "b c"])).toEqual(["a", "b c"]);
  });
  it("splits and trims CSV, dropping empties", () => {
    expect(splitFilterValues(" a, b ,, c ,")).toEqual(["a", "b", "c"]);
  });
  it("handles null, undefined, whitespace", () => {
    expect(splitFilterValues(null)).toEqual([]);
    expect(splitFilterValues(undefined)).toEqual([]);
    expect(splitFilterValues("   ")).toEqual([]);
    expect(splitFilterValues("")).toEqual([]);
  });
  it("stringifies scalars", () => {
    expect(splitFilterValues(5)).toEqual(["5"]);
  });
});
