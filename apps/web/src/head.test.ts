import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const html = readFileSync("index.html", "utf8");
const has = (re: RegExp) => expect(html).toMatch(re);

describe("document head", () => {
  it("links the favicons and the apple touch icon, and the files exist", () => {
    has(/<link rel="icon" href="\/favicon\.svg" type="image\/svg\+xml" \/>/);
    has(/<link rel="icon" href="\/favicon\.ico"/);
    has(/<link rel="apple-touch-icon" href="\/apple-touch-icon-v2\.png" \/>/);
    for (const f of ["favicon.svg", "favicon.ico", "apple-touch-icon-v2.png", "og-image.png"]) {
      expect(() => readFileSync(`public/${f}`)).not.toThrow();
    }
  });

  it("has the title, description and link preview metadata", () => {
    has(/<title>Week<\/title>/);
    has(/<meta name="description" content="A calm weekly planner" \/>/);
    has(/property="og:title" content="Week"/);
    has(/property="og:description" content="A calm weekly planner"/);
    has(/property="og:image" content="\/og-image\.png"/);
    has(/name="twitter:card" content="summary_large_image"/);
  });

  it("og image is 1200x630", () => {
    const png = readFileSync("public/og-image.png");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  });
});
