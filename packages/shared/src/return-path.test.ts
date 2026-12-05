import { describe, expect, it } from "vitest";
import { safeReturnPath } from "./return-path";

describe("safeReturnPath", () => {
  it.each([
    ["/week", "/week"],
    ["/tasks/abc", "/tasks/abc"],
    ["/capture", "/capture"],
    ["/matrix?move=t1", "/matrix?move=t1"],
    ["/tasks/a%20b", "/tasks/a%20b"],
  ])("accepts %s", (input, expected) => {
    expect(safeReturnPath(input)).toBe(expected);
  });

  it.each([
    "//evil.example",
    "//evil.example/week",
    "///evil.example",
    "/\\evil.example",
    "\\\\evil.example",
    "https://evil.example/week",
    "javascript:alert(1)",
    "http:evil.example",
    "week",
    "",
    "/we\nek",
    "/we\tek",
    "/%0d%0aSet-Cookie:x=1",
    "/a\u0000b",
    "/%5cevil.example",
    "/%61pi/tasks",
    "/api/tasks",
    "/api",
    "/auth/login",
    "/auth/callback",
    "/mcp",
    "/.well-known/oauth-protected-resource",
    "/health",
    "/status",
    `/${"a".repeat(3000)}`,
  ])("rejects %j", (input) => {
    expect(safeReturnPath(input)).toBeNull();
  });

  it("rejects non-strings", () => {
    expect(safeReturnPath(undefined)).toBeNull();
    expect(safeReturnPath(null)).toBeNull();
    expect(safeReturnPath(42)).toBeNull();
  });
});
