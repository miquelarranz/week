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
export function useSpeech(
  onTranscript: (text: string) => void,
  lang = "en-US",
  /** Called when recognition fails mid-way (not denied) after some text was heard. */
  onSalvage?: (text: string, problem: SpeechProblem) => void,
) {
  const [listening, setListening] = useState(false);
  // What has been heard so far, live while listening; cleared when it ends.
  const [heardSoFar, setHeardSoFar] = useState("");
  const [problem, setProblem] = useState<SpeechProblem | null>(null);
  const recognition = useRef<Recognition | null>(null);
  const handler = useRef(onTranscript);
  handler.current = onTranscript;
  const salvage = useRef(onSalvage);
  salvage.current = onSalvage;
  const language = useRef(lang);
  language.current = lang;

  useEffect(() => () => recognition.current?.abort(), []);

  const start = useCallback(() => {
    const Ctor = recognitionCtor();
    // Ignore a second tap while a dictation is running.
    if (!Ctor || recognition.current) return;
    setProblem(null);
    setHeardSoFar("");
    const rec = new Ctor();
    rec.lang = language.current;
    rec.interimResults = true;
    rec.continuous = false;
    let heard = "";
    let failed = false;
    let failure: SpeechProblem | null = null;
    rec.onresult = (event) => {
      heard = Array.from(event.results)
        .map((result) => result[0]?.transcript ?? "")
        .join(" ")
        .trim();
      setHeardSoFar(heard);
    };
    rec.onerror = (event) => {
      failed = true;
      const found = problemFor(event.error);
      failure = found;
      if (found) setProblem(found);
    };
    rec.onend = () => {
      setListening(false);
      recognition.current = null;
      setHeardSoFar("");
      if (failed) {
        // Keep what was heard when recognition broke mid-way, unless the mic was refused.
        if (failure && failure !== "denied" && heard) salvage.current?.(heard, failure);
        return;
      }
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

  /** Stops the microphone and drops what was heard (leaving the page). */
  const cancel = useCallback(() => recognition.current?.abort(), []);

  return { listening, heard: heardSoFar, problem, start, stop, cancel };
}
