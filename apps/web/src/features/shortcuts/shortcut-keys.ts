import {
  Archive,
  CalendarDays,
  Inbox,
  LayoutGrid,
  ListFilter,
  type LucideIcon,
  Settings,
  Sun,
} from "lucide-react";

/** How long the keys stay shown after G, waiting for the second key. */
export const GO_TIMEOUT_MS = 1500;

/** A place G then `key` goes to. */
export type GoTarget = { name: string; to: string; key: string; Icon: LucideIcon };

/** The views in the sidebar, in its order. */
export const VIEW_TARGETS: GoTarget[] = [
  { name: "Today", to: "/today", key: "t", Icon: Sun },
  { name: "Week", to: "/week", key: "w", Icon: CalendarDays },
  { name: "Matrix", to: "/matrix", key: "m", Icon: LayoutGrid },
  { name: "Backlog", to: "/", key: "b", Icon: Inbox },
  { name: "Triage", to: "/triage", key: "r", Icon: ListFilter },
  { name: "Archive", to: "/archive", key: "a", Icon: Archive },
];

/** Every G target: the views plus Settings (which is not in the sidebar). */
export const GO_TARGETS: GoTarget[] = [
  ...VIEW_TARGETS,
  { name: "Settings", to: "/account", key: "s", Icon: Settings },
];

/** Spaces 1 to 9 by position; 0 is All. */
export const MAX_SPACE_KEY = 9;

/** True when a key press is meant for a field or a control, not a shortcut. */
export function typingInto(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
}

/** True when a modal sheet is open: shortcuts then belong to it. */
export function dialogOpen(): boolean {
  return document.querySelector('[role="dialog"]') !== null;
}

/** "⌘" on Apple devices, "Ctrl" elsewhere: the modifier of Cmd/Ctrl+K. */
export function modKey(): string {
  const platform =
    typeof navigator === "undefined" ? "" : navigator.platform || navigator.userAgent;
  return /Mac|iPhone|iPad|iPod/.test(platform) ? "⌘" : "Ctrl";
}
