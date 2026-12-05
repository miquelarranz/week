import type { SubmitResult } from "../capture-service";
import type { ShortcutStatus } from "../shortcut";

export type Outcome = {
  /** The message to show. */
  message: string;
  tone: "success" | "error";
  /** Close the window (a saved task). */
  close: boolean;
  /** Open the setup screen (not configured, or the token was refused). */
  openSettings: boolean;
};

/** What the capture box shows for each result: saved closes it; every failure keeps the text for a retry. */
export function describeResult(result: SubmitResult): Outcome {
  const fail = (message: string, openSettings = false): Outcome => ({
    message,
    tone: "error",
    close: false,
    openSettings,
  });
  switch (result.kind) {
    case "saved":
      return { message: "Saved to the backlog", tone: "success", close: true, openSettings: false };
    case "empty":
      return fail("Type a task first.");
    case "too-long":
      return fail("That is too long for a task title. Shorten it.");
    case "rejected":
      return fail("The server did not accept this task. Check the text and press Enter to retry.");
    case "unauthorized":
      return fail("The token was refused (wrong or revoked). Check it in Settings.", true);
    case "network":
      return fail("Could not reach the server. Your text is kept: press Enter to retry.");
    case "server":
      return fail("The server had a problem. Your text is kept: press Enter to retry.");
    case "not-configured":
      return fail("Set the API URL and capture token first.", true);
  }
}

export function describeShortcut(status: ShortcutStatus, shortcut: string): string | null {
  if (status === "registered") return null;
  if (status === "invalid") return `"${shortcut}" is not a valid shortcut.`;
  return `The shortcut ${shortcut} is taken by another app, or this desktop does not allow global shortcuts. Use the tray icon, or pick another shortcut in Settings.`;
}
