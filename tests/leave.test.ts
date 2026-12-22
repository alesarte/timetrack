import { describe, expect, it } from "vitest";
import { annualHours, leaveHours, leaveYearEnd, leaveYearLabel, leaveYearStart, ledger, standardHolidays, standardWeek, type LeaveInput, type Term } from "../src/lib/leave";

const salaried = (from: string, weekly: number, vacationDays: number): Term => ({ from, payType: "SALARIED", dayHours: standardWeek(weekly), vacationDays });
const hourly = (from: string, weekly = 10): Term => ({ from, payType: "HOURLY", dayHours: standardWeek(weekly), vacationDays: 0 });
const input = (terms: Term[], o: Partial<LeaveInput> = {}): LeaveInput => ({ terms, adjustments: [], startMonth: 11, carryoverDays: 5, ...o });

describe("leave year", () => {
  it("runs from the chosen month", () => {
    expect(leaveYearStart("2026-10-31", 11)).toBe("2025-11-01");
    expect(leaveYearStart("2026-11-01", 11)).toBe("2026-11-01");
    expect(leaveYearEnd("2026-12-22", 11)).toBe("2027-10-31");
    expect(leaveYearLabel("2026-12-22", 11)).toBe("2026–27");
    expect(leaveYearLabel("2026-12-22", 1)).toBe("2026");
  });
});

describe("earning", () => {
  it("turns days a year into hours using a fifth of the week", () => {
    expect(annualHours(salaried("2026-11-01", 35, 25))).toBe(175);
    expect(annualHours(salaried("2026-11-01", 24, 25))).toBeCloseTo(120);
    expect(annualHours(salaried("2026-11-01", 25, 20))).toBe(100);
  });
  it("adds time at the end of every second week", () => {
    const i = input([salaried("2026-11-01", 35, 25)]);
    expect(ledger(i, [], "2026-11-13")!.earned).toBe(0);
    expect(ledger(i, [], "2026-11-14")!.earned).toBe(6.73);
    expect(ledger(i, [], "2026-11-28")!.earned).toBe(13.46);
  });
  it("earns exactly the yearly amount, leap years included", () => {
    expect(ledger(input([salaried("2026-11-01", 35, 25)]), [], "2027-10-31")!.earned).toBe(175);
    expect(ledger(input([salaried("2027-11-01", 35, 25)]), [], "2028-10-31")!.earned).toBe(175);
  });
  it("hourly people earn nothing", () => {
    expect(ledger(input([hourly("2026-11-01")]), [], "2027-10-31")).toMatchObject({ earned: 0, balance: 0 });
  });
  it("ignores vacation days left on an hourly record", () => {
    expect(ledger(input([{ ...hourly("2026-11-01"), vacationDays: 20 }]), [], "2027-10-31")!.earned).toBe(0);
  });
  it("moving to hourly keeps what was earned and stops there", () => {
    const i = input([salaried("2026-11-01", 35, 26), hourly("2026-11-29")]);
    expect(ledger(i, [], "2026-12-31")!.balance).toBe(14);
    expect(ledger(i, [], "2027-06-30")!.balance).toBe(14);
  });
  it("moving to salaried starts earning from that day", () => {
    const i = input([hourly("2026-11-01"), salaried("2026-11-15", 35, 26)]);
    expect(ledger(i, [], "2026-11-14")!.earned).toBe(0);
    expect(ledger(i, [], "2026-11-28")!.earned).toBe(7);
  });
  it("a raise partway through a period counts from the day it starts", () => {
    // 8 days at 20 days a year, then 6 days at 25.
    const i = input([salaried("2026-11-01", 35, 20), salaried("2026-11-09", 35, 25)]);
    expect(ledger(i, [], "2026-11-14")!.earned).toBeCloseTo((8 * 140 + 6 * 175) / 364, 2);
  });
  it("needs working terms first", () => {
    expect(ledger(input([]), [], "2026-12-01")).toBeNull();
    expect(ledger(input([salaried("2027-01-01", 35, 25)]), [], "2026-12-01")).toBeNull();
  });
});

describe("balance and carryover", () => {
  const t = [salaried("2026-11-01", 35, 25)];
  it("counts the opening balance and time used", () => {
    const i = input(t, { adjustments: [{ date: "2026-11-01", hours: 35 }] });
    expect(ledger(i, [{ start: "2026-11-10", hours: 14 }], "2026-11-14")).toMatchObject({ adjusted: 35, used: 14, earned: 6.73, balance: 27.73 });
  });
  it("carries at most five days", () => {
    expect(ledger(input(t), [], "2027-11-01")).toMatchObject({ yearStart: "2027-11-01", carriedOver: 35, lapsed: 140, earned: 0, balance: 35 });
  });
  it("carries less than the limit in full", () => {
    expect(ledger(input(t), [{ start: "2027-07-05", hours: 161 }], "2027-11-01")).toMatchObject({ carriedOver: 14, lapsed: 0 });
  });
  it("carries time owed in full", () => {
    expect(ledger(input(t), [{ start: "2027-07-05", hours: 245 }], "2027-11-01")).toMatchObject({ carriedOver: -70, lapsed: 0 });
  });
  it("sizes the limit by the hours the person works", () => {
    expect(ledger(input([salaried("2026-11-01", 24, 25)]), [], "2027-11-01")!.carriedOver).toBe(24);
  });
  it("can have no limit", () => {
    expect(ledger(input(t, { carryoverDays: null }), [], "2027-11-01")!.carriedOver).toBe(175);
  });
});

describe("hours in a request", () => {
  const base = { fallbackWeekly: 40, holidays: [] as string[] };
  it("skips weekends and holidays", () => {
    // Thu Dec 24 to Mon Dec 28, Christmas Day off.
    expect(leaveHours({ ...base, start: "2026-12-24", end: "2026-12-28", terms: [salaried("2026-11-01", 35, 25)], holidays: ["2026-12-25", "2026-12-26"] })).toEqual({ days: 2, hours: 14 });
  });
  it("follows the days someone works", () => {
    const t: Term = { from: "2026-11-01", payType: "SALARIED", dayHours: [8, 8, 8, 0, 0, 0, 0], vacationDays: 25 };
    expect(leaveHours({ ...base, start: "2026-12-07", end: "2026-12-11", terms: [t] })).toEqual({ days: 3, hours: 24 });
  });
  it("takes part days", () => {
    expect(leaveHours({ ...base, start: "2026-12-07", end: "2026-12-07", terms: [], hoursPerDay: 3.5 })).toEqual({ days: 1, hours: 3.5 });
  });
});

describe("holidays", () => {
  it("falls on the right days", () => {
    const h = Object.fromEntries(standardHolidays(2027).map((x) => [x.name, x.date]));
    expect(h).toMatchObject({ "Family Day": "2027-02-15", "Good Friday": "2027-03-26", "Victoria Day": "2027-05-24", "August holiday": "2027-08-02", "Labour Day": "2027-09-06", Thanksgiving: "2027-10-11" });
    const g = Object.fromEntries(standardHolidays(2026).map((x) => [x.name, x.date]));
    expect(g).toMatchObject({ "Family Day": "2026-02-16", "Good Friday": "2026-04-03", "Victoria Day": "2026-05-18", "August holiday": "2026-08-03", "Labour Day": "2026-09-07", Thanksgiving: "2026-10-12" });
    expect(standardHolidays(2027)).toHaveLength(12);
  });
});
