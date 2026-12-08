import { describe, expect, it } from "vitest";
import { MemoryTokenStore } from "../store/token-store.memory";
import { MemoryUserStore } from "../store/user-store.memory";
import { type AuthOptions, type CurrentUser, createAuthService } from "./auth";

const options = {
  allowedEmails: ["me@example.com", "you@example.com"],
  sessionSecret: "a".repeat(40),
  sessionTtlSeconds: 60,
};

function setup(overrides: Partial<AuthOptions> = {}) {
  const users = new MemoryUserStore();
  const tokens = new MemoryTokenStore();
  const auth = createAuthService(tokens, users, { ...options, ...overrides });
  return { users, tokens, auth };
}

describe("auth service sign-in", () => {
  it("creates the user on first sign-in and finds it afterwards, ignoring case", async () => {
    const { auth, users } = setup();
    const first = await auth.signIn("Me@Example.com");
    expect(first).toMatchObject({ email: "me@example.com", name: "me" });
    const again = await auth.signIn("me@example.com");
    expect(again?.id).toBe(first?.id);
    expect(users.size).toBe(1);
  });

  it("refuses an email that is not on the list and creates no row", async () => {
    const { auth, users } = setup();
    expect(await auth.signIn("other@example.com")).toBeNull();
    expect(users.size).toBe(0);
  });
});

describe("auth service signed blobs", () => {
  it("round-trips, expires, and rejects tampering and session values", async () => {
    let clock = 1_000_000;
    const { auth } = setup({ now: () => clock });
    const blob = auth.signBlob("/authorize?x=1", 60);
    expect(auth.openBlob(blob)).toBe("/authorize?x=1");
    expect(auth.openBlob(`${blob}x`)).toBeNull();
    expect(auth.openBlob(blob.replace(/^./, "A"))).toBeNull();
    expect(auth.openBlob("nope")).toBeNull();
    const user = await auth.signIn("me@example.com");
    if (!user) throw new Error("sign-in failed");
    // A session is not a blob, and a blob is not a session.
    expect(auth.openBlob(auth.createSession(user))).toBeNull();
    expect(await auth.verifySession(blob)).toBeNull();
    clock += 61_000;
    expect(auth.openBlob(blob)).toBeNull();
  });
});

describe("auth service sessions", () => {
  it("round-trips the user and carries the user id", async () => {
    const { auth } = setup();
    const user = await auth.signIn("me@example.com");
    if (!user) throw new Error("sign-in failed");
    expect(await auth.verifySession(auth.createSession(user))).toEqual(user);
  });

  it("rejects a session signed with another secret", async () => {
    const { auth, users } = setup();
    const user = await auth.signIn("me@example.com");
    if (!user) throw new Error("sign-in failed");
    const session = auth.createSession(user);
    const other = createAuthService(new MemoryTokenStore(), users, {
      ...options,
      sessionSecret: "b".repeat(40),
    });
    expect(await other.verifySession(session)).toBeNull();
  });

  it("locks the user out once their email leaves the list", async () => {
    const { auth, users } = setup();
    const user = await auth.signIn("you@example.com");
    if (!user) throw new Error("sign-in failed");
    const session = auth.createSession(user);
    const shrunk = createAuthService(new MemoryTokenStore(), users, {
      ...options,
      allowedEmails: ["me@example.com"],
    });
    expect(await shrunk.verifySession(session)).toBeNull();
    expect(await auth.verifySession(session)).toEqual(user);
  });

  it("rejects a session for a user that no longer exists", async () => {
    const { auth } = setup();
    const ghost: CurrentUser = {
      id: "01900000-0000-7000-8000-0000000000ff",
      email: "me@example.com",
      name: "x",
      timezone: "Europe/Madrid",
      theme: "original",
    };
    expect(await auth.verifySession(auth.createSession(ghost))).toBeNull();
  });

  it("rejects values that are not sessions", async () => {
    const { auth } = setup();
    expect(await auth.verifySession("")).toBeNull();
    expect(await auth.verifySession("....")).toBeNull();
  });
});

describe("auth service tokens", () => {
  it("stores only a hash and resolves the token to its owner", async () => {
    const { auth, tokens } = setup();
    const user = await auth.signIn("me@example.com");
    if (!user) throw new Error("sign-in failed");
    const created = await auth.createToken(user.id, "x");
    expect(JSON.stringify(await tokens.list(user.id))).not.toContain(created.token);
    expect(await auth.verifyToken(created.token)).toEqual({ user, scope: "full" });
    expect(await auth.verifyToken(`${created.token}x`)).toBeNull();
    expect(await auth.verifyToken("not-a-token")).toBeNull();
  });

  it("carries the scope, defaulting to full", async () => {
    const { auth } = setup();
    const user = await auth.signIn("me@example.com");
    if (!user) throw new Error("sign-in failed");
    const capture = await auth.createToken(user.id, "phone", "capture");
    expect(capture.scope).toBe("capture");
    expect((await auth.verifyToken(capture.token))?.scope).toBe("capture");
    expect((await auth.createToken(user.id, "x")).scope).toBe("full");
  });

  it("stops working when the owner's email leaves the list", async () => {
    const { auth, users, tokens } = setup();
    const user = await auth.signIn("you@example.com");
    if (!user) throw new Error("sign-in failed");
    const { token } = await auth.createToken(user.id, "x");
    const shrunk = createAuthService(tokens, users, {
      ...options,
      allowedEmails: ["me@example.com"],
    });
    expect(await shrunk.verifyToken(token)).toBeNull();
  });
});
