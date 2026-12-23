"use client";
import { useState } from "react";

type Theme = "system" | "light" | "dark";
const YEAR = 60 * 60 * 24 * 365;
const choices: [Theme, string, string][] = [["system", "Match my computer", "Follows your computer's setting"], ["light", "Light", ""], ["dark", "Dark", ""]];

function applyTheme(t: Theme) {
  if (t === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  document.cookie = `tt-theme=${t === "system" ? "" : t}; path=/; max-age=${t === "system" ? 0 : YEAR}; samesite=lax`;
}

/** Each person's own light or dark choice, kept in their browser. */
export function Appearance({ saved }: { saved: Theme }) {
  const [theme, setTheme] = useState(saved);
  const pick = (t: Theme) => { setTheme(t); applyTheme(t); };
  return (
    <fieldset className="card max-w-3xl p-5">
      <legend className="sr-only">Light or dark mode</legend>
      <h2 className="font-bold">Light or dark mode</h2>
      <p className="mb-3 text-sm text-slate-500">Applies to you, on this computer. It changes as soon as you choose.</p>
      <div className="grid gap-2 sm:grid-cols-3">
        {choices.map(([v, label, sub]) => (
          <label key={v} className={`cursor-pointer rounded-md border p-3 ${theme === v ? "border-brand-500 bg-brand-50" : "border-slate-300"}`}>
            <input type="radio" name="theme" value={v} checked={theme === v} onChange={() => pick(v)} className="mr-2" />
            <span className="font-semibold">{label}</span>
            {sub && <span className="block pl-5 text-[13px] text-slate-500">{sub}</span>}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
