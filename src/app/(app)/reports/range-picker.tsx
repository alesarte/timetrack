"use client";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { PRESETS } from "@/lib/ranges";

export function RangePicker({ preset, from, to }: { preset: string; from: string | null; to: string | null }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const go = (changes: Record<string, string | null>) => {
    const p = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(changes)) if (v) p.set(k, v); else p.delete(k);
    router.push(`${path}?${p.toString()}`);
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select aria-label="Date range" className="input w-auto" value={preset}
        onChange={(e) => go(e.target.value === "custom" ? { range: "custom", from: from ?? "", to: to ?? "" } : { range: e.target.value, from: null, to: null })}>
        {PRESETS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
      </select>
      {preset === "custom" && (
        <>
          <input type="date" aria-label="From" className="input w-auto" defaultValue={from ?? ""} onChange={(e) => e.target.value && go({ range: "custom", from: e.target.value })} />
          <span className="text-slate-500">to</span>
          <input type="date" aria-label="To" className="input w-auto" defaultValue={to ?? ""} onChange={(e) => e.target.value && go({ range: "custom", to: e.target.value })} />
        </>
      )}
    </div>
  );
}
