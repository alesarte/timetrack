"use client";
import { useState, useTransition } from "react";
import { setArchived } from "../actions";

export function ArchiveButton({ id, name, archived }: { id: string; name: string; archived: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const ask = `Archive ${name}?\n\nIts history is kept, but only administrators will be able to see it, under Projects, Archived. Nobody can add time or expenses to it unless you restore it.`;
  return (
    <>
      <button type="button" className="btn-secondary" disabled={pending}
        onClick={() => (archived || confirm(ask)) && start(async () => setError((await setArchived(id, !archived)).error ?? null))}>
        {archived ? "Restore project" : "Archive"}
      </button>
      {error && <span role="alert" className="self-center text-sm text-red-700">{error}</span>}
    </>
  );
}
