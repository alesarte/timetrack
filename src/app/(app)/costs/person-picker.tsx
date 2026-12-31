"use client";
import { useRouter } from "next/navigation";

/** Goes straight to one person's costs, keeping the dates being looked at. */
export function PersonPicker({ people, value, query }: { people: { id: string; name: string }[]; value: string; query: string }) {
  const router = useRouter();
  return (
    <label className="mb-4 block w-fit text-sm"><span className="label">Person</span>
      <select className="input w-auto min-w-56" value={value} onChange={(e) => router.push(`${e.target.value ? `/costs/people/${e.target.value}` : "/costs"}${query}`)}>
        <option value="">Everyone</option>
        {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </label>
  );
}
