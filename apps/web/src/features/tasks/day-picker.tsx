import { addDays, weekOf } from "@week/core";
import { CalendarDays, ChevronDown, Inbox } from "lucide-react";
import { type KeyboardEvent, useState } from "react";
import { dayLabel, planChoices, useToday } from "../plan/use-plan";

/** Value of the Backlog option; a day is its `YYYY-MM-DD` date. */
export const BACKLOG = "";

/**
 * What a shortcut key picks: `1`-`7` Mon-Sun of this week (nothing for a day already past),
 * `0` or `B` the backlog, `T` today. Undefined when the key is not a shortcut or picks nothing.
 */
export function dayForKey(key: string, today: string): string | undefined {
  if (key === "0" || key.toLowerCase() === "b") return BACKLOG;
  if (key.toLowerCase() === "t") return today;
  if (!/^[1-7]$/.test(key)) return undefined;
  const day = weekOf(today)[Number(key) - 1];
  return day && day >= today ? day : undefined;
}

function optionLabel(day: string, today: string): string {
  if (day === today) return `Today, ${dayLabel(day)}`;
  if (day === addDays(today, 1)) return `Tomorrow, ${dayLabel(day)}`;
  return dayLabel(day);
}

/**
 * Where the new task goes: Backlog or a day from today to the end of next week. A native select,
 * so open, arrow keys, Enter, Escape and touch work as the platform does them. While it is
 * focused the keys 1-7, 0, B and T pick directly (typing in the title never reaches it).
 */
export function DayPicker({
  value,
  onChange,
  className,
}: {
  /** `BACKLOG` or a `YYYY-MM-DD` day. */
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  const today = useToday();
  const choices = planChoices(today);
  // Days of this week before today stay listed, disabled, so 1-7 line up with Mon-Sun.
  const past = weekOf(today).filter((day) => day < today);
  const shown = value && !choices.includes(value) && !past.includes(value) ? [value] : [];
  const label = value ? optionLabel(value, today) : "Backlog";
  // Spoken only after the user changes the day, not on first render.
  const [announced, setAnnounced] = useState("");
  function choose(next: string) {
    onChange(next);
    setAnnounced(next ? `Planned for ${optionLabel(next, today)}` : "Goes to the backlog");
  }

  function onKeyDown(event: KeyboardEvent<HTMLSelectElement>) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const picked = dayForKey(event.key, today);
    // A shortcut is handled here; the browser's own type-ahead must not also move the selection.
    if (event.key.length === 1 && /[0-9bt]/i.test(event.key)) event.preventDefault();
    if (picked !== undefined) choose(picked);
  }

  return (
    <label
      className={`${className ?? ""} relative focus-within:outline-2 focus-within:outline-accent`}
    >
      {value ? (
        <CalendarDays className="size-3.5 shrink-0 text-muted" aria-hidden />
      ) : (
        <Inbox className="size-3.5 shrink-0 text-muted" aria-hidden />
      )}
      <span className="max-w-40 truncate">{label}</span>
      <ChevronDown className="size-3 shrink-0 text-muted" aria-hidden />
      <select
        aria-label="Day"
        title="Day: 1-7 Mon-Sun, 0 or B Backlog, T today"
        value={value}
        onChange={(event) => choose(event.target.value)}
        onKeyDown={onKeyDown}
        className="absolute -inset-px cursor-pointer opacity-0"
      >
        <option value={BACKLOG}>Backlog</option>
        {past.map((day) => (
          <option key={day} value={day} disabled>
            {dayLabel(day)}
          </option>
        ))}
        {shown.map((day) => (
          <option key={day} value={day}>
            {dayLabel(day)}
          </option>
        ))}
        {choices.map((day) => (
          <option key={day} value={day}>
            {optionLabel(day, today)}
          </option>
        ))}
      </select>
      <span aria-live="polite" className="sr-only">
        {announced}
      </span>
    </label>
  );
}
