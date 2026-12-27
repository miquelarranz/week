import { Link } from "@tanstack/react-router";
import { ChevronDown, Moon, Sun } from "lucide-react";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { useTheme } from "@/theme/use-theme";

const ITEM =
  "flex w-full items-center gap-2 rounded-sm px-3 py-2 text-left text-sm hover:bg-hover focus-visible:bg-hover focus-visible:outline-none";

/**
 * The account menu at the bottom of the desktop sidebar (in the header on /capture): opens from the signed-in name or email and holds
 * Metrics, Settings, the theme switch and Sign out. Follows the ARIA menu button pattern: arrow keys,
 * Home and End move between items, Escape and Tab close it, an outside click closes it.
 */
export function AccountMenu({
  label,
  email,
  onSignOut,
  placement = "below",
}: {
  /** What the trigger shows: the user's name, or their email. */
  label: string;
  email: string;
  onSignOut: () => void;
  /** Where the menu opens: "above" at the bottom of the sidebar, "below" in a header. */
  placement?: "above" | "below";
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const { theme, toggle } = useTheme();
  const next = theme === "dark" ? "light" : "dark";

  const items = () =>
    Array.from(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
  const focusItem = (index: number) => {
    const all = items();
    all[(index + all.length) % all.length]?.focus();
  };
  const close = (returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) trigger.current?.focus();
  };

  // Focus the first item once the menu is rendered.
  useEffect(() => {
    if (open) focusItem(0);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  function onMenuKeyDown(event: KeyboardEvent) {
    const current = items().indexOf(document.activeElement as HTMLElement);
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        focusItem(current + 1);
        break;
      case "ArrowUp":
        event.preventDefault();
        focusItem(current - 1);
        break;
      case "Home":
        event.preventDefault();
        focusItem(0);
        break;
      case "End":
        event.preventDefault();
        focusItem(-1);
        break;
      case "Escape":
        event.preventDefault();
        close(true);
        break;
      case "Tab":
        close(false);
        break;
    }
  }

  return (
    <div ref={root} className="relative">
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`Account menu, ${label}`}
        title={email}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !open) {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className={
          placement === "above"
            ? "flex min-h-8 w-full items-center gap-2 rounded-md px-2 text-sm text-foreground/80 hover:bg-hover hover:text-foreground focus-visible:outline-2 focus-visible:outline-accent coarse:min-h-11"
            : "flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        }
      >
        {placement === "above" && (
          <span
            aria-hidden
            className="grid size-5 shrink-0 place-items-center rounded-full bg-border text-[10px] font-semibold text-foreground uppercase"
          >
            {label.slice(0, 1)}
          </span>
        )}
        <span className="max-w-48 min-w-0 truncate">{label}</span>
        <ChevronDown className="ml-auto size-3 shrink-0" aria-hidden />
      </button>
      {open && (
        <div
          ref={menu}
          id={menuId}
          role="menu"
          aria-label="Account"
          onKeyDown={onMenuKeyDown}
          className={`absolute z-30 w-52 rounded-md border border-border bg-surface p-1 shadow-md ${
            placement === "above" ? "bottom-full left-0 mb-1" : "right-0 mt-1"
          }`}
        >
          <Link
            to="/metrics"
            role="menuitem"
            tabIndex={-1}
            className={ITEM}
            onClick={() => close(false)}
          >
            Metrics
          </Link>
          <Link
            to="/account"
            role="menuitem"
            tabIndex={-1}
            className={ITEM}
            onClick={() => close(false)}
          >
            Settings
          </Link>
          <button type="button" role="menuitem" tabIndex={-1} className={ITEM} onClick={toggle}>
            {theme === "dark" ? (
              <Sun className="size-4" aria-hidden />
            ) : (
              <Moon className="size-4" aria-hidden />
            )}
            Switch to {next} theme
          </button>
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            className={ITEM}
            onClick={() => {
              close(false);
              onSignOut();
            }}
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
