import { supportedTimezones } from "@week/shared";
import { useMemo } from "react";
import { TokensSection } from "../account/tokens-section";
import { SpacesSection } from "./spaces-section";
import { ThemePicker } from "./theme-picker";
import { SPEECH_LANGUAGES, useSpeechLanguage } from "./use-speech-language";
import { useSetTimezone, useTimezone } from "./use-timezone";

/** Settings: timezone, dictation language, theme and API tokens. */
export function SettingsView() {
  const timezone = useTimezone();
  const save = useSetTimezone();
  const [language, setLanguage] = useSpeechLanguage();
  const zones = useMemo(() => {
    const all = supportedTimezones();
    return all.includes(timezone) ? all : [timezone, ...all];
  }, [timezone]);

  return (
    <section className="flex flex-col gap-3">
      <h1 className="text-2xl tracking-tight">Settings</h1>
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-xs font-medium text-muted">Timezone</span>
        <select
          value={timezone}
          disabled={save.isPending}
          onChange={(event) => save.mutate(event.target.value)}
          className="h-9 coarse:h-11 rounded-md border border-border bg-surface px-2 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-accent"
        >
          {zones.map((zone) => (
            <option key={zone} value={zone}>
              {zone}
            </option>
          ))}
        </select>
      </label>
      <p className="text-sm text-muted">Decides which day is today and where your week starts.</p>
      {save.isError && (
        <p role="alert" className="text-sm text-danger">
          Could not save the timezone: {save.error.message}. Still on {timezone}.
        </p>
      )}
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-xs font-medium text-muted">Dictation language</span>
        <select
          value={language}
          onChange={(event) => setLanguage(event.target.value)}
          className="h-9 coarse:h-11 rounded-md border border-border bg-surface px-2 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-accent"
        >
          {SPEECH_LANGUAGES.map((option) => (
            <option key={option.code} value={option.code}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <p className="text-sm text-muted">
        Used by the microphone buttons. Stored on this device; the default follows the browser.
      </p>
      <ThemePicker />
      <SpacesSection />
      <TokensSection />
    </section>
  );
}
