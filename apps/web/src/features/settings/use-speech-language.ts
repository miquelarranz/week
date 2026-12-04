import { useCallback, useState } from "react";

export const SPEECH_LANGUAGES = [
  { code: "en-US", label: "English" },
  { code: "es-ES", label: "Español" },
] as const;

const KEY = "week-speech-language";

function isSupported(code: string | null): code is string {
  return SPEECH_LANGUAGES.some((l) => l.code === code);
}

/** The stored choice wins; otherwise Spanish for a Spanish browser, else English. */
export function speechLanguage(): string {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(KEY);
  } catch {
    // storage blocked: fall through to the browser language
  }
  if (isSupported(stored)) return stored;
  return navigator.language?.toLowerCase().startsWith("es") ? "es-ES" : "en-US";
}

/** Dictation language, kept on this device (`localStorage`). */
export function useSpeechLanguage(): [string, (code: string) => void] {
  const [language, setLanguage] = useState(speechLanguage);
  const set = useCallback((code: string) => {
    if (!isSupported(code)) return;
    try {
      localStorage.setItem(KEY, code);
    } catch {
      // keep the choice for this session only
    }
    setLanguage(code);
  }, []);
  return [language, set];
}
