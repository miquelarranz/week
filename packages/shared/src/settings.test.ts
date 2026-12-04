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
  it("requires the timezone field", () => {
    expect(updateSettingsInputSchema.safeParse({}).success).toBe(false);
  });
});
