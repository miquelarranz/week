import { Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useIsPhone } from "@/lib/use-phone";
import { CaptureSheet } from "./capture-sheet";

/** True when a key press is meant for a field or a control, not a shortcut. */
function typingInto(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
}

/**
 * Desktop "New task" (the phone has the "+" button): opens the capture sheet. "C" does the
 * same anywhere, unless the user is typing, holds a modifier, or a sheet is already open.
 */
export function NewTaskButton() {
  const phone = useIsPhone();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (phone) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "c" || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.defaultPrevented || typingInto(event.target)) return;
      if (document.querySelector('[role="dialog"]')) return;
      event.preventDefault();
      setOpen(true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [phone]);

  if (phone) return null;
  return (
    <>
      <Button
        onClick={() => setOpen(true)}
        aria-keyshortcuts="C"
        className="h-8 gap-1.5 px-2.5 text-xs coarse:h-11"
      >
        <Plus className="size-3.5" aria-hidden />
        New task
        <span aria-hidden className="border-l border-accent-foreground/35 pl-1.5 opacity-80">
          C
        </span>
      </Button>
      {open && <CaptureSheet onClose={() => setOpen(false)} />}
    </>
  );
}
