// How a Timetrack invoice or payment is written for QuickBooks Online. No network or database here, so it can be tested.
import { cents } from "@/lib/invoice-math";

export type Codes = { serviceItemId: string; expenseItemId: string; taxCodeId: string; taxCode2Id: string | null; noTaxCodeId: string };
export type QbInvoiceInput = {
  number: string; poNumber: string | null; issueDate: string; dueDate: string; notes: string | null; discountPercent: number | null;
  /** Set only when it isn't the company's own currency. */
  currency: string | null;
  lines: { kind: string; description: string; quantity: number; unitPrice: number; amount: number; taxed: boolean; taxed2: boolean }[];
};

export function invoicePayload(inv: QbInvoiceInput, customerId: string, codes: Codes) {
  if (inv.number.length > 21) throw new Error("QuickBooks takes invoice numbers of 21 characters or fewer.");
  const taxFor = (l: { taxed: boolean; taxed2: boolean }) => {
    if (!l.taxed && !l.taxed2) return codes.noTaxCodeId;
    if (!l.taxed2) return codes.taxCodeId;
    if (!codes.taxCode2Id) throw new Error("Choose the QuickBooks tax code for the second tax, under Connections.");
    return codes.taxCode2Id;
  };
  return {
    DocNumber: inv.number, TxnDate: inv.issueDate, DueDate: inv.dueDate, CustomerRef: { value: customerId }, GlobalTaxCalculation: "TaxExcluded",
    ...(inv.currency ? { CurrencyRef: { value: inv.currency } } : {}),
    ...(inv.notes ? { CustomerMemo: { value: inv.notes.slice(0, 1000) } } : {}),
    PrivateNote: `From Timetrack${inv.poNumber ? `. PO number ${inv.poNumber}` : ""}`,
    Line: [
      ...inv.lines.map((l) => ({
        DetailType: "SalesItemLineDetail", Amount: l.amount, Description: l.description.slice(0, 4000),
        SalesItemLineDetail: { ItemRef: { value: l.kind === "EXPENSE" ? codes.expenseItemId : codes.serviceItemId }, Qty: l.quantity, UnitPrice: l.unitPrice, TaxCodeRef: { value: taxFor(l) } },
      })),
      ...(inv.discountPercent ? [{ DetailType: "DiscountLineDetail", DiscountLineDetail: { PercentBased: true, DiscountPercent: inv.discountPercent } }] : []),
    ],
    ...(inv.discountPercent ? { ApplyTaxAfterDiscount: true } : {}),
  };
}

/** One payment, spread over every invoice it covers. */
export function paymentPayload(customerId: string, date: string, note: string | null, parts: { invoiceId: string; amount: number }[], currency: string | null) {
  return {
    CustomerRef: { value: customerId }, TxnDate: date, TotalAmt: parts.reduce((s, p) => s + cents(p.amount), 0) / 100,
    ...(currency ? { CurrencyRef: { value: currency } } : {}),
    PrivateNote: `From Timetrack${note ? `. ${note}` : ""}`.slice(0, 4000),
    Line: parts.map((p) => ({ Amount: p.amount, LinkedTxn: [{ TxnId: p.invoiceId, TxnType: "Invoice" }] })),
  };
}

/** Quotes a value for QuickBooks' query language. */
export const quote = (v: string) => `'${v.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
