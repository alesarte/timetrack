import { describe, expect, it } from "vitest";
import { holidayName, annualHours, holidayHours, showHours, leaveHours, leaveYearEnd, leaveYearLabel, leaveYearStart, ledger, standardHolidays, type LeaveInput, type Term } from "../src/lib/leave";

const salaried = (from: string, weekly: number, vacationDays: number): Term => ({ from, payType: "SALARIED", weeklyHours: weekly, vacationHours: (vacationDays * weekly) / 5 });
const hourly = (from: string, weekly = 10): Term => ({ from, payType: "HOURLY", weeklyHours: weekly, vacationHours: 0 });
const input = (terms: Term[], o: Partial<LeaveInput> = {}): LeaveInput => ({ terms, adjustments: [], startMonth: 11, carryoverDays: 5, payday: "2026-11-13", ...o });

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
  it("earns the hours a year that were entered", () => {
    expect(annualHours(salaried("2026-11-01", 35, 25))).toBe(175);
    expect(annualHours(salaried("2026-11-01", 24, 25))).toBeCloseTo(120);
    expect(annualHours(salaried("2026-11-01", 25, 20))).toBe(100);
  });
  it("adds 1/26 of the year each payday", () => {
    const i = input([salaried("2026-11-01", 35, 25)]);
    expect(ledger(i, [], "2026-11-12")!.earned).toBe(0);
    expect(ledger(i, [], "2026-11-13")!.earned).toBe(6.73);
    expect(ledger(i, [], "2026-12-22")!.earned).toBe(20.19);
  });
  it("any payday in the cycle gives the same answer", () => {
    for (const payday of ["2026-10-30", "2026-11-27", "2028-01-07"]) {
      expect(ledger(input([salaried("2026-11-01", 35, 25)], { payday }), [], "2026-12-22")!.earned).toBe(20.19);
    }
  });
  it("a year with 27 paydays still adds up to one year", () => {
    expect(ledger(input([salaried("2026-11-01", 35, 25)], { payday: "2026-11-01" }), [], "2027-10-31")!.earned).toBe(175);
  });
  it("works without a payday set", () => {
    const i = input([salaried("2026-11-01", 35, 25)], { payday: null });
    expect(ledger(i, [], "2026-11-13")!.earned).toBe(0);
    expect(ledger(i, [], "2026-11-14")!.earned).toBe(6.73);
  });
  it("earns exactly the yearly amount, leap years included", () => {
    expect(ledger(input([salaried("2026-11-01", 35, 25)]), [], "2027-10-31")!.earned).toBe(175);
    expect(ledger(input([salaried("2027-11-01", 35, 25)]), [], "2028-10-31")!.earned).toBe(175);
  });
  it("hourly people earn nothing", () => {
    expect(ledger(input([hourly("2026-11-01")]), [], "2027-10-31")).toMatchObject({ earned: 0, balance: 0 });
  });
  it("ignores vacation hours left on an hourly record", () => {
    expect(ledger(input([{ ...hourly("2026-11-01"), vacationHours: 70 }]), [], "2027-10-31")!.earned).toBe(0);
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
  it("a raise counts from the first payday after it starts", () => {
    const i = input([salaried("2026-11-01", 35, 20), salaried("2026-11-20", 35, 25)]);
    expect(ledger(i, [], "2026-11-27")!.earned).toBeCloseTo(140 / 26 + 175 / 26, 2);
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
  it("a week off is one week's hours, whichever days are worked", () => {
    expect(leaveHours({ ...base, start: "2026-12-07", end: "2026-12-11", terms: [salaried("2026-11-01", 24, 25)] })).toEqual({ days: 5, hours: 24 });
  });
  it("uses weekly capacity until someone is set up", () => {
    expect(leaveHours({ ...base, start: "2026-12-07", end: "2026-12-07", terms: [] })).toEqual({ days: 1, hours: 8 });
  });
});

describe("hours and days", () => {
  it("shows days in brackets at the person's average day", () => {
    expect(showHours(55.19, 7)).toBe("55.19h (7.9 days)");
    expect(showHours(4.8, 4.8)).toBe("4.8h (1 day)");
    expect(showHours(-39.31, 7)).toBe("-39.31h (-5.6 days)");
    expect(showHours(10, 0)).toBe("10h");
    expect(showHours(0, 7)).toBe("0h");
  });
});

describe("holiday hours", () => {
  it("gives salaried people an average day, weekends included", () => {
    expect(holidayHours("2026-12-25", [salaried("2026-11-01", 24, 25)], null)).toBe(4.8);
    expect(holidayHours("2026-12-26", [salaried("2026-11-01", 24, 25)], null)).toBe(4.8);
  });
  it("gives hourly people and people not set up none", () => {
    expect(holidayHours("2026-12-25", [hourly("2026-11-01")], null)).toBe(0);
    expect(holidayHours("2026-12-25", [], null)).toBe(0);
  });
  it("leaves out holidays before the start date", () => {
    expect(holidayHours("2026-11-11", [salaried("2026-11-01", 35, 25)], "2026-12-22")).toBe(0);
    expect(holidayHours("2026-12-25", [salaried("2026-11-01", 35, 25)], "2026-12-22")).toBe(7);
  });
});

describe("holidays", () => {
  it("marks Boxing Day as observed and the rest as statutory", () => {
    expect(standardHolidays(2027).filter((h) => !h.statutoryIn.includes("BC")).map((h) => h.name)).toEqual(["Boxing Day"]);
    expect(standardHolidays(2027).filter((h) => h.statutoryIn.includes("AB"))).toHaveLength(9);
    expect(holidayName("August holiday", "BC")).toBe("BC Day");
    expect(holidayName("August holiday", "AB")).toBe("Heritage Day");
  });

  it("falls on the right days", () => {
    const h = Object.fromEntries(standardHolidays(2027).map((x) => [x.name, x.date]));
    expect(h).toMatchObject({ "Family Day": "2027-02-15", "Good Friday": "2027-03-26", "Victoria Day": "2027-05-24", "August holiday": "2027-08-02", "Labour Day": "2027-09-06", Thanksgiving: "2027-10-11" });
    const g = Object.fromEntries(standardHolidays(2026).map((x) => [x.name, x.date]));
    expect(g).toMatchObject({ "Family Day": "2026-02-16", "Good Friday": "2026-04-03", "Victoria Day": "2026-05-18", "August holiday": "2026-08-03", "Labour Day": "2026-09-07", Thanksgiving: "2026-10-12" });
    expect(standardHolidays(2027)).toHaveLength(12);
  });
});
