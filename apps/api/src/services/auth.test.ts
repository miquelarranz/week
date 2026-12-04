import { describe, expect, it } from "vitest";
import { MemoryTokenStore } from "../store/token-store.memory";
import { createAuthService } from "./auth";
import { DEFAULT_USER_ID } from "./tasks";

const options = {
  allowedEmail: "me@example.com",
  sessionSecret: "a".repeat(40),
  sessionTtlSeconds: 60,
  userId: DEFAULT_USER_ID,
};

describe("auth service sessions", () => {
  it("rejects a session signed for a different allowed email or secret", () => {
    const signer = createAuthService(new MemoryTokenStore(), options);
    const session = signer.createSession("me@example.com");

    const otherAccount = createAuthService(new MemoryTokenStore(), {
      ...options,
      allowedEmail: "new@example.com",
    });
    expect(otherAccount.verifySession(session)).toBeNull();

    const otherSecret = createAuthService(new MemoryTokenStore(), {
      ...options,
      sessionSecret: "b".repeat(40),
    });
    expect(otherSecret.verifySession(session)).toBeNull();
    expect(signer.verifySession(session)).toEqual({ email: "me@example.com" });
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
    expect(JSON.stringify(await store.list(DEFAULT_USER_ID))).not.toContain(created.token);
    expect(await auth.verifyToken(created.token)).toBe(true);
    expect(await auth.verifyToken(`${created.token}x`)).toBe(false);
    expect(await auth.verifyToken("not-a-token")).toBe(false);
  });
});
