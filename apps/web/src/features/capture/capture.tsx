import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Mic, Square } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { useCaptureQueue } from "../offline/use-capture-queue";
import { useSpeechLanguage } from "../settings/use-speech-language";
import { useSpaces } from "../spaces/use-spaces";
import { TASKS_KEY } from "../tasks/use-tasks";
import { type SpeechProblem, speechSupported, useSpeech } from "./use-speech";

const PROBLEMS: Record<SpeechProblem, string> = {
  denied: "Microphone access was denied. Allow it in the browser's site settings, or type below.",
  empty: "Didn't catch anything. Tap the mic and try again, or type below.",
  network: "Speech recognition needs a connection. Type below instead.",
  failed: "Dictation failed. Tap the mic to retry, or type below.",
};

/** Capture screen: one big mic button, with a text field as the fallback. */
export function Capture() {
  const queue = useCaptureQueue();
  const { captureSpaceId } = useSpaces();
  const queryClient = useQueryClient();
  const [text, setText] = useState("");
  const [saved, setSaved] = useState<{ title: string; queued: boolean } | null>(null);
  const supported = speechSupported();

  const create = useMutation({
    mutationFn: (title: string) => queue.submit(title, captureSpaceId),
    onSuccess: (outcome, title) => {
      setSaved({ title, queued: outcome === "queued" });
      setText((current) => (current.trim() === title ? "" : current));
      queryClient.invalidateQueries({ queryKey: TASKS_KEY });
    },
  });

  function save(raw: string) {
    const title = raw.trim().slice(0, 200);
    if (!title) return;
    setSaved(null);
    // Keep the text in the field so a failed save can be retried with one tap.
    setText(title);
    create.mutate(title);
  }

  const [language] = useSpeechLanguage();
  const speech = useSpeech(save, language);

  function submit(event: FormEvent) {
    event.preventDefault();
    save(text);
  }

  return (
    <div className="flex flex-1 flex-col items-center gap-6">
      <h1 className="text-2xl tracking-tight">Capture</h1>
      {supported ? (
        <button
          type="button"
          onClick={speech.listening ? speech.stop : speech.start}
          aria-label={speech.listening ? "Stop dictation" : "Start dictation"}
          className="flex size-36 items-center justify-center rounded-full bg-accent text-background focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
        >
          {speech.listening ? <Square className="size-12" /> : <Mic className="size-14" />}
        </button>
      ) : (
        <p role="status" className="text-center text-muted">
          Speech recognition isn't available in this browser. Type your task instead.
        </p>
      )}
      <p aria-live="polite" className="min-h-6 text-muted">
        {speech.listening ? "Listening…" : ""}
      </p>
      {speech.problem && (
        <p role="alert" className="text-center text-danger">
          {PROBLEMS[speech.problem]}
        </p>
      )}
      <form onSubmit={submit} className="flex w-full flex-col gap-1">
        <label htmlFor="capture-text" className="text-xs font-medium text-muted">
          Or type it
        </label>
        <div className="flex gap-2">
          <input
            id="capture-text"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="What needs doing?"
            maxLength={200}
            autoComplete="off"
            className="h-10 min-w-0 flex-1 rounded-md border border-border bg-surface px-3 text-base text-foreground focus-visible:outline-2 focus-visible:outline-accent"
          />
          <Button type="submit" disabled={!text.trim() || create.isPending}>
            Add
          </Button>
        </div>
      </form>
      {create.isError && (
        <p role="alert" className="text-center text-danger">
          Could not save the task: {create.error.message}. Your text is kept; try again.
        </p>
      )}
      {saved && !create.isError && (
        <p role="status" className="text-center">
          {saved.queued
            ? `Saved on this device, it will sync when you're back online: ${saved.title}`
            : `Added to the backlog: ${saved.title}`}
        </p>
      )}
      <a href="/" className="text-sm text-accent underline">
        Open the backlog
      </a>
    </div>
  );
}
