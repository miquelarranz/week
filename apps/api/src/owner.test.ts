import { describe, expect, it } from "vitest";
import { loadOwnerId, nameFromEmail, resolveAllowedEmails, resolveOwnerEmail } from "./owner";
import { MemoryUserStore } from "./store/user-store.memory";

describe("resolveOwnerEmail", () => {
  it("takes the first of ALLOWED_EMAILS, trimmed and lower-cased", () => {
    expect(resolveOwnerEmail({ ALLOWED_EMAILS: " Me@Example.com , b@example.com" })).toBe(
      "me@example.com",
    );
  });

  it("accepts a comma separated list in ALLOWED_EMAIL too", () => {
    expect(resolveAllowedEmails({ ALLOWED_EMAIL: "A@x.com, b@x.com" })).toEqual([
      "a@x.com",
      "b@x.com",
    ]);
  });

  it("prefers ALLOWED_EMAILS over ALLOWED_EMAIL", () => {
    expect(
      resolveOwnerEmail({ ALLOWED_EMAILS: "a@example.com", ALLOWED_EMAIL: "b@example.com" }),
    ).toBe("a@example.com");
  });

  it("falls back to ALLOWED_EMAIL, also when the list is blank", () => {
    expect(resolveOwnerEmail({ ALLOWED_EMAIL: "B@Example.com" })).toBe("b@example.com");
    expect(resolveOwnerEmail({ ALLOWED_EMAILS: " , ", ALLOWED_EMAIL: "b@example.com" })).toBe(
      "b@example.com",
    );
  });

  it("fails with a clear error when no owner is configured", () => {
    expect(() => resolveOwnerEmail({})).toThrow("No owner email configured");
    expect(() => resolveOwnerEmail({ ALLOWED_EMAILS: "", ALLOWED_EMAIL: "  " })).toThrow(
      "No owner email configured",
    );
  });

  it("rejects an address that is not an email", () => {
    expect(() => resolveOwnerEmail({ ALLOWED_EMAIL: "nope" })).toThrow("not a valid address");
  });
});

describe("loadOwnerId", () => {
  it("returns the owner's id, matching the email case-insensitively", async () => {
    const store = new MemoryUserStore();
    store.add({ id: "u1", email: "Me@Example.com", name: "me" });
    expect(await loadOwnerId(store, "me@example.com")).toBe("u1");
  });

  it("fails clearly when the release has not created the owner", async () => {
    await expect(loadOwnerId(new MemoryUserStore(), "me@example.com")).rejects.toThrow(
      "run the release command",
    );
  });
});

describe("nameFromEmail", () => {
  it("uses the part before the @", () => {
    expect(nameFromEmail("miquel@example.com")).toBe("miquel");
  });
});

describe("resolveAllowedEmails", () => {
  it("lists every entry lower-cased without duplicates", () => {
    expect(resolveAllowedEmails({ ALLOWED_EMAILS: "A@x.com,b@x.com, a@x.com" })).toEqual([
      "a@x.com",
      "b@x.com",
    ]);
  });

  it("rejects an invalid entry", () => {
    expect(() => resolveAllowedEmails({ ALLOWED_EMAILS: "a@x.com,nope" })).toThrow("nope");
  });
});
