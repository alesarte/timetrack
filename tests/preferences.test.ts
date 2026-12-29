import { afterEach, describe, expect, it } from "vitest";
import { clock, money, setDisplay, type Display } from "../src/lib/display";
import { lockedThrough, reminderNow } from "../src/lib/deadline";
import { fill, labelsFrom, messagesFrom, MESSAGES } from "../src/lib/invoice-text";
import { resolveRange } from "../src/lib/ranges";
import { roundHours } from "../src/lib/rounding";
import { formatDate, formatDateShort } from "../src/lib/time";

const standard: Display = { date: "words", clock24: false, currency: "before", number: "comma" };
afterEach(() => setDisplay(standard));

describe("dates, times and money", () => {
  it("writes money every way on offer", () => {
    const all = (d: Partial<Display>) => money(1234.5, "CAD", { ...standard, ...d });
    expect(all({})).toBe("$1,234.50");
    expect(all({ currency: "after", number: "space" })).toBe("1 234,50$");
    expect(all({ currency: "code-before-symbol", number: "dot" })).toBe("CAD $1.234,50");
    expect(all({ currency: "before-code", number: "apostrophe" })).toBe("$1'234.50 CAD");
    expect(money(-3)).toBe("-$3.00");
    expect(money(-0.001)).toBe("$0.00");
  });
  it("follows the chosen date and clock", () => {
    setDisplay({ ...standard, date: "mdy", clock24: true });
    expect([formatDate("2027-01-04"), formatDateShort("2027-01-04"), clock(17)]).toEqual(["01/04/2027", "01/04", "17:00"]);
    expect(clock(0, 5, standard)).toBe("12:05 am");
  });
});

describe("rounding", () => {
  it("rounds to the nearest step, or always up", () => {
    expect([roundHours(1.1, 15, false), roundHours(1.13, 15, false), roundHours(1.02, 15, true), roundHours(1.25, 15, true), roundHours(1.1, 0, true)]).toEqual([1, 1.25, 1.25, 1.25, 1.1]);
  });
});

describe("timesheet deadline", () => {
  const rules = { defaultTimezone: "America/Toronto", weekStartsOn: 1, deadlineEvery: "month", deadlineHour: 17, autoLock: true, lockAfterDays: 0, remind: true, remindBeforeHours: 24, remindAfterHours: 24 };
  it("locks a month only once its deadline has passed, in the company's time zone", () => {
    expect(lockedThrough(rules, new Date("2027-01-31T21:30:00Z"))).toBe("2026-12-31"); // 4:30 pm
    expect(lockedThrough(rules, new Date("2027-01-31T22:30:00Z"))).toBe("2027-01-31"); // 5:30 pm
    expect(lockedThrough({ ...rules, lockAfterDays: 2 }, new Date("2027-02-01T00:30:00Z"))).toBe("2026-12-31");
    expect(lockedThrough({ ...rules, autoLock: false }, new Date("2027-02-01T00:30:00Z"))).toBeNull();
  });
  it("reminds in the day before and the day after", () => {
    expect(reminderNow(rules, new Date("2027-01-30T12:00:00Z"))).toBeNull();
    expect(reminderNow(rules, new Date("2027-01-31T12:00:00Z"))).toMatchObject({ stage: "before", period: { to: "2027-01-31" } });
    expect(reminderNow(rules, new Date("2027-02-01T12:00:00Z"))?.stage ?? null).toBeNull(); // 24 hours after comes later
    expect(reminderNow(rules, new Date("2027-02-02T12:00:00Z"))).toMatchObject({ stage: "after", period: { to: "2027-01-31" } });
  });
});

describe("fiscal years", () => {
  it("starts in the company's month", () => {
    expect(resolveRange("this-fiscal-year", "2027-01-04", 1, undefined, undefined, 11)).toMatchObject({ from: "2026-11-01", to: "2027-10-31" });
    expect(resolveRange("last-fiscal-year", "2026-12-01", 1, undefined, undefined, 11)).toMatchObject({ from: "2025-11-01", to: "2026-10-31" });
    expect(resolveRange("this-fiscal-year", "2027-01-04", 1)).toMatchObject({ from: "2027-01-01", to: "2027-12-31" });
  });
});

describe("invoice wording", () => {
  it("fills in details and leaves mistakes visible", () => {
    const v = { invoice_id: "A1", company_name: "Us", invoice_client: "Them", invoice_issue_date: "", invoice_due_date: "", invoice_amount: "$5", invoice_balance: "", invoice_po_number: "", invoice_subject: "" };
    expect(fill("%invoice_id% for %invoice_client%, %oops% 5%", v)).toBe("A1 for Them, %oops% 5%");
  });
  it("uses saved wording where there is some", () => {
    expect(messagesFrom({ invoice: { subject: "Hi", body: "" } }).invoice).toEqual({ subject: "Hi", body: MESSAGES.invoice.body });
    expect(labelsFrom({ title: "BILL", junk: 1 }).title).toBe("BILL");
    expect(labelsFrom(null).title).toBe("INVOICE");
  });
});
