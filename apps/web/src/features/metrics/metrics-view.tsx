import type { Metrics } from "@week/shared";
import { type CSSProperties, useId } from "react";
import { Page } from "@/components/page";
import { Button } from "@/components/ui/button";
import { QUADRANTS } from "../matrix/use-quadrant";
import { useSpaces } from "../spaces/use-spaces";
import { useMetrics } from "./use-metrics";

export function MetricsView() {
  const { data, isError, error, refetch } = useMetrics();

  return (
    <Page title="Metrics">
      {isError ? (
        <div role="alert" className="flex flex-col items-start gap-2 text-danger">
          <p>Could not load the metrics: {error.message}</p>
          <Button variant="outline" onClick={() => refetch()}>
            Try again
          </Button>
        </div>
      ) : data ? (
        <Dashboard data={data} />
      ) : (
        <p className="text-muted">Loading…</p>
      )}
    </Page>
  );
}

const DOT = {
  do: "bg-q-dot-do",
  schedule: "bg-q-dot-schedule",
  delegate: "bg-q-dot-delegate",
  eliminate: "bg-q-dot-eliminate",
} as const;

const AGES = [
  ["underOneWeek", "Under 1 week"],
  ["oneToFourWeeks", "1 to 4 weeks"],
  ["oneToThreeMonths", "1 to 3 months"],
  ["overThreeMonths", "Over 3 months"],
] as const;

function Dashboard({ data }: { data: Metrics }) {
  const { weeks, thisWeek, backlog, closedByQuadrant } = data;
  const current = weeks.at(-1);
  const previous = weeks.at(-2);
  return (
    <div className="flex min-w-0 flex-col gap-3 tabular-nums md:gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Closed this week"
          value={current?.closed ?? 0}
          note={`${previous?.closed ?? 0} last week`}
        />
        <Stat
          label="Added this week"
          value={current?.added ?? 0}
          note={`${previous?.added ?? 0} last week`}
        />
        <Stat
          label="Planned and done"
          value={
            thisWeek.planned === 0
              ? "—"
              : `${Math.round((thisWeek.done / thisWeek.planned) * 100)}%`
          }
          note={`${thisWeek.done} of ${thisWeek.planned} planned`}
        />
        <Stat
          label="In backlog"
          value={backlog.total}
          note={`${backlog.age.overThreeMonths} older than 3 months`}
        />
      </div>
      <WeeklyChart weeks={weeks} />
      <div className="grid gap-3 md:gap-4 lg:grid-cols-2">
        <BarList
          title="Closed by quadrant"
          period="Last 12 weeks"
          rows={QUADRANTS.map(({ id, label }) => ({
            label,
            value: closedByQuadrant[id],
            color: DOT[id],
          }))}
        />
        <BarList
          title="Backlog age"
          period="Today"
          rows={AGES.map(([key, label]) => ({ label, value: backlog.age[key], color: "bg-muted" }))}
        />
      </div>
    </div>
  );
}

const CARD = "min-w-0 rounded-lg border border-border bg-surface";

function Stat({ label, value, note }: { label: string; value: number | string; note: string }) {
  return (
    <fieldset aria-label={label} className={`${CARD} m-0 flex flex-col gap-1 p-3 md:p-4`}>
      <span className="text-xs text-muted">{label}</span>
      <span className="text-2xl font-semibold md:text-[28px]">{value}</span>
      <span className="text-xs text-muted">{note}</span>
    </fieldset>
  );
}

function Panel({
  title,
  period,
  children,
}: {
  title: string;
  period: string;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={`${CARD} flex flex-col gap-3.5 p-4`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={id} className="text-[13px] font-semibold">
          {title}
        </h2>
        <span className="text-xs text-muted">{period}</span>
      </div>
      {children}
    </section>
  );
}

/** How long a bar is, from 0 to 1, against the largest value of its chart. */
const share = (value: number, max: number) =>
  ({ "--share": max === 0 ? 0 : value / max }) as CSSProperties;

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const dayLabel = (date: string) => DAY.format(new Date(`${date}T00:00:00Z`));

/**
 * Closed and added per week. A phone has no room for the counts and dates of every week: it
 * shows every fourth date, counting back from this week. The numbers stay readable by screen
 * readers on every width.
 */
function WeeklyChart({ weeks }: { weeks: Metrics["weeks"] }) {
  const max = Math.max(...weeks.flatMap((w) => [w.closed, w.added]));
  // A space with its own accent tints "Added" from it, so both series match.
  const accented = Boolean(useSpaces().active?.accent);
  const added = accented
    ? "bg-[color-mix(in_srgb,var(--accent)_40%,var(--surface))]"
    : "bg-chart-added";
  const series = [
    { key: "closed", color: "bg-accent" },
    { key: "added", color: added },
  ] as const;
  return (
    <Panel title="Closed and added per week" period="Last 12 weeks">
      <ul className="flex items-end gap-1.5">
        {weeks.map((week, i) => (
          <li key={week.weekStart} className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="sr-only">
              Week of {dayLabel(week.weekStart)}: {week.closed} closed, {week.added} added
            </span>
            <div
              aria-hidden
              className="flex h-32 items-end gap-0.5 border-b border-border md:h-[198px]"
            >
              {series.map(({ key, color }) => (
                <div key={key} className="flex min-w-0 flex-1 flex-col justify-end gap-0.5">
                  <span className="hidden text-center text-[11px] leading-4 text-muted md:block">
                    {week[key]}
                  </span>
                  <div
                    data-testid="bar"
                    className={`h-[calc(var(--share)*110px)] rounded-t-[3px] md:h-[calc(var(--share)*179px)] ${color}`}
                    style={share(week[key], max)}
                  />
                </div>
              ))}
            </div>
            <span
              aria-hidden
              className={`flex h-4 justify-center text-[11px] leading-4 whitespace-nowrap text-muted ${
                (weeks.length - 1 - i) % 4 === 0 ? "" : "max-md:invisible"
              } ${i === weeks.length - 1 ? "max-md:justify-end" : ""}`}
            >
              {dayLabel(week.weekStart)}
            </span>
          </li>
        ))}
      </ul>
      <div aria-hidden className="flex gap-3.5 text-xs text-muted">
        <Legend color="bg-accent" label="Closed" />
        <Legend color={added} label="Added" />
      </div>
    </Panel>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`size-2.5 rounded-[2px] ${color}`} />
      {label}
    </span>
  );
}

function BarList({
  title,
  period,
  rows,
}: {
  title: string;
  period: string;
  rows: { label: string; value: number; color: string }[];
}) {
  const max = Math.max(...rows.map((row) => row.value));
  return (
    <Panel title={title} period={period}>
      <ul className="flex flex-col gap-2.5">
        {rows.map(({ label, value, color }) => (
          <li key={label} className="flex items-center gap-2.5 text-[13px]">
            <span className="flex w-28 shrink-0 items-center gap-2">
              <span aria-hidden className={`size-2 shrink-0 rounded-full ${color}`} />
              {label}
            </span>
            <span aria-hidden className="min-w-0 flex-1 rounded bg-subtle">
              <span
                data-testid="bar"
                className={`block h-2 w-[calc(var(--share)*100%)] rounded ${color}`}
                style={share(value, max)}
              />
            </span>
            <span className="w-9 shrink-0 text-right text-muted">{value}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
