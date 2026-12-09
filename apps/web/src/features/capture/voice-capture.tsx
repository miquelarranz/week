import { useQueryClient } from "@tanstack/react-query";
import { Mic, Square } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useApi } from "@/api/context";
import { Button } from "@/components/ui/button";
import { useCaptureQueue } from "../offline/use-capture-queue";
import { useSpeechLanguage } from "../settings/use-speech-language";
import { useSpaces } from "../spaces/use-spaces";
import { TASKS_KEY } from "../tasks/keys";
import { UNDO_WINDOW_MS } from "../tasks/pending-delete";
import { type SpeechProblem, speechSupported, useSpeech } from "./use-speech";

const PROBLEMS: Record<SpeechProblem, string> = {
  denied:
    "Microphone access was denied. Allow it in the browser's site settings, or tap + to type.",
  empty: "Didn't catch that.",
  network: "Speech recognition needs a connection. Tap + to type instead.",
  failed: "Dictation failed. Tap the mic to retry, or tap + to type.",
};
const UNSUPPORTED = "Dictation isn't available in this browser. Tap + to type instead.";
const MAX_TITLE = 200;

type Notice =
  | { kind: "added"; title: string; queued: boolean; undo: () => Promise<string | null> }
  | { kind: "error"; message: string };

/** Short text for the toast: the title, cut when it is long. */
function shorten(title: string) {
  return title.length > 60 ? `${title.slice(0, 57)}…` : title;
}

/**
 * The phone's one-tap dictation: tap, speak, and the text is saved like `/capture` does (default
 * quadrant, unplanned, through the offline queue). Sits above the "+" button; `hidden` hides the
 * button (keyboard open, a sheet open) and stops a dictation in progress.
 */
export function VoiceCapture({
  hidden,
  onSalvage,
}: {
  hidden: boolean;
  /** Recognition broke mid-way or the save failed: hand the text over so it is not lost. */
  onSalvage: (text: string) => void;
}) {
  const api = useApi();
  const queue = useCaptureQueue();
  const { captureSpaceId } = useSpaces();
  const queryClient = useQueryClient();
  const [language] = useSpeechLanguage();
  const [notice, setNotice] = useState<Notice | null>(null);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  // Undo runs later: it must see the queue as it is then, not when the task was saved.
  const latest = useRef(queue);
  latest.current = queue;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const supported = speechSupported();

  async function save(raw: string) {
    const title = raw.trim().slice(0, MAX_TITLE);
    if (!title || busy.current) return;
    busy.current = true;
    setSaving(true);
    setNotice(null);
    try {
      const result = await queue.capture(title, captureSpaceId);
      void queryClient.invalidateQueries({ queryKey: TASKS_KEY });
      setNotice({
        kind: "added",
        title,
        queued: result.outcome === "queued",
        undo: async () => {
          if (result.outcome === "sent") {
            await api.deleteTask(result.task.id);
          } else if (latest.current.entries.some((e) => e.key === result.key)) {
            await latest.current.discard(result.key);
          } else {
            return "It already synced. Delete it from the list instead.";
          }
          await queryClient.invalidateQueries({ queryKey: TASKS_KEY });
          return null;
        },
      });
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setNotice(null), UNDO_WINDOW_MS);
    } catch (err) {
      // Keep the words: the capture sheet opens with them so a retry is one tap.
      onSalvage(title);
      setNotice({
        kind: "error",
        message: `Could not save "${shorten(title)}": ${err instanceof Error ? err.message : "request failed"}. Your text is in the add field.`,
      });
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  const speech = useSpeech(save, language, (text) => onSalvage(text.slice(0, MAX_TITLE)));
  const { cancel } = speech;

  useEffect(() => () => clearTimeout(timer.current), []);
  // Stop the microphone when the button goes away or the page is left.
  useEffect(() => {
    if (hidden) cancel();
    const leave = () => {
      if (document.visibilityState === "hidden") cancel();
    };
    document.addEventListener("visibilitychange", leave);
    window.addEventListener("pagehide", cancel);
    return () => {
      document.removeEventListener("visibilitychange", leave);
      window.removeEventListener("pagehide", cancel);
    };
  }, [hidden, cancel]);

  function tap() {
    if (!supported) {
      setNotice({ kind: "error", message: UNSUPPORTED });
      return;
    }
    if (saving) return;
    if (speech.listening) speech.stop();
    else {
      setNotice(null);
      speech.start();
    }
  }

  async function undo(current: Extract<Notice, { kind: "added" }>) {
    clearTimeout(timer.current);
    try {
      const message = await current.undo();
      setNotice(message ? { kind: "error", message } : null);
    } catch (err) {
      setNotice({
        kind: "error",
        message: `Could not undo: ${err instanceof Error ? err.message : "request failed"}`,
      });
    }
  }

  let status: ReactNode = null;
  if (speech.listening) {
    status = <span className="min-w-0 wrap-anywhere">Listening… {speech.heard}</span>;
  } else if (speech.problem) {
    status = <span className="min-w-0 text-danger wrap-anywhere">{PROBLEMS[speech.problem]}</span>;
  } else if (notice?.kind === "error") {
    status = <span className="min-w-0 text-danger wrap-anywhere">{notice.message}</span>;
  } else if (notice?.kind === "added") {
    status = (
      <>
        <span className="min-w-0 wrap-anywhere">
          {notice.queued ? "Saved on this device" : "Added"}: {shorten(notice.title)}
        </span>
        <Button variant="outline" onClick={() => void undo(notice)}>
          Undo
        </Button>
      </>
    );
  }

  return (
    <>
      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(12.5rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-4 md:hidden">
        <div
          role="status"
          aria-live="polite"
          className={
            status
              ? "pointer-events-auto flex max-w-full items-center gap-3 rounded-md border border-border bg-surface px-4 py-2 shadow-md"
              : "sr-only"
          }
        >
          {status}
        </div>
      </div>
      {!hidden && (
        <Button
          size="icon"
          variant="outline"
          aria-label={speech.listening ? "Stop dictation" : "Dictate a task"}
          aria-disabled={!supported || saving || undefined}
          onClick={tap}
          className="fixed right-4 bottom-[calc(8.5rem+env(safe-area-inset-bottom))] z-20 size-12 rounded-full border border-border bg-surface shadow-sm md:hidden"
        >
          {speech.listening ? <Square className="size-5" /> : <Mic className="size-5" />}
        </Button>
      )}
    </>
  );
}
