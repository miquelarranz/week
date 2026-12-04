import { describe, expect, it } from "vitest";
import {
  accessTokenSchema,
  createAccessTokenInputSchema,
  createdAccessTokenSchema,
  TOKEN_NAME_MAX_LENGTH,
} from "./auth";

const record = {
  id: "01900000-0000-7000-8000-00000000000a",
  name: "mcp",
  scope: "full",
  createdAt: "2026-12-02T10:00:00.000Z",
  revokedAt: null,
  lastUsedAt: null,
};

describe("access token schemas", () => {
  it("parses a token record and a creation response", () => {
    expect(accessTokenSchema.parse(record)).toEqual(record);
    expect(createdAccessTokenSchema.parse({ ...record, token: "wk_x" }).token).toBe("wk_x");
  });

  it("rejects a record with a bad id or without the secret on creation", () => {
    expect(accessTokenSchema.safeParse({ ...record, id: "nope" }).success).toBe(false);
    expect(createdAccessTokenSchema.safeParse(record).success).toBe(false);
  });

  it("defaults the scope to full and rejects an unknown one", () => {
    expect(createAccessTokenInputSchema.parse({ name: "a" }).scope).toBe("full");
    expect(createAccessTokenInputSchema.parse({ name: "a", scope: "capture" }).scope).toBe(
      "capture",
    );
    expect(createAccessTokenInputSchema.safeParse({ name: "a", scope: "admin" }).success).toBe(
      false,
    );
  });

  it("trims names and rejects empty or oversized ones", () => {
    expect(createAccessTokenInputSchema.parse({ name: "  mcp " }).name).toBe("mcp");
    expect(createAccessTokenInputSchema.safeParse({ name: "  " }).success).toBe(false);
    expect(
      createAccessTokenInputSchema.safeParse({ name: "a".repeat(TOKEN_NAME_MAX_LENGTH + 1) })
        .success,
    ).toBe(false);
  });
});
