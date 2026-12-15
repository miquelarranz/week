import { BottomSheet } from "@/components/bottom-sheet";
import { QuickAdd } from "./quick-add";

/**
 * The New task sheet ("+" on a phone, New task or C on desktop): a Space select; the task goes
 * to the backlog.
 */
export function CaptureSheet({ onClose }: { onClose: () => void }) {
  return (
    <BottomSheet label="Capture a task" onClose={onClose}>
      <QuickAdd autoFocus inputId="capture-sheet-add" onAdded={onClose} variant="sheet" />
    </BottomSheet>
  );
}
