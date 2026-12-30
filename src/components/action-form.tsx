"use client";
import { useActionState, useEffect, useRef, useTransition } from "react";
import type { FormState } from "@/lib/form";

/** A form bound to a server action that returns { error } or { ok }. */
export function ActionForm(props: {
  action: (prev: FormState, fd: FormData) => Promise<FormState>;
  children: React.ReactNode;
  className?: string;
  submitLabel?: string;
  /** Shown after saving, and the form is cleared for the next one. */
  successMessage?: string;
  /** Shown after saving, with what was typed left in place. */
  savedMessage?: string;
  extraButtons?: React.ReactNode;
}) {
  const [state, formAction, pending] = useActionState(props.action, undefined);
  const ref = useRef<HTMLFormElement>(null);
  const [, startTransition] = useTransition();

  // React resets a form after every <form action> submit, which would wipe
  // what the person typed when the server reports an error. Submitting through
  // onSubmit keeps their input; it is cleared only after a successful save.
  useEffect(() => {
    if (state?.ok && props.successMessage) ref.current?.reset();
  }, [state, props.successMessage]);

  return (
    <form
      ref={ref}
      className={props.className}
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => formAction(fd));
      }}
    >
      {props.children}
      {state?.error && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{state.error}</p>}
      {state?.ok && props.successMessage && <p className="mt-4 rounded-lg bg-green-50 p-3 text-sm text-green-700">{props.successMessage}</p>}
      {state?.ok && props.savedMessage && !pending && <p role="status" className="mt-4 rounded-lg bg-green-50 p-3 text-sm text-green-700">{props.savedMessage}</p>}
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
