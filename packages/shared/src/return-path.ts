/** First path segments that belong to the server, never to a view of the web app (also used for the SPA fallback). */
export const SERVER_PATH_SEGMENTS: ReadonlySet<string> = new Set([
  "api",
  "auth",
  "mcp",
  ".well-known",
  "health",
  "status",
  "register",
  "authorize",
  "token",
]);

const MAX_LENGTH = 2048;

/**
 * The same-origin relative path (`/week`, `/tasks/abc?x=1`) to return to after signing in, or
 * null when `value` is anything else. Used by the server (before it stores or follows the target)
 * and by the web app (before it sends one), so an open redirect needs both to be wrong.
 * Only a single leading slash is accepted: no scheme, no `//host`, no backslash (browsers read
 * `/\host` as `//host`), no control characters, nothing under a server path.
 */
export function safeReturnPath(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_LENGTH) return null;
  if (!value.startsWith("/") || value.startsWith("//")) return null;
  // Control characters, DEL and backslashes, raw or percent-encoded.
  // biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting them is the point
  if (/[\u0000-\u001f\u007f\\]|%0[0-9a-f]|%1[0-9a-f]|%7f|%5c/i.test(value)) return null;
  let url: URL;
  try {
    url = new URL(value, "http://return.invalid");
  } catch {
    return null;
  }
  if (url.origin !== "http://return.invalid") return null;
  let segment = url.pathname.split("/")[1] ?? "";
  try {
    segment = decodeURIComponent(segment);
  } catch {
    return null;
  }
  if (SERVER_PATH_SEGMENTS.has(segment.toLowerCase())) return null;
  return `${url.pathname}${url.search}`;
}
