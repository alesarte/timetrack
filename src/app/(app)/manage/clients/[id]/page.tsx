import { notFound } from "next/navigation";
import Link from "next/link";
import { db } from "@/lib/db";
import { ClientForm } from "../client-form";
import { ContactForm, DeleteContactButton } from "./contacts";

export default async function ClientPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const client = await db.client.findUnique({
    where: { id },
    include: { contacts: { orderBy: { firstName: "asc" } }, projects: { orderBy: { name: "asc" } } },
  });
  if (!client) notFound();
  return (
    <div>
      <Link href="/manage/clients" className="mb-3 inline-block text-sm text-brand-700 hover:underline">← All clients</Link>
      <h2 className="mb-5 text-xl font-bold">{client.name}</h2>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card p-5">
          <h3 className="mb-3 font-bold">Details</h3>
          <ClientForm client={client} />
        </div>
        <div className="space-y-6">
          <div className="card p-5">
            <h3 className="mb-3 font-bold">Contacts</h3>
            <ul className="mb-4 divide-y divide-slate-100">
              {client.contacts.map((c) => (
                <li key={c.id} className="flex items-center gap-2 py-2 text-sm">
                  <div>
                    <div className="font-medium">{c.firstName} {c.lastName} {c.title && <span className="text-slate-500">· {c.title}</span>}</div>
                    <div className="text-slate-500">{[c.email, c.phone].filter(Boolean).join(" · ")}</div>
                  </div>
                  <DeleteContactButton id={c.id} />
                </li>
              ))}
              {client.contacts.length === 0 && <li className="py-2 text-sm text-slate-500">No contacts. Invoices are emailed to contacts.</li>}
            </ul>
            <ContactForm clientId={client.id} />
          </div>
          <div className="card p-5">
            <h3 className="mb-3 font-bold">Projects</h3>
            <ul className="space-y-1 text-sm">
              {client.projects.map((p) => (
                <li key={p.id}><Link className="text-brand-700 hover:underline" href={`/projects/${p.id}`}>{p.name}</Link>{!p.isActive && " (archived)"}</li>
              ))}
              {client.projects.length === 0 && <li className="text-slate-500">No projects yet.</li>}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
