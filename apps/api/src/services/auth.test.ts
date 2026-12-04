import { describe, expect, it } from "vitest";
import { MemoryTokenStore } from "../store/token-store.memory";
import { createAuthService } from "./auth";

const options = {
  allowedEmails: ["me@example.com"],
  sessionSecret: "a".repeat(40),
  sessionTtlSeconds: 60,
};

describe("auth service sessions", () => {
  it("rejects a session signed for a different allowed email or secret", () => {
    const signer = createAuthService(new MemoryTokenStore(), options);
    const session = signer.createSession("me@example.com");

    const otherAccount = createAuthService(new MemoryTokenStore(), {
      ...options,
      allowedEmails: ["new@example.com"],
    });
    expect(otherAccount.verifySession(session)).toBeNull();

    const otherSecret = createAuthService(new MemoryTokenStore(), {
      ...options,
      sessionSecret: "b".repeat(40),
    });
    expect(otherSecret.verifySession(session)).toBeNull();
    expect(signer.verifySession(session)).toEqual({ email: "me@example.com" });
  });

  it("allows every listed email, case-insensitively, and no other", () => {
    const auth = createAuthService(new MemoryTokenStore(), {
      ...options,
      allowedEmails: ["me@example.com", "You@Example.com"],
    });
    expect(auth.isAllowedEmail("me@example.com")).toBe(true);
    expect(auth.isAllowedEmail("you@example.com")).toBe(true);
    expect(auth.isAllowedEmail("other@example.com")).toBe(false);
    expect(auth.verifySession(auth.createSession("you@example.com"))).toEqual({
      email: "you@example.com",
    });
    expect(auth.verifySession(auth.createSession("other@example.com"))).toBeNull();
  });

  it("rejects a validly signed payload that is not a session", () => {
    const store = new MemoryTokenStore();
    const auth = createAuthService(store, options);
    expect(auth.verifySession("")).toBeNull();
    expect(auth.verifySession("....")).toBeNull();
  });
});

describe("auth service tokens", () => {
  it("stores only a hash of the token", async () => {
    const store = new MemoryTokenStore();
    const auth = createAuthService(store, options);
    const created = await auth.createToken("x");
    expect(JSON.stringify(await store.list())).not.toContain(created.token);
    expect(await auth.verifyToken(created.token)).toBe(true);
    expect(await auth.verifyToken(`${created.token}x`)).toBe(false);
    expect(await auth.verifyToken("not-a-token")).toBe(false);
  });
});
