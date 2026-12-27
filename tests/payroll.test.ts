import { describe, expect, it } from "vitest";
import { leaveWithin, payPeriod, previousMonth } from "../src/lib/payroll";
import type { Term } from "../src/lib/leave";

const terms: Term[] = [{ from: "2026-11-01", payType: "SALARIED", weeklyHours: 35, vacationHours: 175 }];
const who = { terms, fallbackWeekly: 40, holidays: ["2027-01-01"] };

describe("pay periods", () => {
  it("uses the calendar month", () => {
    expect(payPeriod("month", "2027-02-17", "2026-11-13")).toEqual({ kind: "month", from: "2027-02-01", to: "2027-02-28", previous: "2027-01-31", next: "2027-03-01" });
    expect(previousMonth("2027-01-05")).toMatchObject({ from: "2026-12-01", to: "2026-12-31" });
  });
  it("uses two weeks ending on payday, before and after the known payday", () => {
    expect(payPeriod("two-weeks", "2027-01-04", "2026-11-13")).toMatchObject({ from: "2026-12-26", to: "2027-01-08" });
    expect(payPeriod("two-weeks", "2027-01-08", "2026-11-13").to).toBe("2027-01-08");
    expect(payPeriod("two-weeks", "2027-01-09", "2026-11-13").from).toBe("2027-01-09");
    expect(payPeriod("two-weeks", "2026-10-20", "2026-11-13").to).toBe("2026-10-30");
  });
  it("falls back to the month when no payday is known", () => expect(payPeriod("two-weeks", "2027-01-04", null).kind).toBe("month"));
});

describe("time off across the end of a period", () => {
  it("splits the hours by working day, leaving out holidays, and loses nothing", () => {
    const r = { start: "2026-12-30", end: "2027-01-05", hours: 28 };
    expect(leaveWithin(r, "2026-12-01", "2026-12-31", who)).toBe(14);
    expect(leaveWithin(r, "2027-01-01", "2027-01-31", who)).toBe(14);
  });
  it("adds up exactly when the hours don't divide evenly", () => {
    const r = { start: "2027-01-28", end: "2027-02-02", hours: 10 };
    expect(leaveWithin(r, "2027-01-01", "2027-01-31", who) + leaveWithin(r, "2027-02-01", "2027-02-28", who)).toBe(10);
  });
  it("keeps a part day as it was booked", () => expect(leaveWithin({ start: "2027-01-06", end: "2027-01-06", hours: 3 }, "2027-01-01", "2027-01-31", who)).toBe(3));
  it("ignores time off outside the period", () => expect(leaveWithin({ start: "2027-02-06", end: "2027-02-06", hours: 3 }, "2027-01-01", "2027-01-31", who)).toBe(0));
});
