import { describe, expect, it } from "vitest";
import { csvCell, toCsv } from "../src/lib/csv";
import { resolveRange } from "../src/lib/ranges";

describe("csv", () => {
  it("quotes commas and quotes", () => expect(csvCell('a, "b"')).toBe('"a, ""b"""'));
  it("blocks formulas", () => expect(csvCell("=HYPERLINK(\"http://x\")")).toBe("\"'=HYPERLINK(\"\"http://x\"\")\""));
  it("blocks + - @ prefixes", () => { expect(csvCell("+1")).toBe("'+1"); expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)"); expect(csvCell("-2")).toBe("'-2"); });
  it("keeps real numbers numeric, including negatives", () => expect(csvCell(-2.5)).toBe("-2.5"));
  it("handles newlines", () => expect(csvCell("a\nb")).toBe('"a\nb"'));
  it("formats booleans and nulls", () => { expect(csvCell(true)).toBe("Yes"); expect(csvCell(null)).toBe(""); });
  it("adds BOM and CRLF", () => expect(toCsv(["A"], [[1]])).toBe("\uFEFFA\r\n1\r\n"));
});

describe("resolveRange (today 2026-12-20, Monday weeks)", () => {
  const r = (p: string, f?: string, t?: string) => { const x = resolveRange(p, "2026-12-20", 1, f, t); return [x.from, x.to]; };
  it("this week", () => expect(r("this-week")).toEqual(["2026-12-14", "2026-12-20"]));
  it("last week", () => expect(r("last-week")).toEqual(["2026-12-07", "2026-12-13"]));
  it("this month", () => expect(r("this-month")).toEqual(["2026-12-01", "2026-12-31"]));
  it("last month", () => expect(r("last-month")).toEqual(["2026-11-01", "2026-11-30"]));
  it("this quarter", () => expect(r("this-quarter")).toEqual(["2026-10-01", "2026-12-31"]));
  it("last quarter", () => expect(r("last-quarter")).toEqual(["2026-07-01", "2026-09-30"]));
  it("last year", () => expect(r("last-year")).toEqual(["2025-01-01", "2025-12-31"]));
  it("all time", () => expect(r("all")).toEqual([null, null]));
  it("custom swaps reversed dates", () => expect(r("custom", "2026-05-31", "2026-05-01")).toEqual(["2026-05-01", "2026-05-31"]));
  it("bad input falls back to this month", () => expect(r("nonsense")).toEqual(["2026-12-01", "2026-12-31"]));
  it("January's last month is December", () => expect(resolveRange("last-month", "2027-01-15", 1).from).toBe("2026-12-01"));
});
