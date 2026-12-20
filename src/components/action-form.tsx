"use client";
import { useActionState } from "react";
import type { FormState } from "@/lib/form";

/** A form bound to a server action that returns { error } or { ok }. */
export function ActionForm(props: {
  action: (prev: FormState, fd: FormData) => Promise<FormState>;
  children: React.ReactNode;
  className?: string;
  submitLabel?: string;
  successMessage?: string;
  extraButtons?: React.ReactNode;
}) {
  const [state, formAction, pending] = useActionState(props.action, undefined);
  return (
    <form action={formAction} className={props.className}>
      {props.children}
      {state?.error && <p className="mt-4 rounded-md bg-red-50 p-3 text-sm text-red-700">{state.error}</p>}
      {state?.ok && props.successMessage && <p className="mt-4 rounded-md bg-green-50 p-3 text-sm text-green-700">{props.successMessage}</p>}
      {props.submitLabel && (
        <div className="mt-5 flex items-center gap-2">
          <button className="btn-primary" disabled={pending}>{pending ? "Saving…" : props.submitLabel}</button>
          {props.extraButtons}
        </div>
      )}
    </form>
  );
}

export function Field(props: { label: string; children: React.ReactNode; hint?: string; className?: string }) {
  return (
    <div className={props.className}>
      <label className="label">{props.label}</label>
      {props.children}
      {props.hint && <p className="mt-1 text-xs text-slate-500">{props.hint}</p>}
    </div>
  );
}
