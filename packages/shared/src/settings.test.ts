import { describe, expect, it } from "vitest";
import { supportedTimezones, timezoneSchema, updateSettingsInputSchema } from "./settings";

describe("timezone", () => {
  it("accepts IANA zones", () => {
    for (const zone of ["Europe/Madrid", "America/New_York", "Asia/Kolkata", "UTC"]) {
      expect(timezoneSchema.safeParse(zone).success).toBe(true);
    }
  });
  it("rejects empty, unknown, wrong-case and non-string values", () => {
    for (const zone of ["", "Mars/Olympus", "europe/madrid", "+02:00", " Europe/Madrid", 3, null]) {
      expect(timezoneSchema.safeParse(zone).success).toBe(false);
    }
  });
  it("lists zones sorted, including the default", () => {
    const zones = supportedTimezones();
    expect(zones).toContain("Europe/Madrid");
    expect(zones).toEqual([...zones].sort());
  });
});

describe("updateSettingsInputSchema", () => {
  it.each([{ timezone: "UTC" }, { theme: "fjord" }, { timezone: "UTC", theme: "paper" }])(
    "accepts %j",
    (body) => {
      expect(updateSettingsInputSchema.safeParse(body).success).toBe(true);
    },
  );
  it.each([{}, { theme: "neon" }, { theme: 3 }, { timezone: "Mars/Olympus" }])(
    "refuses %j",
    (body) => {
      expect(updateSettingsInputSchema.safeParse(body).success).toBe(false);
    },
  );
});
