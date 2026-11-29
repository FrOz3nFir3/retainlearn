// The small words every screen writes the same way (P2-18): counts, shares, days and dates, and places in a table.

// A count with its noun: "1 card", "3 cards", "1,204 flashcards". many: a plural that isn't one + "s".
export const plural = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

// A share as a whole percentage: 0.873 → "87%".
export const pct = (x: number): string => `${Math.round(x * 100)}%`;

// A moment's date in words: "November 29, 2026".
export const fullDate = (iso: string): string => new Date(iso).toLocaleDateString("en", { day: "numeric", month: "long", year: "numeric" });

// The player's day ("2026-11-24") in words, as it is where they are: the date alone, so no time zone can shift it.
export const dayName = (day: string): string => new Intl.DateTimeFormat("en", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));

// A place: 1st, 2nd, 3rd, 4th, 11th, 21st…
const PLACE = new Intl.PluralRules("en", { type: "ordinal" });
const SUFFIX: Partial<Record<Intl.LDMLPluralRule, string>> = { one: "st", two: "nd", few: "rd" };
export const ordinal = (n: number): string => `${n}${SUFFIX[PLACE.select(n)] ?? "th"}`;
