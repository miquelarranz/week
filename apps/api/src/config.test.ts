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

  it("has generous REST rate limit defaults and reads overrides (0 disables)", () => {
    expect(loadConfig(valid).restRateLimits).toEqual({
      userPerMinute: 600,
      ipPerMinute: 120,
      authPerMinute: 30,
      tokenCreatePerHour: 30,
      capturePerMinute: 60,
    });
    const c = loadConfig({
      ...valid,
      RATE_LIMIT_USER_PER_MINUTE: "0",
      RATE_LIMIT_AUTH_PER_MINUTE: "5",
    });
    expect(c.restRateLimits.userPerMinute).toBe(0);
    expect(c.restRateLimits.authPerMinute).toBe(5);
    expect(() => loadConfig({ ...valid, RATE_LIMIT_IP_PER_MINUTE: "-1" })).toThrow(
      "RATE_LIMIT_IP_PER_MINUTE",
    );
  });

  it("archives after 14 days by default, configurable, and rejects nonsense", () => {
    expect(loadConfig(valid).ARCHIVE_AFTER_DAYS).toBe(14);
    expect(loadConfig({ ...valid, ARCHIVE_AFTER_DAYS: "30" }).ARCHIVE_AFTER_DAYS).toBe(30);
    for (const bad of ["0", "-1", "abc", "1.5"]) {
      expect(() => loadConfig({ ...valid, ARCHIVE_AFTER_DAYS: bad })).toThrow("ARCHIVE_AFTER_DAYS");
    }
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
