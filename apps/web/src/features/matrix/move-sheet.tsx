import type { Quadrant, Task } from "@week/shared";
import { BottomSheet } from "@/components/bottom-sheet";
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
    <BottomSheet label={`Move "${task.title}"`} onClose={onClose}>
      <p className="text-lg font-semibold wrap-anywhere">{task.title}</p>
      {QUADRANTS.map(({ id, label, hint }) => (
        <Button
          key={id}
          variant={id === task.quadrant ? "default" : "outline"}
          aria-current={id === task.quadrant ? "true" : undefined}
          className="h-auto min-h-11 justify-between gap-3 py-3"
          onClick={() => onPick(id)}
        >
          <span>{label}</span>
          <span className="text-xs opacity-70">{hint}</span>
        </Button>
      ))}
      <Button variant="ghost" onClick={onClose}>
        Cancel
      </Button>
    </BottomSheet>
  );
}
