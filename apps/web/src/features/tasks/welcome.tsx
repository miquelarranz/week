import { QuickAdd } from "./quick-add";

/** The first-run state: shown in place of an empty list when the user has no tasks at all. */
export function Welcome({ withAdd = true }: { withAdd?: boolean }) {
  return (
    <section
      aria-label="Welcome"
      className="flex flex-col gap-3 rounded-md border border-border p-4"
    >
      <h2 className="text-2xl">Welcome to Week</h2>
      <p className="text-muted">
        Nothing here yet. Add your first task, then plan it to a day and give it a quadrant.
      </p>
      {withAdd && <QuickAdd />}
    </section>
  );
}
