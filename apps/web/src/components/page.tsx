import { createContext, type ReactNode, useContext } from "react";
import { NewTaskButton } from "@/features/tasks/new-task-button";

/** The shell's notices (sync, rollover, slow down, sign-out), shown under the page header. */
const NoticesContext = createContext<ReactNode>(null);
export const NoticesProvider = NoticesContext.Provider;

/**
 * One view, Linear style. From `md` up: a header bar (title, subtitle, actions, New task) with
 * a line under it, then the body and an optional side panel with a line on its left (from
 * `lg`). On a phone: a large title and the actions, then the body; the shell pads the sides.
 * `flush` bodies draw their own full-width rows and bands (Today, Week).
 */
export function Page({
  title,
  subtitle,
  actions,
  aside,
  flush = false,
  narrow = false,
  titleOnPhone = true,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  aside?: ReactNode;
  flush?: boolean;
  /** Forms and single items: keep lines readable on a wide screen. */
  narrow?: boolean;
  /** False: the phone keeps the title for screen readers only (the task detail). */
  titleOnPhone?: boolean;
  children: ReactNode;
}) {
  const notices = useContext(NoticesContext);
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-4 md:gap-0">
      <header className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 md:sticky md:top-0 md:z-10 md:min-h-12 md:border-b md:border-border md:bg-surface/95 md:px-6 md:py-2 md:backdrop-blur">
        <h1
          className={`text-2xl tracking-tight md:not-sr-only md:text-sm ${titleOnPhone ? "" : "sr-only"}`}
        >
          {title}
        </h1>
        {subtitle && <span className="text-sm text-muted">{subtitle}</span>}
        <span className="flex-1" />
        {actions && <div className="flex items-center gap-1.5">{actions}</div>}
        <NewTaskButton />
      </header>
      <div className="flex min-w-0 flex-1">
        <div
          className={`flex min-w-0 flex-1 flex-col gap-5 ${flush ? "md:gap-0 md:pb-12" : "md:px-6 md:py-5"}`}
        >
          {notices && (
            <div className={`flex flex-col gap-3 empty:hidden ${flush ? "md:px-6 md:py-4" : ""}`}>
              {notices}
            </div>
          )}
          <div className={`flex min-w-0 flex-col gap-5 ${narrow ? "max-w-2xl" : ""}`}>
            {children}
          </div>
        </div>
        {aside}
      </div>
    </div>
  );
}

/** The side panel of a page: from `lg` up, right of the body, with a line on its left. */
export function PageAside({ label, children }: { label: string; children: ReactNode }) {
  return (
    <aside
      aria-label={label}
      className="hidden w-72 shrink-0 flex-col gap-4 border-l border-border p-5 lg:flex"
    >
      <p className="text-xs font-medium text-muted">{label}</p>
      {children}
    </aside>
  );
}
