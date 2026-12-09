import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/** How far the on-screen keyboard covers the bottom of the layout viewport, in px. */
function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () =>
      setInset(Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop)));
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
    };
  }, []);
  return inset;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * A modal sheet: pinned to the bottom on a phone (centred from `sm` up), above the on-screen
 * keyboard. Escape and a tap on the backdrop close it, Tab stays inside, and focus goes back to
 * where it was when it closes. Rendered into `document.body` (a portal): a sticky or blurred
 * ancestor, such as the page header bar, would otherwise clip the fixed overlay to its own box.
 */
export function BottomSheet({
  label,
  onClose,
  children,
  size = "default",
}: {
  label: string;
  onClose: () => void;
  children: ReactNode;
  /** `palette`: wider, no padding, near the top from `sm` (the command palette). */
  size?: "default" | "palette";
}) {
  const panel = useRef<HTMLDivElement>(null);
  const inset = useKeyboardInset();
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const beforeLabel = before?.getAttribute("aria-label");
    const node = panel.current;
    // Something inside (an autofocus field) may already have focus.
    if (node && !node.contains(document.activeElement)) node.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        close.current();
      } else if (event.key === "Tab" && node) {
        const items = [...node.querySelectorAll<HTMLElement>(FOCUSABLE)];
        const first = items[0];
        const last = items[items.length - 1];
        if (!first || !last) return;
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (before?.isConnected) before.focus();
      else if (beforeLabel) {
        // The route change that closes a sheet can remount its opener: find the replacement.
        const next = [...document.querySelectorAll<HTMLElement>("[aria-label]")].find(
          (el) => el.getAttribute("aria-label") === beforeLabel,
        );
        next?.focus();
      }
    };
  }, []);

  return createPortal(
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape is handled on the document
    // biome-ignore lint/a11y/noStaticElementInteractions: the backdrop only closes the sheet
    <div
      className={`fixed inset-x-0 top-0 z-30 flex items-end justify-center bg-foreground/40 ${size === "palette" ? "sm:items-start sm:pt-[12vh]" : "sm:items-center"}`}
      style={{ bottom: inset }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className={`flex max-h-full w-full min-w-0 flex-col overflow-y-auto rounded-t-lg border border-border bg-surface outline-none sm:rounded-lg ${size === "palette" ? "max-w-xl pb-[env(safe-area-inset-bottom)] sm:shadow-xl" : "max-w-md gap-2 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"}`}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}
