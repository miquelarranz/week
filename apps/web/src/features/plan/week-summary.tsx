import type { Quadrant, Task } from "@week/shared";
import { PageAside } from "@/components/page";
import { QUADRANTS } from "../matrix/use-quadrant";

const DOT: Record<Quadrant, string> = {
  do: "bg-q-dot-do",
  schedule: "bg-q-dot-schedule",
  delegate: "bg-q-dot-delegate",
  eliminate: "bg-q-dot-eliminate",
};

/** Counts for one week: open tasks per quadrant, and done of all planned. */
export function weekCounts(tasks: Task[], days: string[]) {
  const planned = tasks.filter((t) => t.plannedDate && days.includes(t.plannedDate));
  const open = planned.filter((t) => t.status !== "done");
  const byQuadrant = Object.fromEntries(
    QUADRANTS.map(({ id }) => [id, open.filter((t) => t.quadrant === id).length]),
  ) as Record<Quadrant, number>;
  const done = planned.length - open.length;
  return { byQuadrant, done, total: planned.length, open: open.length };
}

/** The "This week by quadrant" side panel of Today and Week (desktop, from `lg`). */
export function WeekSummary({ tasks, days }: { tasks: Task[]; days: string[] }) {
  const { byQuadrant, done, total, open } = weekCounts(tasks, days);
  const share = total === 0 ? 0 : Math.round((done / total) * 100);
  const hint =
    open >= 3 && byQuadrant.do / open > 0.6
      ? "Most of the week is in Do. Move what can wait to Schedule."
      : null;
  return (
    <PageAside label="This week by quadrant">
      <div className="grid grid-cols-2 gap-2">
        {QUADRANTS.map(({ id, label }) => (
          <fieldset
            key={id}
            aria-label={label}
            className="m-0 flex min-w-0 flex-col gap-1 rounded-lg border border-border px-3 py-2.5"
          >
            <span className="flex items-center gap-1.5 text-xs text-foreground/80">
              <span aria-hidden className={`size-2 rounded-full ${DOT[id]}`} />
              {label}
            </span>
            <span data-testid="count" className="text-xl font-semibold tabular-nums">
              {byQuadrant[id]}
            </span>
          </fieldset>
        ))}
      </div>
      <div className="flex flex-col gap-1.5 border-t border-border-subtle pt-3">
        <div className="flex justify-between text-sm">
          <span className="text-foreground/80">Done this week</span>
          <span className="font-medium tabular-nums">
            {done} / {total}
          </span>
        </div>
        <div aria-hidden className="h-1 overflow-hidden rounded-full bg-border">
          <div className="h-1 rounded-full bg-accent" style={{ width: `${share}%` }} />
        </div>
      </div>
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </PageAside>
  );
}
