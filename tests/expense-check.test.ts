import { describe, expect, it } from "vitest";
import { buildRequest, record, rules, usable, type Facts, type Past, type Verdict } from "@/lib/expense-check/core";

const f = (o: Partial<Facts> = {}): Facts => ({ date: "2027-01-05", today: "2027-01-06", project: "Bridge", projectId: "b", category: "Mileage", categoryId: "km", perUnit: "km", amount: 70, units: 91, notes: "Site visit", billable: true, reimbursable: true, hasReceipt: false, projectBillable: true, canReimburse: true, ...o });
const p = (o: Partial<Past> = {}): Past => ({ own: true, date: "2026-12-01", project: "Bridge", projectId: "b", category: "Mileage", categoryId: "km", amount: 50, notes: "Trip", billable: true, projectBillable: true, reimbursable: true, ...o });
const many = (n: number, o: Partial<Past> = {}) => Array.from({ length: n }, () => p(o));
const about = (x: Facts, past: Past[]) => rules(x, past).map((q) => q.about);

describe("checking an expense against what usually happens", () => {
  it("says nothing when it fits", () => {
    expect(rules(f(), many(5))).toEqual([]);
    expect(rules(f(), [])).toEqual([]);
  });
  it("asks when the client nearly always pays, or never does", () => {
    const [q] = rules(f({ billable: false }), [...many(9), p({ billable: false })]);
    expect(q).toEqual({ about: "billable", now: false, ask: "9 of the last 10 mileage expenses on this project were charged to the client. Should the client pay for this one?" });
    expect(about(f(), many(3, { billable: false }))).toEqual(["billable"]);
    expect(about(f({ billable: false }), [...many(3), ...many(2, { billable: false })])).toEqual([]);
    expect(about(f({ billable: false }), many(2))).toEqual([]);
  });
  it("falls back to other client projects, leaving out internal ones", () => {
    expect(about(f({ billable: false }), many(8, { projectId: "x" }))).toEqual(["billable"]);
    expect(about(f(), many(8, { projectId: "x", billable: false, projectBillable: false }))).toEqual([]);
  });
  it("doesn't ask about the client on an internal project", () => {
    expect(about(f({ projectBillable: false, billable: false }), many(9))).toEqual([]);
  });
  it("asks when nobody would pay for it", () => {
    expect(about(f({ perUnit: null, hasReceipt: true, billable: false, reimbursable: false }), [])).toEqual(["billable"]);
  });
  it("asks when the person's own habit on being paid back differs", () => {
    expect(about(f({ reimbursable: false }), many(4))).toEqual(["reimbursable"]);
    expect(about(f(), many(4, { reimbursable: false }))).toEqual(["reimbursable"]);
    expect(about(f(), many(4, { reimbursable: false, own: false }))).toEqual([]);
    expect(about(f(), many(9, { reimbursable: null }))).toEqual([]);
  });
  it("asks about unclaimed mileage until someone often leaves it unclaimed", () => {
    expect(about(f({ reimbursable: false }), [])).toEqual(["reimbursable"]);
    expect(about(f({ reimbursable: false }), [...many(3), ...many(2, { reimbursable: false })])).toEqual([]);
    expect(about(f({ reimbursable: false, canReimburse: false }), [])).toEqual([]);
  });
  it("asks about a missing receipt, a double entry and a future date", () => {
    expect(about(f({ perUnit: null, date: "2027-02-01" }), [p({ date: "2027-02-01", amount: 70 })])).toEqual(["receipt", "duplicate", "date"]);
    expect(about(f(), [p({ date: "2027-01-05", amount: 70, own: false })])).toEqual([]);
  });
});

describe("Claude's questions", () => {
  const v = (...questions: Verdict["questions"]): Verdict => ({ questions });
  it("drops repeats, empty ones, and advice to do what is already chosen", () => {
    const out = usable(v({ about: "billable", ask: "Client?", should_be: "yes" }, { about: "reimbursable", ask: " Company \n card? ", should_be: "no" }, { about: "reimbursable", ask: "Again?", should_be: "no" }, { about: "receipt", ask: "Receipt?", should_be: "unsure" }, { about: "notes", ask: " ", should_be: "unsure" }), f(), []);
    expect(out).toEqual([{ about: "reimbursable", now: true, ask: "Company card?" }]);
    expect(usable(v({ about: "billable", ask: "x?", should_be: "no" }), f(), [{ about: "billable", ask: "asked" }])).toEqual([]);
    expect(usable(v({ about: "billable", ask: "x?", should_be: "yes" }), f({ projectBillable: false, billable: false }), [])).toEqual([]);
  });
  it("never sends a colleague's notes", () => {
    const text = buildRequest(f(), [p({ notes: "mine" }), p({ own: false, notes: "private to someone else" })]);
    expect(text).toContain("mine");
    expect(text).not.toContain("someone else");
    expect(text).toContain("Mileage on this project: 2, of which billable 2");
  });
  it("records only answers that still match what was saved", () => {
    expect(record([{ about: "billable", now: false, ask: "Client?" }, { about: "receipt", ask: "Receipt?" }], f({ billable: false }))).toEqual(["Client? Answer: Don't charge the client.", "Receipt? Answer: There's no receipt."]);
    expect(record([{ about: "billable", now: false, ask: "Client?" }], f())).toEqual([]);
  });
});
