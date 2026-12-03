import { Button } from "@/components/ui/button";
import { useDismissRolloverNotice, useRolloverNotice } from "./use-rollover-notice";

/** "N tasks moved to backlog" after the weekly rollover. Shown until dismissed. */
export function RolloverNotice() {
  const { data } = useRolloverNotice();
  const dismiss = useDismissRolloverNotice();
  if (!data) return null;
  return (
    <div
      role="status"
      className="flex items-center justify-between gap-2 rounded-md border border-border bg-surface px-3 py-2 text-sm"
    >
      <p>
        {data} {data === 1 ? "task" : "tasks"} moved to backlog
        {dismiss.isError && <span className="text-danger"> (could not dismiss, try again)</span>}
      </p>
      <Button
        variant="ghost"
        className="h-auto px-2 py-1 text-xs"
        disabled={dismiss.isPending}
        onClick={() => dismiss.mutate()}
      >
        Dismiss
      </Button>
    </div>
  );
}
