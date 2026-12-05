import { describe, expect, it } from "vitest";
import type { SubmitResult } from "../capture-service";
import { describeResult, describeShortcut } from "./view-model";

describe("describeResult", () => {
  it("closes the window only when the task was saved", () => {
    expect(describeResult({ kind: "saved" })).toMatchObject({ tone: "success", close: true });
    const failures: SubmitResult["kind"][] = [
      "empty",
      "too-long",
      "rejected",
      "unauthorized",
      "network",
      "server",
      "not-configured",
    ];
    for (const kind of failures) {
      expect(describeResult({ kind } as SubmitResult)).toMatchObject({
        tone: "error",
        close: false,
      });
    }
  });

  it("tells the user to retry on network and server failures", () => {
    expect(describeResult({ kind: "network" }).message).toMatch(/retry/);
    expect(describeResult({ kind: "server" }).message).toMatch(/retry/);
  });

  it("sends a wrong token and a missing setup to Settings", () => {
    expect(describeResult({ kind: "unauthorized" }).openSettings).toBe(true);
    expect(describeResult({ kind: "not-configured" }).openSettings).toBe(true);
    expect(describeResult({ kind: "network" }).openSettings).toBe(false);
  });
});

describe("describeShortcut", () => {
  it("says nothing when registered, and explains taken and invalid", () => {
    expect(describeShortcut("registered", "Alt+K")).toBeNull();
    expect(describeShortcut("taken", "Alt+K")).toMatch(/taken/);
    expect(describeShortcut("invalid", "zzz")).toMatch(/not a valid/);
  });
});
