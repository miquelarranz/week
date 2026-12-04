import { useSlowDown } from "./use-session";

/** Shown briefly after the API answered 429: too many requests, wait a moment. */
export function SlowDownNotice() {
  if (!useSlowDown()) return null;
  return (
    <p role="status" className="text-sm text-muted">
      Too many requests. Slow down a moment, then try again.
    </p>
  );
}
