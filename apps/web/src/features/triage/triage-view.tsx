import type { Quadrant, Task } from "@week/shared";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { QUADRANTS } from "../matrix/use-quadrant";
import { dayLabel, planChoices, useToday } from "../plan/use-plan";
import { useSpaces } from "../spaces/use-spaces";
import { backlogOf, useTasks } from "../tasks/use-tasks";
import { Welcome } from "../tasks/welcome";
import { useTriage } from "./use-triage";

/** Card-by-card Monday triage: pick a quadrant (optional), then tap a day to place the task. */
export function TriageView() {
  const { data, isPending, isError, error, refetch } = useTasks();
  const [round, setRound] = useState(0);
  const { activeId } = useSpaces();

  if (isPending) return <p className="text-muted">Loading…</p>;
  if (isError) {
    return (
      <div role="alert" className="flex flex-col items-start gap-2 text-danger">
        <p>Could not load the backlog: {error.message}</p>
        <Button variant="outline" onClick={() => refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  if (data.length === 0) {
    return (
      <>
        <h1 className="text-2xl tracking-tight">Triage</h1>
        <Welcome />
      </>
    );
  }
  return (
    <Cards
      key={`${round}-${activeId}`}
      initial={backlogOf(data)}
      onRestart={() => setRound((n) => n + 1)}
    />
  );
}

function Cards({ initial, onRestart }: { initial: Task[]; onRestart: () => void }) {
  const triage = useTriage(initial);
  const { current } = triage;

  if (triage.total === 0) {
    return (
      <>
        <h1 className="text-2xl tracking-tight">Triage</h1>
        <p className="text-muted">Nothing to triage. The backlog is empty.</p>
      </>
    );
  }
  if (!current) {
    return (
      <>
        <h1 className="text-2xl tracking-tight">Triage</h1>
        <p>
          All done: {triage.placed} placed, {triage.skipped} skipped.
        </p>
        <div>
          <Button variant="outline" onClick={onRestart}>
            {triage.skipped > 0 ? "Review the backlog again" : "Start again"}
          </Button>
        </div>
      </>
    );
  }
  return (
    <>
      <h1 className="text-2xl tracking-tight">Triage</h1>
      <Card key={current.id} task={current} triage={triage} />
    </>
  );
}

function Card({ task, triage }: { task: Task; triage: ReturnType<typeof useTriage> }) {
  const today = useToday();
  const [quadrant, setQuadrant] = useState<Quadrant>(task.quadrant);
  const days = planChoices(today);

  return (
    <section
      aria-label={`Triage "${task.title}"`}
      className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4"
    >
      <p className="text-xs font-medium text-muted">
        Task {triage.position} of {triage.total}
      </p>
      <h2 className="text-2xl">{task.title}</h2>
      {task.notes && <p className="text-sm whitespace-pre-wrap text-muted">{task.notes}</p>}

      <fieldset className="flex flex-wrap gap-2">
        <legend className="mb-2 text-xs font-medium text-muted">Quadrant</legend>
        {QUADRANTS.map(({ id, label }) => (
          <Button
            key={id}
            type="button"
            variant={id === quadrant ? "default" : "outline"}
            aria-pressed={id === quadrant}
            onClick={() => setQuadrant(id)}
          >
            {label}
          </Button>
        ))}
      </fieldset>

      <fieldset className="flex flex-wrap gap-2" disabled={triage.busy}>
        <legend className="mb-2 text-xs font-medium text-muted">Plan to</legend>
        {days.map((day) => (
          <Button
            key={day}
            type="button"
            variant="outline"
            onClick={() => triage.place(day, quadrant)}
          >
            {day === today ? `Today, ${dayLabel(day)}` : dayLabel(day)}
          </Button>
        ))}
      </fieldset>

      {triage.error && (
        <p role="alert" className="text-sm text-danger">
          Could not place the task: {triage.error.message}. Tap a day to try again, or skip it.
        </p>
      )}
      <div>
        <Button variant="ghost" onClick={triage.skip} disabled={triage.busy}>
          Skip
        </Button>
      </div>
    </section>
  );
}
