/**
 * Shared default-locale state. Used by the locale formatters in `strings`
 * and by the synchronous `i18n` layer, so one `setDefaultLocale` drives both.
 */

type Listener = (locale: string) => void;

let current: string | undefined;
const listeners = new Set<Listener>();

/** Normalises a locale tag: `_` -> `-`, canonical casing (`fr_ca` -> `fr-CA`). */
export const normalizeLocale = (locale: string): string => {
  const tag = String(locale).trim().replace(/_/g, "-");
  try {
    return Intl.getCanonicalLocales(tag)[0] ?? tag;
  } catch {
    throw new RangeError(`Invalid locale: ${locale}`);
  }
};

/** Sets the process-wide default locale. Throws RangeError on invalid tags. */
export const setDefaultLocale = (locale: string): void => {
  const next = normalizeLocale(locale);
  if (next === current) return;
  current = next;
  listeners.forEach((cb) => cb(next));
};

/** Active default locale, or the runtime's locale (falling back to "en") if unset. */
export const getDefaultLocale = (): string => {
  if (current) return current;
  try {
    return new Intl.DateTimeFormat().resolvedOptions().locale || "en";
  } catch {
    return "en";
  }
};

/** Subscribes to default locale changes. Returns an unsubscribe function. */
export const onDefaultLocaleChange = (cb: Listener): (() => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};

/** Resolves an optional locale argument against the default locale. */
export const resolveLocale = (locale?: string | null): string =>
  locale ? locale : getDefaultLocale();
