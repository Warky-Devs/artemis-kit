/**
 * SQL fragment helpers for places that can only accept a raw SQL string.
 *
 * Parameterised queries remain the first choice; use these only when a value
 * cannot be bound as a parameter.
 *
 * Assumes standard SQL / PostgreSQL with `standard_conforming_strings = on`
 * (backslash is a plain character in string literals). No `E'...'` strings
 * are ever emitted. NUL bytes are rejected because they cannot be represented.
 */

const assertNoNul = (value: string, what: string): void => {
  if (value.includes("\0")) {
    throw new Error(`${what} must not contain NUL bytes`);
  }
};

/** Single-quoted SQL string literal with `'` doubled. */
export const sqlString = (value: string): string => {
  assertNoNul(value, "SQL string");
  return `'${value.replace(/'/g, "''")}'`;
};

/** Escapes `\`, `%` and `_` for use inside a LIKE pattern (escape char `\`). */
export const likeEscape = (value: string): string =>
  value.replace(/[\\%_]/g, "\\$&");

/** Double-quoted SQL identifier with `"` doubled. Rejects empty/NUL names. */
export const sqlIdent = (name: string): string => {
  if (typeof name !== "string" || name.length === 0) {
    throw new Error("SQL identifier must not be empty");
  }
  assertNoNul(name, "SQL identifier");
  return `"${name.replace(/"/g, '""')}"`;
};

/**
 * Normalises a filter value into a list: arrays as-is (items stringified),
 * comma-separated text split, trimmed, empties dropped. null/undefined -> [].
 */
export const splitFilterValues = (raw: unknown): string[] => {
  if (raw === null || raw === undefined) return [];
  if (Array.isArray(raw)) return raw.map((v) => String(v));
  return String(raw)
    .split(",")
    .map((v) => v.trim())
    .filter((v) => v !== "");
};
