// Reads the time off setup file: one item per line, first column says what it is.
import { isProvince, type Province } from "@/lib/leave";
import { parseISODate } from "@/lib/time";

export type SetupItem =
  | { kind: "work"; person: string; date: string; payType: "SALARIED" | "HOURLY"; weekly: number; yearly: number }
  | { kind: "opening"; person: string; date: string; hours: number; note: string }
  | { kind: "taken"; person: string; start: string; end: string; type: string; hours: number }
  | { kind: "negative"; person: string }
  | { kind: "province"; person: string; province: Province }
  | { kind: "holiday"; date: string; name: string; statutory: boolean }
  | { kind: "payday"; date: string };

const plain = (s: string) => s.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");

/** Splits one CSV line, allowing quoted values with commas. */
export function cells(line: string): string[] {
  const out: string[] = [];
  for (const m of line.matchAll(/(?:^|,)\s*(?:"((?:[^"]|"")*)"|([^,]*))/g)) out.push((m[1]?.replace(/""/g, '"') ?? m[2] ?? "").trim());
  return out;
}

export function parseSetup(text: string): { line: number; item?: SetupItem; error?: string }[] {
  const out: { line: number; item?: SetupItem; error?: string }[] = [];
  text.replace(/^\uFEFF/, "").split(/\r?\n/).forEach((raw, i) => {
    if (!raw.replace(/,/g, "").trim() || raw.trim().startsWith("#")) return;
    const c = cells(raw), line = i + 1;
    const date = (v = "") => { if (!/^20\d{2}-\d{2}-\d{2}$/.test(v)) throw new Error(`“${v}” isn't a date like 2026-11-01.`); const iso = parseISODate(v).toISOString().slice(0, 10); if (iso !== v) throw new Error(`“${v}” isn't a real date.`); return v; };
    const number = (v = "", min = 0) => { const n = Number(v); if (v === "" || !Number.isFinite(n) || n < min || n > 5000) throw new Error(`“${v}” isn't a number of hours.`); return n; };
    const need = (v = "", what: string) => { if (!v) throw new Error(`The ${what} is missing.`); return v; };
    try {
      let item: SetupItem;
      switch (plain(c[0])) {
        case "work": {
          const pay = plain(c[3] ?? "");
          if (pay !== "salaried" && pay !== "hourly") throw new Error("Say Salaried or Hourly.");
          item = { kind: "work", person: need(c[1], "name"), date: date(c[2]), payType: pay === "salaried" ? "SALARIED" : "HOURLY", weekly: number(c[4]), yearly: number(c[5] || "0") };
          break;
        }
        case "opening": item = { kind: "opening", person: need(c[1], "name"), date: date(c[2]), hours: number(c[3], -5000), note: c[4] || "Opening balance" }; break;
        case "taken": {
          item = { kind: "taken", person: need(c[1], "name"), start: date(c[2]), end: date(c[3]), type: need(c[4], "type of time off"), hours: number(c[5]) };
          if (item.end < item.start) throw new Error("The last day is before the first.");
          break;
        }
        case "negative": item = { kind: "negative", person: need(c[1], "name") }; break;
        case "province": {
          const province = (c[2] ?? "").toUpperCase();
          if (!isProvince(province)) throw new Error("Say AB or BC.");
          item = { kind: "province", person: need(c[1], "name"), province };
          break;
        }
        case "holiday": {
          const kind = plain(c[3] ?? "");
          if (kind !== "statutory" && kind !== "observed") throw new Error("Say Statutory or Observed.");
          item = { kind: "holiday", date: date(c[1]), name: need(c[2], "holiday's name"), statutory: kind === "statutory" };
          break;
        }
        case "payday": item = { kind: "payday", date: date(c[1]) }; break;
        default: throw new Error(`“${c[0]}” isn't something this can set up.`);
      }
      out.push({ line, item });
    } catch (e) {
      out.push({ line, error: e instanceof Error ? e.message : "Can't be read." });
    }
  });
  return out;
}

/** Matches a full name, or a first name only one person has, ignoring accents. */
export function findPerson<T extends { firstName: string; lastName: string }>(name: string, people: T[]): T | null {
  const n = plain(name);
  const full = people.filter((p) => plain(`${p.firstName} ${p.lastName}`) === n);
  if (full.length === 1) return full[0];
  const first = people.filter((p) => plain(p.firstName) === n);
  return first.length === 1 ? first[0] : null;
}
