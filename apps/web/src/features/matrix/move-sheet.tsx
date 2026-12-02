import type { Quadrant, Task } from "@week/shared";
import { Button } from "@/components/ui/button";
import { QUADRANTS } from "./use-quadrant";

/** Bottom sheet on a phone (centred on wide screens): tap a quadrant to move the task there. */
export function MoveSheet({
  task,
  onPick,
  onClose,
}: {
  task: Task;
  onPick: (quadrant: Quadrant) => void;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-10 flex items-end justify-center bg-foreground/40 sm:items-center">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Move "${task.title}"`}
        className="flex w-full max-w-md flex-col gap-2 rounded-t-lg border border-border bg-surface p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:rounded-lg"
      >
        <p className="font-serif text-lg">{task.title}</p>
        {QUADRANTS.map(({ id, label, hint }) => (
          <Button
            key={id}
            variant={id === task.quadrant ? "default" : "outline"}
            aria-current={id === task.quadrant ? "true" : undefined}
            className="h-auto justify-between py-3"
            onClick={() => onPick(id)}
          >
            <span>{label}</span>
            <span className="text-xs opacity-70">{hint}</span>
          </Button>
        ))}
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
