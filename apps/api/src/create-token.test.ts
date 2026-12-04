import { describe, expect, it } from "vitest";
import { parseTokenArgs } from "./create-token";

describe("parseTokenArgs", () => {
  it("joins the words into the name", () => {
    expect(parseTokenArgs(["my", "laptop"])).toEqual({ name: "my laptop", email: undefined });
  });

  it("reads --email anywhere, with a space or an equals sign", () => {
    expect(parseTokenArgs(["mcp", "--email", "a@x.com"])).toEqual({
      name: "mcp",
      email: "a@x.com",
    });
    expect(parseTokenArgs(["--email=a@x.com", "mcp"])).toEqual({ name: "mcp", email: "a@x.com" });
  });

  it("fails when --email has no value", () => {
    expect(() => parseTokenArgs(["mcp", "--email"])).toThrow("--email needs an address");
  });
});
