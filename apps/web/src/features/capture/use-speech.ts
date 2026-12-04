import { useCallback, useEffect, useRef, useState } from "react";

// The Web Speech API is not in lib.dom, so describe the part we use.
interface RecognitionResultEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}
interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: RecognitionResultEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | undefined {
  const w = window as unknown as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

export type SpeechProblem = "denied" | "empty" | "network" | "failed";

export function speechSupported(): boolean {
  return recognitionCtor() !== undefined;
}

/** Maps a SpeechRecognition error code to a problem. `aborted` is ours, not a problem. */
export function problemFor(code: string): SpeechProblem | null {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "denied";
    case "no-speech":
      return "empty";
    case "network":
      return "network";
    case "aborted":
      return null;
    default:
      return "failed";
  }
}

/**
 * One dictation per `start()`. `onTranscript` gets the final text (trimmed, never empty);
 * silence and blank results come back as the `empty` problem instead.
 */
export function useSpeech(onTranscript: (text: string) => void, lang = "en-US") {
  const [listening, setListening] = useState(false);
  const [problem, setProblem] = useState<SpeechProblem | null>(null);
  const recognition = useRef<Recognition | null>(null);
  const handler = useRef(onTranscript);
  handler.current = onTranscript;
  const language = useRef(lang);
  language.current = lang;

  useEffect(() => () => recognition.current?.abort(), []);

  const start = useCallback(() => {
    const Ctor = recognitionCtor();
    if (!Ctor) return;
    setProblem(null);
    const rec = new Ctor();
    rec.lang = language.current;
    rec.interimResults = false;
    rec.continuous = false;
    let heard = "";
    let failed = false;
    rec.onresult = (event) => {
      heard = Array.from(event.results)
        .map((result) => result[0]?.transcript ?? "")
        .join(" ")
        .trim();
    };
    rec.onerror = (event) => {
      failed = true;
      const found = problemFor(event.error);
      if (found) setProblem(found);
    };
    rec.onend = () => {
      setListening(false);
      recognition.current = null;
      if (failed) return;
      if (heard) handler.current(heard);
      else setProblem("empty");
    };
    recognition.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      recognition.current = null;
      setProblem("failed");
    }
  }, []);

  const stop = useCallback(() => recognition.current?.stop(), []);

  return { listening, problem, start, stop };
}
