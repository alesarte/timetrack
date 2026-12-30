import { describe, it, expect } from "vitest";
import { addDisbursements, buildLines, computeTotals, displayStatus, formatInvoiceNumber, priceDisbursements, type TimeItem, type ExpenseItem } from "../src/lib/invoice-math";

const t = (o: Partial<TimeItem>): TimeItem => ({
  id: Math.random().toString(36).slice(2), projectId: "p1", project: "Tower", task: "Design", person: "Ana Lee",
  date: "2027-01-04", hours: 1, rate: 150, notes: null, ...o,
});
const x = (o: Partial<ExpenseItem>): ExpenseItem => ({
  id: Math.random().toString(36).slice(2), projectId: "p1", project: "Tower", category: "Mileage", person: "Ana Lee",
  date: "2027-01-04", amount: 10, notes: null, ...o,
});

describe("buildLines", () => {
  it("summarises time per project and keeps different rates on separate lines", () => {
    const lines = buildLines([t({ hours: 1.5 }), t({ hours: 2.25 }), t({ hours: 1, rate: 120 })], [], "project", "none");
    expect(lines).toHaveLength(2);
    const a = lines.find((l) => l.unitPrice === 150)!;
    expect(a.quantity).toBe(3.75);
    expect(a.amount).toBe(562.5);
    expect(a.timeIds).toHaveLength(2);
    expect(a.description).toBe("Tower (Jan 4, 2027)");
    expect(lines.find((l) => l.unitPrice === 120)!.amount).toBe(120);
  });

  it("groups per task and per person", () => {
    const items = [t({ task: "Design" }), t({ task: "Review", person: "Bo Chan" }), t({ task: "Design", person: "Bo Chan", date: "2027-01-08" })];
    const byTask = buildLines(items, [], "task", "none");
    expect(byTask.map((l) => l.description).sort()).toEqual(["Tower: Design (Jan 4, 2027 – Jan 8, 2027)", "Tower: Review (Jan 4, 2027)"]);
    expect(buildLines(items, [], "person", "none")).toHaveLength(2);
  });

  it("detailed mode makes one line per entry, with notes on a second line", () => {
    const lines = buildLines([t({ notes: "Site visit" }), t({})], [], "detailed", "none");
    expect(lines).toHaveLength(2);
    expect(lines.some((l) => l.description.endsWith("\nSite visit"))).toBe(true);
  });

  it("adds hours without floating-point drift", () => {
    const lines = buildLines(Array.from({ length: 10 }, () => t({ hours: 0.1, rate: 33.33 })), [], "project", "none");
    expect(lines[0].quantity).toBe(1);
    expect(lines[0].amount).toBe(33.33);
  });

  it("summarises expenses by category and leaves time out when asked", () => {
    const lines = buildLines([t({})], [x({ amount: 10.1 }), x({ amount: 20.2 }), x({ category: "Meals", amount: 5 })], "none", "category");
    expect(lines).toHaveLength(2);
    expect(lines.every((l) => l.kind === "EXPENSE" && l.quantity === 1)).toBe(true);
    expect(lines.find((l) => l.description.includes("Mileage"))!.amount).toBe(30.3);
  });

  it("returns nothing when both are excluded", () => {
    expect(buildLines([t({})], [x({})], "none", "none")).toEqual([]);
  });
});

describe("computeTotals", () => {
  const line = (quantity: number, unitPrice: number, taxed = true, taxed2 = false) => ({ quantity, unitPrice, taxed, taxed2 });

  it("applies one tax to taxed lines only", () => {
    const r = computeTotals({ lines: [line(10, 150), line(1, 200, false)], taxPercent: 13, tax2Percent: null, discountPercent: null });
    expect(r).toMatchObject({ subtotal: 1700, taxAmount: 195, tax2Amount: 0, discountAmount: 0, total: 1895 });
  });

  it("applies the discount before tax", () => {
    const r = computeTotals({ lines: [line(1, 1000)], taxPercent: 13, tax2Percent: null, discountPercent: 10 });
    expect(r).toMatchObject({ subtotal: 1000, discountAmount: 100, taxAmount: 117, total: 1017 });
  });

  it("handles two taxes such as GST and PST", () => {
    const r = computeTotals({ lines: [line(3, 33.33, true, true)], taxPercent: 5, tax2Percent: 7, discountPercent: null });
    expect(r.subtotal).toBe(99.99);
    expect(r.taxAmount).toBe(5);
    expect(r.tax2Amount).toBe(7);
    expect(r.total).toBe(111.99);
  });

  it("rounds each line to the cent", () => {
    const r = computeTotals({ lines: [line(0.33, 10), line(1.5, 0.333)], taxPercent: null, tax2Percent: null, discountPercent: null });
    expect(r.lineAmounts).toEqual([3.3, 0.5]);
    expect(r.subtotal).toBe(3.8);
  });

  it("allows a credit line that reduces the subtotal", () => {
    const r = computeTotals({ lines: [line(1, 500), line(1, -100)], taxPercent: 13, tax2Percent: null, discountPercent: null });
    expect(r.total).toBe(452);
  });
});

describe("displayStatus", () => {
  const base = { dueDate: "2027-02-01", total: 100, paid: 0 };
  it("flags overdue and partly paid invoices", () => {
    expect(displayStatus({ ...base, status: "OPEN" }, "2027-01-15").label).toBe("Open");
    expect(displayStatus({ ...base, status: "OPEN", paid: 40 }, "2027-01-15").label).toBe("Partly paid");
    expect(displayStatus({ ...base, status: "OPEN" }, "2027-02-02").label).toBe("Overdue");
    expect(displayStatus({ ...base, status: "PAID" }, "2027-02-02").label).toBe("Paid");
    expect(displayStatus({ ...base, status: "CLOSED" }, "2027-02-02").label).toBe("Written off");
  });
});

it("pads invoice numbers", () => {
  expect(formatInvoiceNumber("INV-", 7)).toBe("INV-0007");
  expect(formatInvoiceNumber("", 12345)).toBe("12345");
});

describe("disbursements", () => {
  const line = (kind: string, unitPrice: number, quantity = 1, ofLabour: number | null = null) => ({ kind, unitPrice, quantity, ofLabour });
  const make = (p: number) => line("PRODUCT", 0, 1, p);

  it("goes between the labour and the expenses, and counts labour only", () => {
    const lines = addDisbursements([line("SERVICE", 150, 10), line("SERVICE", 99.99, 3), line("EXPENSE", 400)], make, 5);
    expect(lines.map((l) => l.kind)).toEqual(["SERVICE", "SERVICE", "PRODUCT", "EXPENSE"]);
    expect(lines[2]).toMatchObject({ quantity: 1, unitPrice: 90 }); // 5% of 1,799.97 is 89.9985
  });
  it("counts credits against labour, but not products", () => {
    expect(priceDisbursements([line("SERVICE", 1000), line("SERVICE", -200), line("PRODUCT", 500), make(5)])[3].unitPrice).toBe(40);
  });
  it("follows the labour when it changes, and leaves ordinary lines alone", () => {
    const before = [line("SERVICE", 100), line("PRODUCT", 12.34), make(2.5)];
    expect(priceDisbursements(before).map((l) => l.unitPrice)).toEqual([100, 12.34, 2.5]);
    expect(priceDisbursements([line("SERVICE", 200), ...before.slice(1)])[2].unitPrice).toBe(5);
  });
});
