import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useIsPhone } from "@/lib/use-phone";
import { useShortcuts } from "../shortcuts/use-shortcuts";

/**
 * Desktop "New task" (the phone has the "+" button): opens the capture sheet, which the
 * shortcuts provider owns, so the C key (handled there) opens the same one.
 */
export function NewTaskButton() {
  const phone = useIsPhone();
  const shortcuts = useShortcuts();
  if (phone || !shortcuts) return null;
  return (
    <Button
      onClick={() => shortcuts.open("capture")}
      aria-keyshortcuts="C"
      className="h-8 gap-1.5 px-2.5 text-xs coarse:h-11"
    >
      <Plus className="size-3.5" aria-hidden />
      New task
      <span aria-hidden className="border-l border-accent-foreground/35 pl-1.5 opacity-80">
        C
      </span>
    </Button>
  );
}
