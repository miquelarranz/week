import { Mic, Square } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { type SpeechProblem, speechSupported, useSpeech } from "../capture/use-speech";
import { useSpeechLanguage } from "../settings/use-speech-language";
import { useSpaces } from "../spaces/use-spaces";
import { useDraftContext } from "./use-draft";
import { useAddTask } from "./use-tasks";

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
  pickSpace = false,
  plannedDate = null,
}: {
  autoFocus?: boolean;
  inputId?: string;
  /** Called once the task was sent or queued (not when the add failed). */
  onAdded?: () => void;
  /** Show a Space select (with two spaces or more) instead of the "Adds to" line. */
  pickSpace?: boolean;
  /** Plan the new task to this day; null leaves it in the backlog. */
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
  const showPicker = pickSpace && spaces.length > 1;
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (autoFocus) field.current?.focus();
  }, [autoFocus]);
  const supported = speechSupported();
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
      { title: value, spaceId, plannedDate },
      {
        onSuccess: () => onAdded?.(),
        onError: () => setTitle((current) => current || value),
      },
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
          className="h-11 min-w-0 flex-1 rounded-md border border-border bg-surface px-3 text-base text-foreground focus-visible:outline-2 focus-visible:outline-accent"
        />
        {supported && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={speech.listening ? speech.stop : speech.start}
            aria-label={speech.listening ? "Stop dictation" : "Start dictation"}
          >
            {speech.listening ? <Square className="size-4" /> : <Mic className="size-4" />}
          </Button>
        )}
        <Button type="submit" disabled={!title.trim()}>
          Add
        </Button>
      </div>
      {(showPicker || plannedDate) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {showPicker && (
            <div className="flex items-center gap-2">
              <label htmlFor={`${inputId}-space`} className="text-xs font-medium text-muted">
                Space
              </label>
              <select
                id={`${inputId}-space`}
                value={spaceId ?? ""}
                onChange={(event) => setPicked(event.target.value)}
                className="h-8 coarse:h-11 min-w-0 rounded-md border border-border bg-surface px-2 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-accent"
              >
                {spaces.map((space) => (
                  <option key={space.id} value={space.id}>
                    {space.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          {plannedDate && <p className="text-xs text-muted">Planned for today</p>}
        </div>
      )}
      {target && !showPicker && (
        <p className="text-xs text-muted">
          {activeId === null ? `Adds to ${target.name} (default space)` : `Adds to ${target.name}`}
        </p>
      )}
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
    </form>
  );
}
