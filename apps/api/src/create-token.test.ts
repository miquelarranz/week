import { describe, expect, it } from "vitest";
import { parseTokenArgs } from "./create-token";

describe("parseTokenArgs", () => {
  it("joins the words into the name", () => {
    expect(parseTokenArgs(["my", "laptop"])).toEqual({
      name: "my laptop",
      email: undefined,
      scope: "full",
    });
  });

  it("reads --email anywhere, with a space or an equals sign", () => {
    expect(parseTokenArgs(["mcp", "--email", "a@x.com"])).toEqual({
      name: "mcp",
      email: "a@x.com",
      scope: "full",
    });
    expect(parseTokenArgs(["--email=a@x.com", "mcp"])).toEqual({
      name: "mcp",
      email: "a@x.com",
      scope: "full",
    });
  });

  it("fails when --email has no value", () => {
    expect(() => parseTokenArgs(["mcp", "--email"])).toThrow("--email needs an address");
  });

  it("reads --scope with a space or an equals sign", () => {
    expect(parseTokenArgs(["phone", "--scope", "capture"]).scope).toBe("capture");
    expect(parseTokenArgs(["--scope=capture", "phone"])).toMatchObject({
      name: "phone",
      scope: "capture",
    });
  });

  it("rejects an invalid or missing scope", () => {
    expect(() => parseTokenArgs(["x", "--scope", "admin"])).toThrow("--scope must be");
    expect(() => parseTokenArgs(["x", "--scope"])).toThrow("--scope must be");
  });
});
