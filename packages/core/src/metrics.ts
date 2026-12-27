/** The numbers of the Metrics page. Pure: the caller passes the tasks and the clock. */
import { addDays, todayIn, weekStartOf } from "./week";

export const METRICS_WEEKS = 12;

type Quadrant = "do" | "schedule" | "delegate" | "eliminate";

export interface MetricsTask {
  id: string;
  quadrant: Quadrant;
  status: "todo" | "in_progress" | "done";
  plannedDate: string | null;
  /** When the task was added (ISO timestamp). */
  createdAt: string;
  /** When the task last became done; null while it is not done. */
  completedAt: string | null;
}

export interface MetricsInput {
  /** The tasks to count, archived ones included. */
  tasks: MetricsTask[];
  /** Rollovers, at least those of the current week. */
  rolledOver: { taskId: string; at: string }[];
  now: Date;
  timeZone: string;
}

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

export function weeklyMetrics({ tasks, rolledOver, now, timeZone }: MetricsInput) {
  const today = todayIn(now, timeZone);
  const thisWeek = weekStartOf(today);
  const dayOf = (timestamp: string) => todayIn(new Date(timestamp), timeZone);

  const weeks = Array.from({ length: METRICS_WEEKS }, (_, i) => ({
    weekStart: addDays(thisWeek, 7 * (i - METRICS_WEEKS + 1)),
    closed: 0,
    added: 0,
  }));
  const byStart = new Map(weeks.map((w) => [w.weekStart, w]));
  const weekOfTimestamp = (timestamp: string) => byStart.get(weekStartOf(dayOf(timestamp)));

  const closedByQuadrant: Record<Quadrant, number> = {
    do: 0,
    schedule: 0,
    delegate: 0,
    eliminate: 0,
  };
  const age = { underOneWeek: 0, oneToFourWeeks: 0, oneToThreeMonths: 0, overThreeMonths: 0 };
  let backlog = 0;
  let planned = 0;
  let done = 0;
  const rolled = new Set(rolledOver.filter((r) => dayOf(r.at) >= thisWeek).map((r) => r.taskId));
  const weekEnd = addDays(thisWeek, 6);

  for (const task of tasks) {
    const added = weekOfTimestamp(task.createdAt);
    if (added) added.added++;

    if (task.status === "done" && task.completedAt) {
      const closed = weekOfTimestamp(task.completedAt);
      if (closed) {
        closed.closed++;
        closedByQuadrant[task.quadrant]++;
      }
    }

    if (task.plannedDate === null && task.status !== "done") {
      backlog++;
      const days = daysBetween(dayOf(task.createdAt), today);
      if (days < 7) age.underOneWeek++;
      else if (days < 30) age.oneToFourWeeks++;
      else if (days <= 90) age.oneToThreeMonths++;
      else age.overThreeMonths++;
    }

    // A day in this week wins: a rolled over task that was planned again counts once, as it is now.
    if (task.plannedDate && task.plannedDate >= thisWeek && task.plannedDate <= weekEnd) {
      planned++;
      if (task.status === "done") done++;
    } else if (rolled.has(task.id)) {
      planned++;
    }
  }

  return {
    weeks,
    closedByQuadrant,
    backlog: { total: backlog, age },
    thisWeek: { weekStart: thisWeek, planned, done },
  };
}
