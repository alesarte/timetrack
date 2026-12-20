import { describe, expect, it } from "vitest";
import { parseHours, formatHours, startOfWeek, addDays, liveHours } from "../src/lib/time";
import { resolveBillableRate } from "../src/lib/rates";

describe("parseHours", () => {
  it.each([
    ["1:30", 1.5], ["0:45", 0.75], ["1.5", 1.5], ["1,5", 1.5], [".25", 0.25],
    ["90m", 1.5], ["2h", 2], ["1h 15m", 1.25], ["", 0], ["8", 8],
  ])("%s -> %s", (input, expected) => expect(parseHours(input)).toBe(expected));
  it.each(["abc", "25", "-1", "1:75"])("rejects %s", (input) => expect(parseHours(input)).toBeNull());
});

describe("formatHours", () => {
  it("formats h:mm", () => expect(formatHours(1.5)).toBe("1:30"));
  it("formats decimal", () => expect(formatHours(1.5, "decimal")).toBe("1.50"));
  it("rounds minutes", () => expect(formatHours(0.999)).toBe("1:00"));
});

describe("weeks", () => {
  it("Monday start", () => expect(startOfWeek("2026-12-20", 1)).toBe("2026-12-14"));
  it("Sunday start", () => expect(startOfWeek("2026-12-20", 0)).toBe("2026-12-20"));
  it("crosses year end", () => expect(addDays("2026-12-31", 1)).toBe("2027-01-01"));
});

describe("liveHours", () => {
  it("adds running time", () => {
    const now = Date.UTC(2026, 0, 1, 10, 0);
    expect(liveHours({ hours: 1, timerStartedAt: new Date(Date.UTC(2026, 0, 1, 9, 30)) }, now)).toBe(1.5);
  });
});

describe("resolveBillableRate", () => {
  const base = { projectIsBillable: true, taskIsBillable: true, projectRate: 150, taskAssignmentRate: 120, taskDefaultRate: 100, userAssignmentRate: 175, userDefaultRate: 160 };
  it("project rate", () => expect(resolveBillableRate({ ...base, billBy: "PROJECT" }).rate).toBe(150));
  it("task rate", () => expect(resolveBillableRate({ ...base, billBy: "TASKS" }).rate).toBe(120));
  it("task default fallback", () => expect(resolveBillableRate({ ...base, billBy: "TASKS", taskAssignmentRate: null }).rate).toBe(100));
  it("person rate", () => expect(resolveBillableRate({ ...base, billBy: "PEOPLE" }).rate).toBe(175));
  it("non-billable task", () => expect(resolveBillableRate({ ...base, billBy: "PROJECT", taskIsBillable: false }).isBillable).toBe(false));
});
