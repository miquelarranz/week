import { describe, expect, it } from "vitest";
import { addDays, isPastDate, todayIn, weekOf } from "./week";

describe("todayIn", () => {
  it("uses the Madrid calendar day, not UTC", () => {
    // 23:30 UTC on 1 Dec is already 2 Dec in Madrid (UTC+1).
    expect(todayIn(new Date("2026-12-01T23:30:00Z"))).toBe("2026-12-02");
    expect(todayIn(new Date("2026-12-01T22:30:00Z"))).toBe("2026-12-01");
  });
  it("follows summer time (UTC+2)", () => {
    expect(todayIn(new Date("2026-07-14T22:30:00Z"))).toBe("2026-07-15");
  });
  it("accepts another timezone", () => {
    expect(todayIn(new Date("2026-12-01T23:30:00Z"), "UTC")).toBe("2026-12-01");
  });
});

describe("addDays", () => {
  it("moves across month and year ends", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
  });
  it("rejects a date that does not exist", () => {
    expect(() => addDays("2026-02-30", 1)).toThrow();
    expect(() => addDays("nope", 1)).toThrow();
  });
});

describe("weekOf", () => {
  it("returns Monday to Sunday for a midweek day", () => {
    expect(weekOf("2026-12-02")).toEqual([
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
    ]);
  });
  it("keeps Sunday in the week that started on the previous Monday", () => {
    expect(weekOf("2026-12-06")[0]).toBe("2026-11-30");
    expect(weekOf("2026-12-07")[0]).toBe("2026-12-07");
  });
  it("has seven consecutive days across the spring DST change (29 Mar 2026)", () => {
    const week = weekOf("2026-03-29");
    expect(week[0]).toBe("2026-03-23");
    expect(week[6]).toBe("2026-03-29");
    expect(week).toHaveLength(7);
  });
  it("has seven consecutive days across the autumn DST change (25 Oct 2026)", () => {
    const week = weekOf("2026-10-25");
    expect(week[0]).toBe("2026-10-19");
    expect(week[6]).toBe("2026-10-25");
    expect(weekOf("2026-10-26")[0]).toBe("2026-10-26");
  });
  it("derives the week from the Madrid day right after the clock change", () => {
    // 30 Mar 00:30 CEST is 29 Mar 22:30 UTC: already Monday in Madrid.
    expect(weekOf(todayIn(new Date("2026-03-29T22:30:00Z")))[0]).toBe("2026-03-30");
    // 29 Mar 23:30 CEST is 21:30 UTC: still Sunday.
    expect(weekOf(todayIn(new Date("2026-03-29T21:30:00Z")))[0]).toBe("2026-03-23");
  });
});

describe("isPastDate", () => {
  it("is true only for days before today", () => {
    expect(isPastDate("2026-12-01", "2026-12-02")).toBe(true);
    expect(isPastDate("2026-12-02", "2026-12-02")).toBe(false);
    expect(isPastDate("2026-12-03", "2026-12-02")).toBe(false);
  });
});
