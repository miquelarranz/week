/** Week derivation on real dates (`YYYY-MM-DD`). Pure: the caller passes the clock. */
export const DEFAULT_TIMEZONE = "Europe/Madrid";

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

/** Parses a calendar date to a UTC midnight timestamp. Calendar maths in UTC has no DST. */
function parse(date: string): number {
  const match = DATE_RE.exec(date);
  const ms = match
    ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : Number.NaN;
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== date) {
    throw new Error(`not a real calendar date: ${date}`);
  }
  return ms;
}

/** The calendar day it is right now in `timeZone`. */
export function todayIn(now: Date, timeZone: string = DEFAULT_TIMEZONE): string {
  // The en-CA locale formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function addDays(date: string, days: number): string {
  return new Date(parse(date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** The seven days, Monday to Sunday, of the week that contains `date`. */
export function weekOf(date: string): string[] {
  const dayOfWeek = new Date(parse(date)).getUTCDay(); // 0 = Sunday
  const monday = addDays(date, -((dayOfWeek + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/** True when `date` is strictly before `today`. ISO dates compare as strings. */
export function isPastDate(date: string, today: string): boolean {
  return date < today;
}

/** The Monday of the week that contains `date`: the first day of the week. */
export function weekStartOf(date: string): string {
  return weekOf(date)[0] as string;
}
