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
}: {
  autoFocus?: boolean;
  inputId?: string;
  /** Called once the task was sent or queued (not when the add failed). */
  onAdded?: () => void;
} = {}) {
  const local = useState("");
  const shared = useDraftContext();
  const [title, setTitle] = shared ? [shared.draft, shared.setDraft] : local;
  const add = useAddTask();
  const { activeId, captureSpaceId, byId } = useSpaces();
  const target = captureSpaceId ? byId(captureSpaceId) : undefined;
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
    add.mutate(value, {
      onSuccess: () => onAdded?.(),
      onError: () => setTitle((current) => current || value),
    });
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
      {target && (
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
