import type { Quadrant, Task } from "@week/shared";
import { useState } from "react";
import { useSetQuadrant } from "../matrix/use-quadrant";
import { useSetPlannedDate } from "../plan/use-plan";
import { backlogOf, useTasks } from "../tasks/use-tasks";

/**
 * Walks a fixed snapshot of the backlog one card at a time. Placing sets the quadrant (only
 * when it changed) and then the day, so a task leaves the backlog only once both succeed. A
 * failed call keeps the card on screen with the error; trying again repeats the placement.
 */
export function useTriage(initial: Task[]) {
  const [queue, setQueue] = useState(initial);
  const [index, setIndex] = useState(0);
  const [placed, setPlaced] = useState(0);
  const [skipped, setSkipped] = useState(0);
  const quadrant = useSetQuadrant();
  const plan = useSetPlannedDate();

  const current = queue[index];

  async function place(day: string, chosen: Quadrant) {
    if (!current) return;
    try {
      if (chosen !== current.quadrant) {
        await quadrant.mutateAsync({ id: current.id, quadrant: chosen });
        // Remember it so a retry after a failed day call does not repeat this call.
        setQueue((q) => q.map((t, i) => (i === index ? { ...t, quadrant: chosen } : t)));
      }
      await plan.mutateAsync({ id: current.id, plannedDate: day });
      setPlaced((n) => n + 1);
      setIndex((i) => i + 1);
    } catch {
      // The mutation's `error` is shown on the card.
    }
  }

  function skip() {
    quadrant.reset();
    plan.reset();
    setSkipped((n) => n + 1);
    setIndex((i) => i + 1);
  }

  return {
    current,
    position: index + 1,
    total: queue.length,
    placed,
    skipped,
    busy: quadrant.isPending || plan.isPending,
    error: plan.error ?? quadrant.error,
    place,
    skip,
  };
}

/** True when Triage has something to walk through: the same backlog the Triage view shows. */
export function useHasTriage(): boolean {
  const { data } = useTasks();
  return data !== undefined && backlogOf(data).length > 0;
}
