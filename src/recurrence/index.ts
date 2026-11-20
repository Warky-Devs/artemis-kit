/**
 * RRULE build / parse / describe for recurring-event editors.
 *
 * Supported subset: FREQ (DAILY|WEEKLY|MONTHLY|YEARLY), INTERVAL, BYDAY
 * (weekly list; monthly single `<ordinal><DAY>`), BYMONTHDAY (monthly, single
 * value, parsed as day-of-month mode), COUNT, UNTIL (date part), WKST (ignored).
 * Out of scope: BYSETPOS, BYMONTH, BYWEEKNO, BYYEARDAY, BYHOUR..., RDATE,
 * EXDATE, sub-daily frequencies. `parseRrule` treats such rules as
 * non-recurring (`freq: "NONE"`). All dates use the local calendar.
 */
import { getDefaultLocale } from "../strings/defaultLocale";

export type Freq = "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
export type EndMode = "never" | "count" | "until";

export interface RecurrenceForm {
  freq: Freq | "NONE";
  interval: number;
  /** 0 = Sunday .. 6 = Saturday */
  weekdays: number[];
  monthly: "day" | "weekday";
  end: EndMode;
  count: number;
  /** YYYY-MM-DD */
  until: string;
}

export const defaultRecurrence = (): RecurrenceForm => ({
  freq: "NONE",
  interval: 1,
  weekdays: [],
  monthly: "day",
  end: "never",
  count: 10,
  until: "",
});

const DAY_CODES = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
/** Monday-first ordering of weekday numbers */
const MONDAY_FIRST = [1, 2, 3, 4, 5, 6, 0];
const FREQS: Freq[] = ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"];

const parseDay = (s: string): Date | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(y, mo - 1, d);
  if (y < 100) date.setFullYear(y);
  return date.getFullYear() === y && date.getMonth() === mo - 1 && date.getDate() === d
    ? date
    : null;
};

/** Nth weekday of the month for `start` (1..4), or -1 when it is the last one. */
export const weekdayOrdinal = (start: Date): number => {
  const day = start.getDate();
  const daysInMonth = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
  if (day + 7 > daysInMonth) return -1;
  return Math.ceil(day / 7);
};

/**
 * Builds an RRULE string (no `RRULE:` prefix), or null for `NONE`.
 * Throws on invalid interval (1..9999), count (1..99999) or until date.
 */
export const buildRrule = (form: RecurrenceForm, start: Date): string | null => {
  if (form.freq === "NONE") return null;
  if (!FREQS.includes(form.freq)) throw new Error(`Invalid frequency: ${form.freq}`);
  if (!Number.isInteger(form.interval) || form.interval < 1 || form.interval > 9999) {
    throw new Error("Interval must be an integer between 1 and 9999");
  }
  const parts = [`FREQ=${form.freq}`];
  if (form.interval > 1) parts.push(`INTERVAL=${form.interval}`);

  if (form.freq === "WEEKLY") {
    const chosen = new Set(form.weekdays);
    if (chosen.size === 0) chosen.add(start.getDay());
    for (const d of chosen) {
      if (!Number.isInteger(d) || d < 0 || d > 6) throw new Error(`Invalid weekday: ${d}`);
    }
    parts.push(`BYDAY=${MONDAY_FIRST.filter((d) => chosen.has(d)).map((d) => DAY_CODES[d]).join(",")}`);
  } else if (form.freq === "MONTHLY" && form.monthly === "weekday") {
    parts.push(`BYDAY=${weekdayOrdinal(start)}${DAY_CODES[start.getDay()]}`);
  }

  if (form.end === "count") {
    if (!Number.isInteger(form.count) || form.count < 1 || form.count > 99999) {
      throw new Error("Count must be an integer between 1 and 99999");
    }
    parts.push(`COUNT=${form.count}`);
  } else if (form.end === "until") {
    if (!parseDay(form.until ?? "")) throw new Error("Until must be a valid YYYY-MM-DD date");
    parts.push(`UNTIL=${form.until.replace(/-/g, "")}`);
  }
  return parts.join(";");
};

const SUPPORTED_KEYS = new Set([
  "FREQ", "INTERVAL", "BYDAY", "BYMONTHDAY", "COUNT", "UNTIL", "WKST",
]);

/**
 * Parses an RRULE (optional `RRULE:` prefix). Unknown or unsupported shapes
 * fall back to the default non-recurring form.
 */
export const parseRrule = (rrule: string): RecurrenceForm => {
  const none = defaultRecurrence();
  if (typeof rrule !== "string") return none;
  const body = rrule.trim().replace(/^RRULE:/i, "");
  if (!body) return none;

  const map = new Map<string, string>();
  for (const seg of body.split(";")) {
    const [k, ...rest] = seg.split("=");
    const key = k.trim().toUpperCase();
    const value = rest.join("=").trim().toUpperCase();
    if (!key || !value || !SUPPORTED_KEYS.has(key) || map.has(key)) return none;
    map.set(key, value);
  }

  const freq = map.get("FREQ") as Freq | undefined;
  if (!freq || !FREQS.includes(freq)) return none;
  const form = { ...defaultRecurrence(), freq };

  if (map.has("INTERVAL")) {
    const n = Number(map.get("INTERVAL"));
    if (!/^\d+$/.test(map.get("INTERVAL")!) || n < 1 || n > 9999) return none;
    form.interval = n;
  }

  const byDay = map.get("BYDAY");
  if (byDay) {
    const tokens = byDay.split(",").map((t) => /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.exec(t));
    if (tokens.some((t) => !t)) return none;
    if (freq === "WEEKLY") {
      if (tokens.some((t) => t![1])) return none;
      form.weekdays = [...new Set(tokens.map((t) => DAY_CODES.indexOf(t![2])))].sort(
        (a, b) => MONDAY_FIRST.indexOf(a) - MONDAY_FIRST.indexOf(b)
      );
    } else if (freq === "MONTHLY") {
      if (tokens.length !== 1 || !tokens[0]![1]) return none;
      const ord = Number(tokens[0]![1]);
      if (![1, 2, 3, 4, -1].includes(ord)) return none;
      form.monthly = "weekday";
    } else {
      return none;
    }
  }

  if (map.has("BYMONTHDAY")) {
    if (freq !== "MONTHLY" || byDay || !/^\d{1,2}$/.test(map.get("BYMONTHDAY")!)) return none;
    form.monthly = "day";
  }

  if (map.has("COUNT") && map.has("UNTIL")) return none;
  if (map.has("COUNT")) {
    const raw = map.get("COUNT")!;
    const n = Number(raw);
    if (!/^\d+$/.test(raw) || n < 1 || n > 99999) return none;
    form.end = "count";
    form.count = n;
  }
  if (map.has("UNTIL")) {
    const m = /^(\d{4})(\d{2})(\d{2})(T\d{6}Z?)?$/.exec(map.get("UNTIL")!);
    if (!m) return none;
    const until = `${m[1]}-${m[2]}-${m[3]}`;
    if (!parseDay(until)) return none;
    form.end = "until";
    form.until = until;
  }
  return form;
};

// ---------------------------------------------------------------------------
// Description
// ---------------------------------------------------------------------------

/** Plural-aware template: `single` for 1, else the Intl.PluralRules category, else `other`. */
export interface PluralTemplates {
  single?: string;
  zero?: string;
  one?: string;
  two?: string;
  few?: string;
  many?: string;
  other: string;
}

export interface RecurrenceMessages {
  none: string;
  /** "Every day" / "Every {n} days"; placeholders: {n} */
  every: Record<Freq, PluralTemplates>;
  /** "on {days}"; placeholders: {days} */
  onDays: string;
  /** "on the {ordinal} {weekday}"; placeholders: {ordinal}, {weekday} */
  onNth: string;
  /** keys "1".."4" and "-1" */
  ordinals: Record<string, string>;
  /** "until {date}" */
  until: string;
  /** "{n} time(s)"; placeholders: {n} */
  count: PluralTemplates;
  /** joins the end clause: "{head}, {tail}" */
  join: string;
  /** joins the "on ..." clause to the frequency (default "{head} {tail}") */
  joinOn?: string;
}

const MESSAGES: Record<string, RecurrenceMessages> = {
  en: {
    none: "Does not repeat",
    every: {
      DAILY: { single: "Every day", other: "Every {n} days" },
      WEEKLY: { single: "Every week", other: "Every {n} weeks" },
      MONTHLY: { single: "Every month", other: "Every {n} months" },
      YEARLY: { single: "Every year", other: "Every {n} years" },
    },
    onDays: "on {days}",
    onNth: "on the {ordinal} {weekday}",
    ordinals: { "1": "first", "2": "second", "3": "third", "4": "fourth", "-1": "last" },
    until: "until {date}",
    count: { one: "{n} time", other: "{n} times" },
    join: "{head}, {tail}",
  },
  af: {
    none: "Herhaal nie",
    every: {
      DAILY: { single: "Elke dag", other: "Elke {n} dae" },
      WEEKLY: { single: "Elke week", other: "Elke {n} weke" },
      MONTHLY: { single: "Elke maand", other: "Elke {n} maande" },
      YEARLY: { single: "Elke jaar", other: "Elke {n} jaar" },
    },
    onDays: "op {days}",
    onNth: "op die {ordinal} {weekday}",
    ordinals: { "1": "eerste", "2": "tweede", "3": "derde", "4": "vierde", "-1": "laaste" },
    until: "tot {date}",
    count: { one: "{n} keer", other: "{n} keer" },
    join: "{head}, {tail}",
  },
};

/** Registers or replaces the message table for a language (e.g. "de"). */
export const registerRecurrenceMessages = (
  language: string,
  messages: RecurrenceMessages
): void => {
  MESSAGES[language.toLowerCase().split(/[-_]/)[0]] = messages;
};

const fill = (tpl: string, vars: Record<string, string>): string =>
  tpl.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? vars[k] : m));

const pick = (t: PluralTemplates, n: number, locale: string): string => {
  if (n === 1 && t.single) return t.single;
  const cat = new Intl.PluralRules(locale).select(n) as keyof PluralTemplates;
  return t[cat] ?? t.other;
};

const weekdayName = (day: number, locale: string): string =>
  new Intl.DateTimeFormat(locale, { weekday: "long" }).format(new Date(2024, 0, 7 + day));

/**
 * Human-readable description of an RRULE. Weekday names, dates, numbers and
 * lists come from `Intl`; sentence templates come from a per-language message
 * table (built in: en, af; add more with `registerRecurrenceMessages`).
 * Defaults to the shared default locale.
 */
export const describeRrule = (
  rrule: string,
  { locale }: { locale?: string } = {}
): string => {
  const loc = locale || getDefaultLocale();
  const msgs = MESSAGES[loc.toLowerCase().split(/[-_]/)[0]] ?? MESSAGES.en;
  const form = parseRrule(rrule);
  if (form.freq === "NONE") return msgs.none;

  const nf = new Intl.NumberFormat(loc);
  let head = fill(pick(msgs.every[form.freq], form.interval, loc), { n: nf.format(form.interval) });
  const joinOn = (tail: string) => fill(msgs.joinOn ?? "{head} {tail}", { head, tail });

  if (form.freq === "WEEKLY" && form.weekdays.length > 0) {
    const names = form.weekdays.map((d) => weekdayName(d, loc));
    head = joinOn(fill(msgs.onDays, { days: new Intl.ListFormat(loc, { type: "conjunction" }).format(names) }));
  } else if (form.freq === "MONTHLY" && form.monthly === "weekday") {
    const m = /(-?\d+)(SU|MO|TU|WE|TH|FR|SA)/.exec(rrule.toUpperCase());
    if (m) {
      head = joinOn(
        fill(msgs.onNth, {
          ordinal: msgs.ordinals[m[1]] ?? m[1],
          weekday: weekdayName(DAY_CODES.indexOf(m[2]), loc),
        })
      );
    }
  }

  if (form.end === "count") {
    head = fill(msgs.join, { head, tail: fill(pick(msgs.count, form.count, loc), { n: nf.format(form.count) }) });
  } else if (form.end === "until") {
    const d = parseDay(form.until)!;
    head = fill(msgs.join, { head, tail: fill(msgs.until, { date: new Intl.DateTimeFormat(loc, { dateStyle: "medium" }).format(d) }) });
  }

  return head;
};

// ---------------------------------------------------------------------------
// Expansion
// ---------------------------------------------------------------------------

export interface ExpandOptions {
  /** Inclusive lower bound (default: `start`) */
  from?: Date;
  /** Inclusive upper bound (default: none; bounded by COUNT/UNTIL/limit) */
  to?: Date;
  /** Maximum occurrences returned (default 100) */
  limit?: number;
}

/** Hard cap on iterated periods so malformed ranges can never loop forever. */
const MAX_PERIODS = 100000;

const withTime = (start: Date, y: number, m: number, d: number): Date =>
  new Date(y, m, d, start.getHours(), start.getMinutes(), start.getSeconds(), start.getMilliseconds());

/** Date of the Nth (1..4) or last (-1) `weekday` in a month, or null. */
const nthWeekday = (y: number, m: number, weekday: number, ord: number): number | null => {
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  if (ord === -1) {
    const lastDow = new Date(y, m, daysInMonth).getDay();
    return daysInMonth - ((lastDow - weekday + 7) % 7);
  }
  const firstDow = new Date(y, m, 1).getDay();
  const day = 1 + ((weekday - firstDow + 7) % 7) + (ord - 1) * 7;
  return day <= daysInMonth ? day : null;
};

/**
 * Expands an RRULE into occurrence dates (local calendar, time of `start`
 * preserved). `start` is the first occurrence when it matches the rule.
 * COUNT is counted from `start`, not from `from`. UNTIL is inclusive for the
 * whole day. Impossible dates (31st in short months, 29 Feb in non-leap
 * years) are skipped as in RFC 5545. Non-recurring rules return `[start]`.
 */
export const expandRrule = (
  rrule: string,
  start: Date,
  { from, to, limit = 100 }: ExpandOptions = {}
): Date[] => {
  if (!(start instanceof Date) || Number.isNaN(start.getTime())) {
    throw new Error("start must be a valid Date");
  }
  const form = parseRrule(rrule);
  const lower = from ?? start;
  const out: Date[] = [];
  const maxCount = form.end === "count" ? form.count : Infinity;
  const untilEnd =
    form.end === "until"
      ? (() => {
          const u = parseDay(form.until)!;
          return new Date(u.getFullYear(), u.getMonth(), u.getDate(), 23, 59, 59, 999);
        })()
      : null;

  let produced = 0;
  let done = false;
  /** Returns false once iteration must stop. */
  const emit = (d: Date): boolean => {
    if (d < start) return true;
    if (untilEnd && d > untilEnd) return (done = true), false;
    if (to && d > to) return (done = true), false;
    produced++;
    if (d >= lower) out.push(d);
    if (produced >= maxCount || out.length >= limit) return (done = true), false;
    return true;
  };

  if (form.freq === "NONE") {
    emit(start);
    return out;
  }
  if (limit <= 0) return out;

  const upper = rrule.toUpperCase();
  const byDay = /BYDAY=(-?\d+)(SU|MO|TU|WE|TH|FR|SA)/.exec(upper);
  const byMonthDay = /BYMONTHDAY=(\d{1,2})/.exec(upper);
  const y0 = start.getFullYear();
  const m0 = start.getMonth();

  for (let k = 0; k < MAX_PERIODS && !done; k++) {
    const step = k * form.interval;
    const days: Date[] = [];
    switch (form.freq) {
      case "DAILY":
        days.push(withTime(start, y0, m0, start.getDate() + step));
        break;
      case "WEEKLY": {
        const weekdays = form.weekdays.length ? form.weekdays : [start.getDay()];
        const mondayOffset = (start.getDay() + 6) % 7;
        for (const wd of MONDAY_FIRST.filter((d) => weekdays.includes(d))) {
          const offset = (wd + 6) % 7;
          days.push(withTime(start, y0, m0, start.getDate() - mondayOffset + step * 7 + offset));
        }
        break;
      }
      case "MONTHLY": {
        const y = y0 + Math.floor((m0 + step) / 12);
        const m = (m0 + step) % 12;
        let day: number | null;
        if (form.monthly === "weekday") {
          day = byDay
            ? nthWeekday(y, m, DAY_CODES.indexOf(byDay[2]), Number(byDay[1]))
            : null;
        } else {
          day = byMonthDay ? Number(byMonthDay[1]) : start.getDate();
          if (day > new Date(y, m + 1, 0).getDate()) day = null;
        }
        if (day !== null) days.push(withTime(start, y, m, day));
        break;
      }
      case "YEARLY": {
        const y = y0 + step;
        const d = withTime(start, y, m0, start.getDate());
        if (d.getMonth() === m0) days.push(d);
        break;
      }
    }
    for (const d of days) if (!emit(d)) break;
  }
  return out;
};
