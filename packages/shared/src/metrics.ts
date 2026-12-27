import { z } from "zod";
import { plannedDateSchema } from "./task";

const count = z.number().int().min(0);

/** Query of `GET /metrics`: only the tasks of one space when given. */
export const metricsQuerySchema = z.object({ space: z.string().uuid().optional() });

/**
 * Everything the Metrics page shows. Days and weeks (Monday to Sunday) are in the user's timezone;
 * archived tasks are counted, deleted ones are not.
 */
export const metricsSchema = z.object({
  /** The last 12 weeks, oldest first; the last one is the current week. */
  weeks: z.array(z.object({ weekStart: plannedDateSchema, closed: count, added: count })),
  /** Tasks closed in those weeks, by the quadrant each is in now. */
  closedByQuadrant: z.object({ do: count, schedule: count, delegate: count, eliminate: count }),
  /** Open tasks with no planned day, and how long ago they were added. */
  backlog: z.object({
    total: count,
    age: z.object({
      /** 0 to 6 days. */
      underOneWeek: count,
      /** 7 to 29 days. */
      oneToFourWeeks: count,
      /** 30 to 90 days. */
      oneToThreeMonths: count,
      /** 91 days or more. */
      overThreeMonths: count,
    }),
  }),
  /**
   * The current week: tasks planned on one of its days, plus those a rollover moved to the backlog
   * during it (planned, never done).
   */
  thisWeek: z.object({ weekStart: plannedDateSchema, planned: count, done: count }),
});
export type Metrics = z.infer<typeof metricsSchema>;
