import { requireRole } from "@/lib/authz";
import { getSettings } from "@/lib/data/settings";
import { labelsFrom, messagesFrom } from "@/lib/invoice-text";
import { InvoiceSettingsForm } from "./form";

export const metadata = { title: "Invoice settings" };

export default async function InvoiceSettingsPage() {
  await requireRole("ADMIN");
  const s = await getSettings();
  return (
    <div className="max-w-3xl">
      <InvoiceSettingsForm labels={labelsFrom(s.invoiceLabels)} messages={messagesFrom(s.invoiceMessages)} from={s.mailFrom} s={{
        companyAddress: s.companyAddress ?? "", taxRegistrationNumber: s.taxRegistrationNumber ?? "", invoicePrefix: s.invoicePrefix, nextInvoiceNumber: s.nextInvoiceNumber, defaultPaymentTermDays: s.defaultPaymentTermDays,
        defaultTaxName: s.defaultTaxName, defaultTaxPercent: Number(s.defaultTaxPercent), defaultTax2Name: s.defaultTax2Name ?? "", defaultTax2Percent: s.defaultTax2Percent === null ? "" : Number(s.defaultTax2Percent),
        invoiceSubject: s.invoiceSubject ?? "", invoiceFooter: s.invoiceFooter ?? "", showTotalHours: s.showTotalHours, invoiceApprovalWarnings: s.invoiceApprovalWarnings, keepInvoicedOnDelete: s.keepInvoicedOnDelete,
      }} />
    </div>
  );
}
