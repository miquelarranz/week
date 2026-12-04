import { describe, expect, it } from "vitest";
import { loadConfig } from "./config";

const valid = {
  DATABASE_URL: "postgres://x",
  GOOGLE_CLIENT_ID: "id",
  GOOGLE_CLIENT_SECRET: "secret",
  ALLOWED_EMAIL: "me@example.com",
  SESSION_SECRET: "s".repeat(32),
};

describe("loadConfig", () => {
  it("applies defaults", () => {
    expect(loadConfig(valid)).toMatchObject({
      PORT: 3000,
      BASE_URL: "http://localhost:3000",
      SESSION_TTL_SECONDS: 2_592_000,
      AFTER_LOGIN_URL: "/",
    });
  });

  it("requires each auth setting", () => {
    for (const key of Object.keys(valid)) {
      const env: Record<string, string | undefined> = { ...valid, [key]: undefined };
      expect(() => loadConfig(env), key).toThrow(key);
    }
  });

  it("rejects a short session secret and a bad email", () => {
    expect(() => loadConfig({ ...valid, SESSION_SECRET: "short" })).toThrow("SESSION_SECRET");
    expect(() => loadConfig({ ...valid, ALLOWED_EMAIL: "nope" })).toThrow("ALLOWED_EMAIL");
  });

  it("builds the allowlist from ALLOWED_EMAILS, case-insensitively, or from ALLOWED_EMAIL", () => {
    expect(loadConfig(valid).allowedEmails).toEqual(["me@example.com"]);
    const many = { ...valid, ALLOWED_EMAILS: "A@x.com, b@x.com ,a@X.com" };
    expect(loadConfig(many).allowedEmails).toEqual(["a@x.com", "b@x.com"]);
  });

  it("refuses to start with an empty allowlist or a bad entry", () => {
    const none = { ...valid, ALLOWED_EMAIL: undefined };
    expect(() => loadConfig(none)).toThrow("ALLOWED_EMAIL");
    expect(() => loadConfig({ ...none, ALLOWED_EMAILS: " , " })).toThrow("ALLOWED_EMAIL");
    expect(() => loadConfig({ ...valid, ALLOWED_EMAILS: "a@x.com,nope" })).toThrow("nope");
  });
});
