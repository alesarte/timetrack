// How dates, times and money are written, chosen by the company in Settings.
// Shared by the server and the browser: getSettings() sets it on one side and AppShell on the other.

export type Display = { date: "words" | "mdy" | "dmy" | "ymd"; clock24: boolean; currency: CurrencyFormat; number: NumberFormat };
export const CURRENCY_FORMATS = { before: "$345", after: "345$", "code-after": "345 CAD", "code-before": "CAD 345", "before-code": "$345 CAD", "code-before-symbol": "CAD $345", "after-code": "345$ CAD", "code-after-symbol": "CAD 345$" } as const;
export const NUMBER_FORMATS = { comma: "1,234.56", dot: "1.234,56", apostrophe: "1'234.56", space: "1 234,56" } as const;
export const DATE_FORMATS = { words: "Apr 25, 2026", mdy: "04/25/2026", dmy: "25/04/2026", ymd: "2026-04-25" } as const;
export type CurrencyFormat = keyof typeof CURRENCY_FORMATS;
export type NumberFormat = keyof typeof NUMBER_FORMATS;

const STANDARD: Display = { date: "words", clock24: false, currency: "before", number: "comma" };
const store = globalThis as unknown as { timetrackDisplay?: Display };
export const display = () => store.timetrackDisplay ?? STANDARD;

const pick = <T extends object>(all: T, v: string, fallback: keyof T) => (Object.hasOwn(all, v) ? v : fallback) as keyof T;
export const displayFrom = (s: { dateFormat: string; clock24: boolean; currencyFormat: string; numberFormat: string }): Display => ({
  date: pick(DATE_FORMATS, s.dateFormat, "words"), clock24: s.clock24, currency: pick(CURRENCY_FORMATS, s.currencyFormat, "before"), number: pick(NUMBER_FORMATS, s.numberFormat, "comma"),
});
export function setDisplay(d: Display) { store.timetrackDisplay = d; }

const MARKS: Record<NumberFormat, [string, string]> = { comma: [",", "."], dot: [".", ","], apostrophe: ["'", "."], space: [" ", ","] };

export function money(n: number, currency = "CAD", d = display()) {
  const parts = new Intl.NumberFormat("en-CA", { style: "currency", currency, currencyDisplay: "symbol" }).formatToParts(Math.abs(n));
  const symbol = parts.find((p) => p.type === "currency")?.value ?? currency;
  const [group, point] = MARKS[d.number];
  const digits = parts.filter((p) => ["integer", "group", "decimal", "fraction"].includes(p.type)).map((p) => (p.type === "group" ? group : p.type === "decimal" ? point : p.value)).join("");
  const text = {
    before: `${symbol}${digits}`, after: `${digits}${symbol}`, "code-after": `${digits} ${currency}`, "code-before": `${currency} ${digits}`,
    "before-code": `${symbol}${digits} ${currency}`, "code-before-symbol": `${currency} ${symbol}${digits}`, "after-code": `${digits}${symbol} ${currency}`, "code-after-symbol": `${currency} ${digits}${symbol}`,
  }[d.currency];
  // Rounding can turn a tiny negative into zero, which has no sign.
  return n < 0 && /[1-9]/.test(digits) ? `-${text}` : text;
}

/** A time of day, given hours and minutes on the 24-hour clock. */
export function clock(hour: number, minute = 0, d = display()) {
  const mm = String(minute).padStart(2, "0");
  return d.clock24 ? `${String(hour).padStart(2, "0")}:${mm}` : `${hour % 12 || 12}:${mm} ${hour < 12 ? "am" : "pm"}`;
}

/** Sidebar colours. All are dark enough for white text. */
export const NAV_COLORS = { tarn: ["Tarn", "#244c5a"], night: ["Night", "#14262d"], alpenglow: ["Alpenglow", "#9a4a17"], moss: ["Moss", "#3f4f22"], spruce: ["Spruce", "#1d5a42"], lake: ["Lake", "#1f5f8b"], dusk: ["Dusk", "#5b3a78"], berry: ["Berry", "#8c2f39"], slate: ["Slate", "#46505a"] } as const;
export const navColor = (key: string) => NAV_COLORS[pick(NAV_COLORS, key, "tarn")][1];
