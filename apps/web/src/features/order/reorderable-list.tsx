import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { placeAt } from "@week/core";
import type { Task } from "@week/shared";
import { ArrowDown, ArrowUp, GripVertical } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useReorderTask } from "./use-reorder";

function Row({
  task,
  index,
  count,
  onMove,
  className,
  children,
}: {
  task: Task;
  index: number;
  count: number;
  onMove: (id: string, toIndex: number) => void;
  className: string;
  children: ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
    disabled: task.id.startsWith("temp-"),
  });
  const pending = task.id.startsWith("temp-");
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`group ${className} ${isDragging ? "relative z-10 bg-surface shadow-md" : ""}`}
    >
      {/* Desktop: drag by the handle (pointer or keyboard). */}
      <button
        type="button"
        aria-label={`Drag "${task.title}"`}
        className="hidden h-10 w-6 cursor-grab touch-none items-center justify-center text-muted opacity-0 group-hover:opacity-100 focus-visible:opacity-100 sm:inline-flex"
        disabled={pending}
        {...attributes}
        {...listeners}
      >
        <GripVertical size={16} />
      </button>
      {children}
      {/* Phone: move up and down. */}
      <span className="flex sm:hidden">
        <Button
          variant="ghost"
          className="size-11 px-0 sm:size-auto"
          aria-label={`Move "${task.title}" up`}
          disabled={pending || index === 0}
          onClick={() => onMove(task.id, index - 1)}
        >
          <ArrowUp size={16} />
        </Button>
        <Button
          variant="ghost"
          className="size-11 px-0 sm:size-auto"
          aria-label={`Move "${task.title}" down`}
          disabled={pending || index === count - 1}
          onClick={() => onMove(task.id, index + 1)}
        >
          <ArrowDown size={16} />
        </Button>
      </span>
    </li>
  );
}

/**
 * One column (a day or a quadrant) the user can reorder: drag on desktop, up and down buttons
 * on a phone. `tasks` are in display order; `renderItem` draws the content of one row.
 */
export function ReorderableList({
  tasks,
  renderItem,
  className = "divide-y divide-border-subtle",
  rowClassName = "flex flex-wrap items-start gap-x-1 gap-y-1 py-0.5 md:items-center",
}: {
  tasks: Task[];
  renderItem: (task: Task) => ReactNode;
  className?: string;
  rowClassName?: string;
}) {
  const reorder = useReorderTask();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const ids = tasks.map((task) => task.id);

  const move = (id: string, toIndex: number) => {
    const place = placeAt(ids, id, toIndex);
    if (place) reorder.mutate({ id, ...place });
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    move(String(active.id), ids.indexOf(String(over.id)));
  };

  return (
    <>
      {reorder.isError && (
        <p role="alert" className="text-sm text-danger">
          Could not reorder the task: {reorder.error.message}
        </p>
      )}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          <ul className={className}>
            {tasks.map((task, index) => (
              <Row
                key={task.id}
                task={task}
                index={index}
                count={tasks.length}
                onMove={move}
                className={rowClassName}
              >
                {renderItem(task)}
              </Row>
            ))}
          </ul>
        </SortableContext>
      </DndContext>
    </>
  );
}
