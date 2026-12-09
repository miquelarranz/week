import { useRouterState } from "@tanstack/react-router";
import { BottomSheet } from "@/components/bottom-sheet";
import { useToday } from "../plan/use-plan";
import { QuickAdd } from "./quick-add";

/**
 * The New task sheet ("+" on a phone, New task or C on desktop): a Space select, and from the
 * Today view the task is planned for today; from every other view it goes to the backlog.
 */
export function CaptureSheet({ onClose }: { onClose: () => void }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const today = useToday();
  return (
    <BottomSheet label="Capture a task" onClose={onClose}>
      <QuickAdd
        autoFocus
        inputId="capture-sheet-add"
        onAdded={onClose}
        variant="sheet"
        plannedDate={pathname === "/today" ? today : null}
      />
    </BottomSheet>
  );
}
