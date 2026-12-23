// Unit prices that change by date, and the CRA mileage rates. The CRA lists every year's rates on one page.
export const CRA_URL = "https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/payroll/benefits-allowances/automobile/automobile-motor-vehicle-allowances/automobile-allowance-rates.html";

/** `tierUnits` is how many units a person has each calendar year before `priceAfter` applies. */
export type DatedRate = { startsOn: string; unitPrice: number; tierUnits: number | null; priceAfter: number | null };

/** The rate in force on a date: the latest one that has started, else the category's own price. */
export function rateOn(date: string, rates: DatedRate[], fallback: number | null): DatedRate | null {
  const started = rates.filter((r) => r.startsOn <= date).sort((a, b) => (a.startsOn < b.startsOn ? 1 : -1));
  return started[0] ?? (fallback === null ? null : { startsOn: "", unitPrice: fallback, tierUnits: null, priceAfter: null });
}

/** The cost of some units, given how many the person already had that year. Units past the tier cost less. */
export function costOf(units: number, before: number, r: DatedRate): number {
  const full = r.tierUnits === null || r.priceAfter === null ? units : Math.min(units, Math.max(0, r.tierUnits - before));
  return Math.round((full * r.unitPrice + (units - full) * (r.priceAfter ?? r.unitPrice)) * 100) / 100;
}

/**
 * Reads a year's rates for the provinces from the CRA page: the first 5,000 km, then the rest.
 * Returns null unless the page clearly states both, so a changed page can never set a wrong rate.
 */
export function parseCraRate(html: string, year: number): { first: number; after: number } | null {
  const text = html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")
    .replace(/&cent;|&#162;|&#xa2;/gi, "¢").replace(/&nbsp;|&#160;/gi, " ").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ");
  const price = String.raw`(?:\$\s?(0?\.\d{2})|\b(\d{2})\s?(?:¢|cents))\s*(?:per|a|\/)\s*(?:kilomet(?:re|er)|km)s?`;
  const pattern = new RegExp(`${price}\\s*(?:for|on)?\\s*(?:the)?\\s*first\\s*5[, ]?000.{0,60}?${price}.{0,20}?after`, "i");
  const value = (dollars?: string, cents?: string) => (dollars ? Math.round(Number(dollars) * 100) / 100 : Number(cents) / 100);
  const found = new Map<string, { first: number; after: number }>();
  // Each year's rates follow that year's mention and end where another year begins.
  for (const m of text.matchAll(new RegExp(`\\b${year}\\b((?:(?!\\b20\\d{2}\\b).){0,500})`, "g"))) {
    const r = m[1].match(pattern);
    if (r) { const v = { first: value(r[1], r[2]), after: value(r[3], r[4]) }; found.set(`${v.first} ${v.after}`, v); }
  }
  if (found.size !== 1) return null;
  const [rate] = found.values();
  return rate.first >= 0.5 && rate.first <= 1.5 && rate.after < rate.first && rate.after >= 0.4 ? rate : null;
}
