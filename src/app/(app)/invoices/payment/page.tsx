import { requireRole } from "@/lib/authz";
import { listInvoices } from "@/lib/data/invoices";
import { todayIn } from "@/lib/time";
import { PageHeader } from "@/components/ui";
import { PaymentForm } from "./form";

export const metadata = { title: "Record a payment" };

export default async function PaymentPage({ searchParams }: { searchParams: Promise<{ invoice?: string }> }) {
  const user = await requireRole("ADMIN"), { invoice } = await searchParams;
  const open = (await listInvoices({ status: "OPEN" })).reverse();
  return (
    <div className="max-w-3xl">
      <PageHeader title="Record a payment" back={{ href: "/invoices", label: "Invoices" }} />
      <PaymentForm today={todayIn(user.timezone)} start={invoice ?? null} invoices={open.map((i) => ({ id: i.id, number: i.number, client: i.client, clientId: i.clientId, currency: i.currency, due: i.dueDate, balance: Math.round((i.total - i.paid) * 100) / 100 }))} />
    </div>
  );
}
