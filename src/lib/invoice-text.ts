// The wording on invoices and in the emails that carry them. Settings hold only what differs from these.

export const LABELS = {
  title: "INVOICE", from: "From", to: "Invoice for", number: "Invoice ID", po: "PO number", issued: "Issue date", due: "Due date", period: "Service period",
  taxNumber: "GST/HST number", description: "Description", quantity: "Quantity", price: "Unit price", amount: "Amount", subtotal: "Subtotal", discount: "Discount",
  total: "Total", payments: "Payments", owing: "Amount due", hours: "Total hours", notes: "Notes", paid: "PAID", page: "Page",
} as const;
export type LabelKey = keyof typeof LABELS;
export type Labels = Record<LabelKey, string>;
export const LABEL_NAMES: Record<LabelKey, string> = {
  title: "Document title", from: "From", to: "Invoice for", number: "Invoice ID", po: "PO number", issued: "Issue date", due: "Due date", period: "Service period",
  taxNumber: "Tax registration", description: "Description", quantity: "Quantity", price: "Unit price", amount: "Amount", subtotal: "Subtotal", discount: "Discount",
  total: "Total", payments: "Payments", owing: "Amount due", hours: "Total hours", notes: "Notes", paid: "Paid stamp", page: "Page number",
};
const own = (saved: unknown) => (saved && typeof saved === "object" ? (saved as Record<string, unknown>) : {});
export const labelsFrom = (saved: unknown): Labels => Object.fromEntries(Object.entries(LABELS).map(([k, v]) => [k, typeof own(saved)[k] === "string" && own(saved)[k] ? own(saved)[k] : v])) as Labels;

export const MESSAGE_KINDS = { invoice: "Invoice", reminder: "Reminder", thanks: "Thank you" } as const;
export type MessageKind = keyof typeof MESSAGE_KINDS;
export type Message = { subject: string; body: string };
export const MESSAGES: Record<MessageKind, Message> = {
  invoice: {
    subject: "Invoice #%invoice_id% from %company_name%",
    body: "Hello Payables,\n\nPlease find invoice %invoice_id% attached.\n\nInvoice ID: %invoice_id%\nIssue date: %invoice_issue_date%\nClient: %invoice_client%\nAmount: %invoice_amount%\nDue: %invoice_due_date%\n\nThank you,\n%company_name%",
  },
  reminder: {
    subject: "Reminder: invoice #%invoice_id% from %company_name%",
    body: "Hello Payables,\n\nThis is a reminder about invoice %invoice_id%, which was due on %invoice_due_date%. The amount still owing is %invoice_balance%. A copy is attached.\n\nIf you have already paid it, please disregard this message.\n\nThank you,\n%company_name%",
  },
  thanks: {
    subject: "Payment received for invoice #%invoice_id%",
    body: "Hello,\n\nWe have received your payment for invoice %invoice_id%.\n\nThank you,\n%company_name%",
  },
};
export const VARIABLES = {
  invoice_id: "Invoice ID", company_name: "Our company", invoice_client: "Client", invoice_issue_date: "Issue date", invoice_due_date: "Due date",
  invoice_amount: "Invoice total", invoice_balance: "Amount still owing", invoice_po_number: "PO number", invoice_subject: "Invoice subject",
} as const;
export type Values = Record<keyof typeof VARIABLES, string>;

export function messagesFrom(saved: unknown): Record<MessageKind, Message> {
  const pick = (k: MessageKind): Message => { const m = own(own(saved)[k]); return { subject: typeof m.subject === "string" && m.subject ? m.subject : MESSAGES[k].subject, body: typeof m.body === "string" && m.body ? m.body : MESSAGES[k].body }; };
  return { invoice: pick("invoice"), reminder: pick("reminder"), thanks: pick("thanks") };
}
/** Swaps %names% for this invoice's details. Anything unknown stays as typed, so a mistake is easy to see. */
export const fill = (text: string, values: Values) => text.replace(/%([a-z_]+)%/g, (all, k: string) => (Object.hasOwn(values, k) ? values[k as keyof Values] : all));
