import { describe, it, expect, afterEach } from "vitest";
import {
  buildRrule,
  parseRrule,
  defaultRecurrence,
  weekdayOrdinal,
  describeRrule,
  registerRecurrenceMessages,
  type RecurrenceForm,
  type Freq,
  type EndMode,
} from "./index";
import { setDefaultLocale } from "../strings/defaultLocale";

const start = new Date(2024, 0, 15); // Monday 15 Jan 2024 (3rd Monday)
const form = (o: Partial<RecurrenceForm>): RecurrenceForm => ({ ...defaultRecurrence(), ...o });

describe("buildRrule output rules", () => {
  it("returns null for NONE", () => {
    expect(buildRrule(defaultRecurrence(), start)).toBeNull();
  });
  it("omits INTERVAL when 1 and includes it otherwise", () => {
    expect(buildRrule(form({ freq: "DAILY" }), start)).toBe("FREQ=DAILY");
    expect(buildRrule(form({ freq: "DAILY", interval: 3 }), start)).toBe("FREQ=DAILY;INTERVAL=3");
  });
  it("WEEKLY always emits BYDAY, defaulting to start day, Monday-first", () => {
    expect(buildRrule(form({ freq: "WEEKLY" }), start)).toBe("FREQ=WEEKLY;BYDAY=MO");
    expect(buildRrule(form({ freq: "WEEKLY", weekdays: [0, 5, 1] }), start)).toBe(
      "FREQ=WEEKLY;BYDAY=MO,FR,SU"
    );
  });
  it("MONTHLY weekday emits ordinal BYDAY", () => {
    expect(buildRrule(form({ freq: "MONTHLY", monthly: "weekday" }), start)).toBe(
      "FREQ=MONTHLY;BYDAY=3MO"
    );
    expect(buildRrule(form({ freq: "MONTHLY", monthly: "weekday" }), new Date(2024, 0, 29))).toBe(
      "FREQ=MONTHLY;BYDAY=-1MO"
    );
    expect(buildRrule(form({ freq: "MONTHLY" }), start)).toBe("FREQ=MONTHLY");
  });
  it("emits COUNT and UNTIL as YYYYMMDD", () => {
    expect(buildRrule(form({ freq: "YEARLY", end: "count", count: 5 }), start)).toBe(
      "FREQ=YEARLY;COUNT=5"
    );
    expect(buildRrule(form({ freq: "YEARLY", end: "until", until: "2026-03-09" }), start)).toBe(
      "FREQ=YEARLY;UNTIL=20260309"
    );
  });
});

describe("buildRrule validation", () => {
  const bad: [string, Partial<RecurrenceForm>][] = [
    ["interval 0", { interval: 0 }],
    ["interval 10000", { interval: 10000 }],
    ["interval 1.5", { interval: 1.5 }],
    ["interval NaN", { interval: NaN }],
    ["count 0", { end: "count", count: 0 }],
    ["count 100000", { end: "count", count: 100000 }],
    ["count 2.5", { end: "count", count: 2.5 }],
    ["missing until", { end: "until", until: "" }],
    ["bad until format", { end: "until", until: "03/09/2026" }],
    ["impossible until", { end: "until", until: "2024-02-30" }],
    ["bad weekday", { freq: "WEEKLY", weekdays: [7] }],
  ];
  it.each(bad)("throws on %s", (_n, o) => {
    expect(() => buildRrule(form({ freq: "WEEKLY", ...o }), start)).toThrow();
  });
  it("accepts boundaries", () => {
    expect(() => buildRrule(form({ freq: "DAILY", interval: 9999, end: "count", count: 99999 }), start)).not.toThrow();
  });
});

describe("round trip parse(build(x))", () => {
  const freqs: Freq[] = ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"];
  const ends: EndMode[] = ["never", "count", "until"];
  for (const freq of freqs)
    for (const end of ends)
      for (const interval of [1, 4])
        it(`${freq} ${end} interval ${interval}`, () => {
          const extra: Partial<RecurrenceForm> =
            freq === "WEEKLY" ? { weekdays: [1, 3, 0] } : {};
          for (const monthly of freq === "MONTHLY" ? (["day", "weekday"] as const) : (["day"] as const)) {
            const f = form({ freq, end, interval, count: 7, until: end === "until" ? "2027-12-31" : "", monthly, ...extra });
            const rule = buildRrule(f, start)!;
            const expected = { ...f, weekdays: freq === "WEEKLY" ? [1, 3, 0] : [] };
            const parsed = parseRrule(rule);
            if (end !== "count") expected.count = 10;
            if (end !== "until") expected.until = "";
            expect(parsed).toEqual(expected);
            expect(parseRrule(`RRULE:${rule}`)).toEqual(parsed);
          }
        });
});

describe("parseRrule tolerance", () => {
  it("falls back to non-recurring for unknown shapes", () => {
    for (const r of [
      "", "garbage", "FREQ=HOURLY", "FREQ=MONTHLY;BYSETPOS=-1;BYDAY=MO,TU",
      "FREQ=YEARLY;BYMONTH=3", "FREQ=DAILY;INTERVAL=0", "FREQ=DAILY;COUNT=2;UNTIL=20260101",
      "FREQ=WEEKLY;BYDAY=2MO", "FREQ=DAILY;BYDAY=MO", "FREQ=MONTHLY;BYDAY=MO", "FREQ=DAILY;UNTIL=20260230",
      "FREQ=DAILY;FREQ=WEEKLY",
    ])
      expect(parseRrule(r), r).toEqual(defaultRecurrence());
  });
  it("parses UNTIL with time and lowercase prefix", () => {
    const f = parseRrule("rrule:FREQ=DAILY;UNTIL=20260101T000000Z");
    expect(f.end).toBe("until");
    expect(f.until).toBe("2026-01-01");
  });
  it("parses BYMONTHDAY as day mode", () => {
    expect(parseRrule("FREQ=MONTHLY;BYMONTHDAY=15").monthly).toBe("day");
  });
});

describe("weekdayOrdinal", () => {
  it("counts the Nth weekday", () => {
    expect(weekdayOrdinal(new Date(2024, 0, 1))).toBe(1);
    expect(weekdayOrdinal(new Date(2024, 0, 8))).toBe(2);
    expect(weekdayOrdinal(new Date(2024, 0, 15))).toBe(3);
    expect(weekdayOrdinal(new Date(2024, 0, 22))).toBe(4);
  });
  it("detects last weekday at month ends", () => {
    expect(weekdayOrdinal(new Date(2024, 0, 25))).toBe(-1); // 31-day month
    expect(weekdayOrdinal(new Date(2024, 0, 31))).toBe(-1);
    expect(weekdayOrdinal(new Date(2024, 3, 24))).toBe(-1); // 30-day month
    expect(weekdayOrdinal(new Date(2024, 3, 23))).toBe(4);
  });
  it("handles February and leap years", () => {
    expect(weekdayOrdinal(new Date(2023, 1, 21))).toBe(3); // 28-day Feb
    expect(weekdayOrdinal(new Date(2023, 1, 22))).toBe(-1);
    expect(weekdayOrdinal(new Date(2023, 1, 28))).toBe(-1);
    expect(weekdayOrdinal(new Date(2024, 1, 22))).toBe(4); // leap Feb, 29 days
    expect(weekdayOrdinal(new Date(2024, 1, 23))).toBe(-1);
    expect(weekdayOrdinal(new Date(2024, 1, 29))).toBe(-1);
  });
});

describe("describeRrule", () => {
  afterEach(() => setDefaultLocale("en"));
  it("describes in English", () => {
    expect(describeRrule("", { locale: "en" })).toBe("Does not repeat");
    expect(describeRrule("FREQ=DAILY", { locale: "en" })).toBe("Every day");
    expect(describeRrule("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,FR", { locale: "en" })).toBe(
      "Every 2 weeks on Monday and Friday"
    );
    expect(describeRrule("FREQ=MONTHLY;BYDAY=-1FR;COUNT=1", { locale: "en" })).toBe(
      "Every month on the last Friday, 1 time"
    );
    expect(describeRrule("FREQ=YEARLY;COUNT=3", { locale: "en-US" })).toBe("Every year, 3 times");
    expect(describeRrule("FREQ=DAILY;UNTIL=20261231", { locale: "en-US" })).toBe(
      "Every day, until Dec 31, 2026"
    );
    expect(describeRrule("FREQ=WEEKLY;BYDAY=MO,WE,FR", { locale: "en" })).toBe(
      "Every week on Monday, Wednesday, and Friday"
    );
  });
  it("describes in Afrikaans", () => {
    expect(describeRrule("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,FR", { locale: "af-ZA" })).toBe(
      "Elke 2 weke op Maandag en Vrydag"
    );
    expect(describeRrule("FREQ=MONTHLY;BYDAY=2TU", { locale: "af" })).toBe(
      "Elke maand op die tweede Dinsdag"
    );
    expect(describeRrule("", { locale: "af" })).toBe("Herhaal nie");
  });
  it("uses the default locale and falls back to English for unknown languages", () => {
    setDefaultLocale("af");
    expect(describeRrule("FREQ=DAILY")).toBe("Elke dag");
    expect(describeRrule("FREQ=DAILY", { locale: "ja" })).toBe("Every day");
  });
  it("supports registered languages", () => {
    registerRecurrenceMessages("de", {
      none: "Keine Wiederholung",
      every: {
        DAILY: { single: "Jeden Tag", other: "Alle {n} Tage" },
        WEEKLY: { single: "Jede Woche", other: "Alle {n} Wochen" },
        MONTHLY: { single: "Jeden Monat", other: "Alle {n} Monate" },
        YEARLY: { single: "Jedes Jahr", other: "Alle {n} Jahre" },
      },
      onDays: "am {days}",
      onNth: "am {ordinal} {weekday}",
      ordinals: { "1": "ersten", "2": "zweiten", "3": "dritten", "4": "vierten", "-1": "letzten" },
      until: "bis {date}",
      count: { other: "{n}-mal" },
      join: "{head}, {tail}",
    });
    expect(describeRrule("FREQ=DAILY;INTERVAL=3", { locale: "de-DE" })).toBe("Alle 3 Tage");
    expect(describeRrule("FREQ=WEEKLY;BYDAY=MO,FR", { locale: "de" })).toBe(
      "Jede Woche am Montag und Freitag"
    );
  });
});
