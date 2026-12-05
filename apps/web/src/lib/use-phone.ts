import { useSyncExternalStore } from "react";

/** Below Tailwind's `md` breakpoint (768px): the phone layout with the bottom tab bar. */
const PHONE_QUERY = "(max-width: 767px)";

function subscribe(onChange: () => void) {
  if (typeof window.matchMedia !== "function") return () => undefined;
  const list = window.matchMedia(PHONE_QUERY);
  list.addEventListener("change", onChange);
  return () => list.removeEventListener("change", onChange);
}

const snapshot = () =>
  typeof window.matchMedia === "function" && window.matchMedia(PHONE_QUERY).matches;

/** True on a phone-sized viewport. Without `matchMedia` (tests) it is false, so desktop renders. */
export function useIsPhone(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}

const TEXT_FIELD = "input:not([type=checkbox]):not([type=radio]):not([type=button]), textarea";

/** True while a text field has focus: the on-screen keyboard is probably open. */
export function useTextFieldFocused(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      document.addEventListener("focusin", onChange);
      document.addEventListener("focusout", onChange);
      return () => {
        document.removeEventListener("focusin", onChange);
        document.removeEventListener("focusout", onChange);
      };
    },
    () => document.activeElement?.matches(TEXT_FIELD) ?? false,
    () => false,
  );
}
