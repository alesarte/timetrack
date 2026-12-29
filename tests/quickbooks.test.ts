import { describe, expect, it } from "vitest";
import { invoicePayload, paymentPayload, quote } from "../src/lib/quickbooks";

const codes = { serviceItemId: "1", expenseItemId: "2", taxCodeId: "5", taxCode2Id: null, noTaxCodeId: "9" };
const line = { kind: "SERVICE", description: "Work", quantity: 1.5, unitPrice: 100, amount: 150, taxed: true, taxed2: false };
const inv = { number: "A0001", poNumber: "77", issueDate: "2027-01-31", dueDate: "2027-03-02", notes: null, discountPercent: null, currency: null, lines: [line, { ...line, kind: "EXPENSE", taxed: false }] };

describe("QuickBooks invoices", () => {
  it("maps items and tax codes line by line", () => {
    const p = invoicePayload(inv, "42", codes);
    expect(p).toMatchObject({ DocNumber: "A0001", TxnDate: "2027-01-31", CustomerRef: { value: "42" }, GlobalTaxCalculation: "TaxExcluded" });
    expect(p.Line.map((l) => "SalesItemLineDetail" in l && [l.SalesItemLineDetail.ItemRef.value, l.SalesItemLineDetail.TaxCodeRef.value])).toEqual([["1", "5"], ["2", "9"]]);
    expect(p).not.toHaveProperty("CurrencyRef");
  });
  it("adds a discount before tax", () => {
    expect(invoicePayload({ ...inv, discountPercent: 10 }, "42", codes)).toMatchObject({ ApplyTaxAfterDiscount: true, Line: [{}, {}, { DiscountLineDetail: { DiscountPercent: 10 } }] });
  });
  it("stops when it can't be sent correctly", () => {
    expect(() => invoicePayload({ ...inv, lines: [{ ...line, taxed2: true }] }, "42", codes)).toThrow("second tax");
    expect(() => invoicePayload({ ...inv, number: "x".repeat(22) }, "42", codes)).toThrow("21");
  });
  it("links one payment to every invoice it covers, to the cent", () => {
    const p = paymentPayload("42", "2027-02-01", "Cheque", [{ invoiceId: "a", amount: 0.1 }, { invoiceId: "b", amount: 0.2 }], null);
    expect(p.TotalAmt).toBe(0.3);
    expect(p.Line.map((l) => l.LinkedTxn[0].TxnId)).toEqual(["a", "b"]);
  });
  it("escapes names in searches", () => expect(quote("O'Brien \\ Co")).toBe("'O\\'Brien \\\\ Co'"));
});
