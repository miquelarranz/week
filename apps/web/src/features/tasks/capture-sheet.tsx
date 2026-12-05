import { BottomSheet } from "@/components/bottom-sheet";
import { QuickAdd } from "./quick-add";

/** The add-task field in a bottom sheet (focused, with the mic), for the "+" button on a phone. */
export function CaptureSheet({ onClose }: { onClose: () => void }) {
  return (
    <BottomSheet label="Capture a task" onClose={onClose}>
      <QuickAdd autoFocus inputId="capture-sheet-add" onAdded={onClose} />
    </BottomSheet>
  );
}
