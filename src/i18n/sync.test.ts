import { describe, it, expect, beforeEach, vi } from "vitest";
import { i18n } from "./index";

beforeEach(() => {
  i18n.setFallback(["en"]);
  i18n.setLocale("en");
});

describe("i18n sync layer", () => {
  it("interpolates params and leaves missing ones intact", () => {
    i18n.registerBundle("en", { "g.hello": "Hello {name}, you have {n} items" });
    expect(i18n.t("g.hello", { name: "Jack", n: 3 })).toBe(
      "Hello Jack, you have 3 items"
    );
    expect(i18n.t("g.hello", { name: "Jack" })).toBe(
      "Hello Jack, you have {n} items"
    );
    expect(i18n.t("g.hello")).toBe("Hello {name}, you have {n} items");
    expect(i18n.t("g.hello", { name: 0, n: "" })).toBe("Hello 0, you have  items");
  });

  it("falls back: locale -> parent tag -> fallback chain -> default text -> key", () => {
    i18n.registerBundle("en", { a: "en-a", b: "en-b", c: "en-c" });
    i18n.registerBundle("fr", { a: "fr-a", b: "fr-b" });
    i18n.registerBundle("fr-CA", { a: "fr-CA-a" });
    i18n.setLocale("fr_ca");
    expect(i18n.getLocale()).toBe("fr-CA");
    expect(i18n.t("a")).toBe("fr-CA-a");
    expect(i18n.t("b")).toBe("fr-b");
    expect(i18n.t("c")).toBe("en-c");
    expect(i18n.t("zzz", undefined, "Default {x}")).toBe("Default {x}");
    expect(i18n.t("zzz", { x: 1 }, "Default {x}")).toBe("Default 1");
    expect(i18n.t("zzz")).toBe("zzz");
  });

  it("honours a custom fallback chain", () => {
    i18n.registerBundle("de", { only: "de-only" });
    i18n.setFallback(["de", "en"]);
    i18n.setLocale("fr");
    expect(i18n.t("only")).toBe("de-only");
  });

  it("normalises locale tags in registerBundle", () => {
    i18n.registerBundle("PT_br", { nm: "ola" });
    i18n.setLocale("pt-BR");
    expect(i18n.t("nm")).toBe("ola");
  });

  it("ignores older bundle versions", () => {
    i18n.registerBundle("it", { k: "new" }, 2);
    i18n.registerBundle("it", { k: "old" }, 1);
    i18n.setLocale("it");
    expect(i18n.t("k")).toBe("new");
  });

  it("selects plural categories for en", () => {
    i18n.registerBundle("en", {
      "p.items.one": "{count} item",
      "p.items.other": "{count} items",
    });
    expect(i18n.t("p.items", { count: 1 })).toBe("1 item");
    expect(i18n.t("p.items", { count: 5 })).toBe("5 items");
    expect(i18n.t("p.items", { count: 0 })).toBe("0 items");
  });

  it("selects plural categories for ru", () => {
    i18n.registerBundle("ru", {
      "f.one": "{count} файл",
      "f.few": "{count} файла",
      "f.many": "{count} файлов",
      "f.other": "{count} файла!",
    });
    i18n.setLocale("ru");
    expect(i18n.t("f", { count: 1 })).toBe("1 файл");
    expect(i18n.t("f", { count: 3 })).toBe("3 файла");
    expect(i18n.t("f", { count: 5 })).toBe("5 файлов");
    expect(i18n.t("f", { count: 21 })).toBe("21 файл");
  });

  it("selects plural categories for ar", () => {
    i18n.registerBundle("ar", {
      "m.zero": "zero",
      "m.one": "one",
      "m.two": "two",
      "m.few": "few",
      "m.many": "many",
      "m.other": "other",
    });
    i18n.setLocale("ar");
    const got = [0, 1, 2, 3, 11, 100].map((count) => i18n.t("m", { count }));
    expect(got).toEqual(["zero", "one", "two", "few", "many", "other"]);
  });

  it("uses plain key when no plural variants exist and falls to .other", () => {
    i18n.registerBundle("en", { plain: "just {count}", "o.other": "many {count}" });
    expect(i18n.t("plain", { count: 2 })).toBe("just 2");
    expect(i18n.t("o", { count: 1 })).toBe("many 1");
  });

  it("notifies on locale change and unsubscribes", () => {
    const cb = vi.fn();
    const off = i18n.onLocaleChange(cb);
    i18n.setLocale("es");
    i18n.setLocale("es");
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledWith("es");
    off();
    i18n.setLocale("nl");
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("lists keys and missing keys", () => {
    i18n.registerBundle("en", { b: "1", a: "2", c: "3" });
    i18n.registerBundle("sv", { a: "x" });
    expect(i18n.keys("en")).toEqual(expect.arrayContaining(["a", "b", "c"]));
    expect(i18n.keys("sv")).toEqual(["a"]);
    expect(i18n.keys("xx")).toEqual([]);
    expect(i18n.missingKeys("sv")).toEqual(
      expect.arrayContaining(["b", "c"])
    );
    expect(i18n.missingKeys("sv")).not.toContain("a");
    i18n.setLocale("sv");
    expect(i18n.keys()).toEqual(["a"]);
  });
});
