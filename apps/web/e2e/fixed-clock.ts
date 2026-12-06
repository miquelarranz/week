import type { Page } from "@playwright/test";

/**
 * The instant every date-dependent e2e spec runs at: Wednesday 2 December 2026, noon in
 * Europe/Madrid. A midweek day, so "tomorrow" is still in the same Monday to Sunday week
 * (Week collapses past days and only shows this week) whatever day CI really runs on.
 */
export const FIXED_NOW = "2026-12-02T11:00:00.000Z";

/** A `YYYY-MM-DD` day `offset` days from the fixed today. */
export function ymd(offset: number) {
  const d = new Date(FIXED_NOW);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

/** Pin `Date` in the page; timers still run. Call before `page.goto`. */
export async function pinClock(page: Page) {
  await page.clock.setFixedTime(new Date(FIXED_NOW));
}
