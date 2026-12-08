import { PALETTE_INFO } from "../../theme/palette-info";
import { PALETTES } from "../../theme/theme";
import { usePalette, useSetPalette } from "./use-palette";

/** One card per theme (mini preview, name, line). Saved on the account, applied at once. */
export function ThemePicker() {
  const current = usePalette();
  const save = useSetPalette();
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-1 text-xs font-medium text-muted">Theme</legend>
      <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2">
        {PALETTES.map((name) => {
          const info = PALETTE_INFO[name];
          return (
            <label
              key={name}
              className="flex min-w-0 cursor-pointer flex-col gap-2 rounded-md border border-border bg-surface p-2 has-checked:border-accent has-checked:outline-2 has-checked:outline-accent has-focus-visible:outline-2 has-focus-visible:outline-accent coarse:min-h-11"
            >
              <input
                type="radio"
                name="theme"
                value={name}
                checked={current === name}
                onChange={() => save.mutate(name)}
                className="sr-only"
              />
              <span
                aria-hidden="true"
                className="flex h-12 flex-col justify-between rounded border p-1.5"
                style={{ background: info.background, borderColor: info.foreground }}
              >
                <span
                  className="h-2 w-2/3 rounded-sm"
                  style={{ background: info.foreground, opacity: 0.7 }}
                />
                <span className="flex gap-1">
                  <span className="h-3 w-6 rounded-sm" style={{ background: info.surface }} />
                  <span className="h-3 w-3 rounded-sm" style={{ background: info.accent }} />
                </span>
              </span>
              <span className="text-sm font-medium text-foreground">{info.label}</span>
              <span className="text-xs text-muted">{info.description}</span>
            </label>
          );
        })}
      </div>
      <p className="text-sm text-muted">
        Saved on your account, so it applies on every device. Light and dark is set per device with
        the toggle in the header.
      </p>
      {save.isError && (
        <p role="alert" className="text-sm text-danger">
          Could not save the theme: {save.error.message}. Back on {PALETTE_INFO[current].label}.
        </p>
      )}
    </fieldset>
  );
}
