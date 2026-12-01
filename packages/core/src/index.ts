/** Planned days are real dates (YYYY-MM-DD) in the user's timezone. */
export const DEFAULT_TIMEZONE = "Europe/Madrid";

export function isBacklog(plannedDay: string | null): boolean {
  return plannedDay === null;
}
