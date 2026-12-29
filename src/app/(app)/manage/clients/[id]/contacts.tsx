"use client";
import { useRef } from "react";
import { ActionForm } from "@/components/action-form";
import { addContact, deleteContact } from "../../actions";

export function ContactForm({ clientId }: { clientId: string }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div ref={ref}>
      <ActionForm action={addContact.bind(null, clientId)} submitLabel="Add contact" successMessage="Contact added." className="grid grid-cols-2 gap-2">
        <input name="firstName" placeholder="First name" required className="input" />
        <input name="lastName" placeholder="Last name" className="input" />
        <input name="email" type="email" placeholder="Email" className="input" />
        <input name="phone" placeholder="Phone" className="input" />
        <input name="title" placeholder="Title" className="input col-span-2" />
      </ActionForm>
    </div>
  );
}

export function DeleteContactButton({ id }: { id: string }) {
  return (
    <button className="btn-danger-link ml-auto" onClick={() => confirm("Remove this contact?") && deleteContact(id)}>Remove</button>
  );
}
