import { supportedTimezones } from "@week/shared";
import { useMemo } from "react";
import { useSetTimezone, useTimezone } from "./use-timezone";

/** Settings: the timezone selector, saved on change. */
export function SettingsView() {
  const timezone = useTimezone();
  const save = useSetTimezone();
  const zones = useMemo(() => {
    const all = supportedTimezones();
    return all.includes(timezone) ? all : [timezone, ...all];
  }, [timezone]);

  return (
    <section className="flex flex-col gap-3">
      <h1 className="text-4xl">Settings</h1>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-mono text-xs tracking-widest text-muted uppercase">Timezone</span>
        <select
          value={timezone}
          disabled={save.isPending}
          onChange={(event) => save.mutate(event.target.value)}
          className="h-9 rounded-md border border-border bg-surface px-2 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-accent"
        >
          {zones.map((zone) => (
            <option key={zone} value={zone}>
              {zone}
            </option>
          ))}
        </select>
      </label>
      <p className="text-sm text-muted">Decides which day is today and where your week starts.</p>
      {save.isError && (
        <p role="alert" className="text-sm text-danger">
          Could not save the timezone: {save.error.message}. Still on {timezone}.
        </p>
      )}
    </section>
  );
}
