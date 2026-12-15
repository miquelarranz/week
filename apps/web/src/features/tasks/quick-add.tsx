import { ChevronDown, Mic, Square } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useIsPhone } from "@/lib/use-phone";
import { type SpeechProblem, speechSupported, useSpeech } from "../capture/use-speech";
import { useSpeechLanguage } from "../settings/use-speech-language";
import { Swatch } from "../spaces/space-switcher";
import { useSpaces } from "../spaces/use-spaces";
import { BACKLOG, DayPicker } from "./day-picker";
import { useDraftContext } from "./use-draft";
import { useAddTask } from "./use-tasks";

const PILL =
  "inline-flex h-7 min-w-0 items-center gap-1.5 rounded-full border border-border px-2.5 text-xs text-foreground/80 coarse:h-11";

const PROBLEMS: Record<SpeechProblem, string> = {
  denied: "Microphone access was denied. Allow it in the browser's site settings, or type.",
  empty: "Didn't catch anything. Tap the mic and try again, or type.",
  network: "Speech recognition needs a connection. Type instead.",
  failed: "Dictation failed. Tap the mic to retry, or type.",
};

export function QuickAdd({
  autoFocus = false,
  inputId = "quick-add",
  onAdded,
  variant = "inline",
  plannedDate = null,
}: {
  autoFocus?: boolean;
  inputId?: string;
  /** Called once the task was sent or queued (not when the add failed). */
  onAdded?: () => void;
  /**
   * `inline`: a field with Add under a label (Backlog, Welcome). `sheet`: the compact composer of
   * the New task sheet, a borderless title line and a row of pills (Space, day) with mic and Add.
   */
  variant?: "inline" | "sheet";
  /** The day the picker starts on; null starts on Backlog. */
  plannedDate?: string | null;
} = {}) {
  const local = useState("");
  const shared = useDraftContext();
  const [title, setTitle] = shared ? [shared.draft, shared.setDraft] : local;
  const add = useAddTask();
  const { spaces, activeId, captureSpaceId, byId } = useSpaces();
  // The picked space; until the user picks one it follows the active (or default) space.
  const [picked, setPicked] = useState<string | null>(null);
  const spaceId = (picked && byId(picked) ? picked : null) ?? captureSpaceId;
  const target = spaceId ? byId(spaceId) : undefined;
  const showPicker = variant === "sheet" && spaces.length > 1;
  // The picked day; kept after an add (and after a failed one) so the next task goes there too.
  const [day, setDay] = useState(plannedDate ?? BACKLOG);
  useEffect(() => setDay(plannedDate ?? BACKLOG), [plannedDate]);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (autoFocus) field.current?.focus();
  }, [autoFocus]);
  // Phones dictate with the keyboard's own key (the field is focused), so no in-app mic there.
  const phone = useIsPhone();
  const supported = speechSupported() && !phone;
  const [language] = useSpeechLanguage();
  // Dictation only fills the box; the user checks it and taps Add.
  const speech = useSpeech((text) => setTitle(text.slice(0, 200)), language);

  function submit(event: FormEvent) {
    event.preventDefault();
    const value = title.trim();
    if (!value) return;
    setTitle("");
    // Give the text back if the add fails, so nothing typed is lost.
    add.mutate(
      { title: value, spaceId, plannedDate: day || null },
      {
        onSuccess: () => onAdded?.(),
        onError: () => setTitle((current) => current || value),
      },
    );
  }

  const messages = (
    <>
      {speech.listening && (
        <p role="status" className="text-sm text-muted">
          Listening…
        </p>
      )}
      {speech.problem && (
        <p role="alert" className="text-sm text-danger">
          {PROBLEMS[speech.problem]}
        </p>
      )}
      {add.isError && (
        <p role="alert" className="text-sm text-danger">
          Could not add the task: {add.error.message}
        </p>
      )}
    </>
  );

  const micButton = supported && (
    <Button
      type="button"
      variant={variant === "sheet" ? "ghost" : "outline"}
      size="icon-sm"
      className={variant === "sheet" ? undefined : "size-9"}
      onClick={speech.listening ? speech.stop : speech.start}
      aria-label={speech.listening ? "Stop dictation" : "Start dictation"}
    >
      {speech.listening ? <Square className="size-4" /> : <Mic className="size-4" />}
    </Button>
  );

  if (variant === "sheet") {
    const pick = spaceId ? byId(spaceId) : undefined;
    return (
      <form onSubmit={submit} className="flex flex-col gap-2">
        <label htmlFor={inputId} className="sr-only">
          New task
        </label>
        <input
          id={inputId}
          ref={field}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Task title"
          maxLength={200}
          autoComplete="off"
          className="h-9 min-w-0 bg-transparent text-base font-medium text-foreground outline-none placeholder:font-normal placeholder:text-muted coarse:h-11"
        />
        <div className="flex flex-wrap items-center gap-1.5 border-t border-border-subtle pt-3">
          {showPicker && (
            <label
              className={`${PILL} relative focus-within:outline-2 focus-within:outline-accent`}
            >
              <Swatch color={pick?.accent ?? null} />
              <span className="max-w-32 truncate">{pick?.name}</span>
              <ChevronDown className="size-3 shrink-0 text-muted" aria-hidden />
              <select
                aria-label="Space"
                value={spaceId ?? ""}
                onChange={(event) => setPicked(event.target.value)}
                className="absolute inset-0 cursor-pointer opacity-0"
              >
                {spaces.map((space) => (
                  <option key={space.id} value={space.id}>
                    {space.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <DayPicker value={day} onChange={setDay} className={PILL} />
          <span className="ml-auto flex items-center gap-1">
            {micButton}
            <Button type="submit" size="sm" disabled={!title.trim()}>
              Add
            </Button>
          </span>
        </div>
        {messages}
      </form>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-1">
      <label htmlFor={inputId} className="text-xs font-medium text-muted">
        New task
      </label>
      <div className="flex gap-2">
        <input
          id={inputId}
          ref={field}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="What needs doing?"
          maxLength={200}
          autoComplete="off"
          className="h-9 min-w-0 flex-1 rounded-md border border-border bg-surface px-3 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-accent coarse:h-11 coarse:text-base"
        />
        <DayPicker value={day} onChange={setDay} className={`${PILL} h-9 shrink-0 coarse:h-11`} />
        {micButton}
        <Button type="submit" size="sm" className="h-9" disabled={!title.trim()}>
          Add
        </Button>
      </div>
      {target && (
        <p className="text-xs text-muted">
          {activeId === null ? `Adds to ${target.name} (default space)` : `Adds to ${target.name}`}
        </p>
      )}
      {messages}
    </form>
  );
}
