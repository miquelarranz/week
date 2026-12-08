import { accentProblem, HEX_COLOR } from "@week/shared";
import { useId } from "react";
import { ACCENT_PALETTE } from "./accent-palette";

const FIELD =
  "h-9 coarse:h-11 rounded-md border border-border bg-surface px-2 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-accent";

/** What is wrong with the text typed as a custom accent, or null when it is empty or fine. */
export function customAccentProblem(text: string): string | null {
  const value = text.trim();
  if (value === "") return null;
  return accentProblem(value.startsWith("#") ? value : `#${value}`);
}

/** The accent as `#rrggbb`, or null when the text is empty or not a usable colour. */
export function normalizeAccent(text: string): string | null {
  const value = text.trim();
  if (value === "") return null;
  const hex = value.startsWith("#") ? value : `#${value}`;
  return HEX_COLOR.test(hex) && accentProblem(hex) === null ? hex.toLowerCase() : null;
}

/**
 * Accent picker: a palette, "None" (the app accent) and a custom hex with live contrast feedback.
 * `value` is the text of the accent ("" for none); `onChange` gets the new text.
 */
export function AccentField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const group = useId();
  const problem = customAccentProblem(value);
  const current = value.trim().toLowerCase();
  return (
    <fieldset className="flex min-w-0 flex-col gap-1">
      <legend className="mb-1 text-xs font-medium text-muted">Accent</legend>
      <div className="flex flex-wrap gap-2">
        <label className="flex h-9 coarse:h-11 cursor-pointer items-center gap-1 rounded-md border border-border bg-surface px-2 text-sm has-checked:outline-2 has-checked:outline-accent has-focus-visible:outline-2 has-focus-visible:outline-accent">
          <input
            type="radio"
            name={group}
            checked={current === ""}
            onChange={() => onChange("")}
            className="sr-only"
          />
          None
        </label>
        {ACCENT_PALETTE.map((swatch) => (
          <label
            key={swatch.value}
            className="flex size-9 coarse:size-11 cursor-pointer items-center justify-center rounded-md border border-border has-checked:outline-2 has-checked:outline-offset-2 has-checked:outline-accent has-focus-visible:outline-2 has-focus-visible:outline-accent"
            style={{ background: swatch.value }}
          >
            <input
              type="radio"
              name={group}
              aria-label={swatch.name}
              checked={current === swatch.value}
              onChange={() => onChange(swatch.value)}
              className="sr-only"
            />
          </label>
        ))}
      </div>
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-xs font-medium text-muted">Custom colour (hex)</span>
        <input
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="#3b82f6"
          maxLength={7}
          aria-invalid={problem !== null}
          aria-describedby={`${group}-hint`}
          className={FIELD}
        />
      </label>
      <p
        id={`${group}-hint`}
        role={problem ? "alert" : undefined}
        className={problem ? "text-sm text-danger" : "text-xs text-muted"}
      >
        {problem ?? "Needs enough contrast on the light and the dark background."}
      </p>
    </fieldset>
  );
}
