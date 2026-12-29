import { describe, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { buildBreakdown, spread, type Work } from "../src/lib/breakdown";
import { column, xlsx } from "../src/lib/xlsx";

describe("spread", () => {
  it("always adds back up", () => {
    expect(spread(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(spread(-100, [1, 2]).reduce((a, b) => a + b, 0)).toBe(-100);
    expect(spread(5, [0, 0])).toEqual([0, 0]);
  });
});

describe("buildBreakdown", () => {
  const w = (o: Partial<Work>): Work => ({ project: "Roads", code: null, task: "General", person: "Ana", hours: 1, labour: 10000, expenses: 0, ...o });
  it("adds up each task within its project", () => {
    const b = buildBreakdown([w({ hours: 1.1 }), w({ hours: 2.2, person: "Bo" }), w({ task: "6-10 Bridge" }), w({ project: "Parks", task: "6-10 Bridge" }), w({ task: null, person: null, hours: 0, labour: 0, expenses: 5000 })], 0);
    expect(b.people).toEqual(["Ana", "Bo"]);
    expect(b.rows.map((r) => [r.project, r.task, r.totalHours, r.total])).toEqual([["Parks", "6-10 Bridge", 1, 100], ["Roads", "6-10 Bridge", 1, 100], ["Roads", "General", 3.3, 200], ["Roads", null, 0, 50]]);
    expect(b.totals).toMatchObject({ totalHours: 5.3, labour: 400, expenses: 50, total: 450 });
  });
  it("keeps other charges and discounts on their own line", () => {
    const b = buildBreakdown([w({}), w({ task: "Site" })], -2501);
    expect(b.other).toBe(-25.01);
    expect(b.totals.total).toBe(174.99);
  });
  it("keeps projects with the same name but different codes apart", () => {
    expect(buildBreakdown([w({ code: "A" }), w({ code: "B" })], 0).rows).toHaveLength(2);
  });
});

describe("xlsx", () => {
  it("writes text as text and formulas with their value", () => {
    const f = unzipSync(xlsx({ name: "A/B", widths: [10], rows: [[{ v: "=1+1 & <b>" }, { v: 3, f: "SUM(A1:A2)", s: "money" }]] }));
    const sheet = strFromU8(f["xl/worksheets/sheet1.xml"]);
    expect(sheet).toContain("=1+1 &amp; &lt;b&gt;</t>");
    expect(sheet).toContain("<f>SUM(A1:A2)</f><v>3</v>");
    expect(strFromU8(f["xl/workbook.xml"])).toContain('name="A B"');
    expect([column(0), column(25), column(26), column(52)]).toEqual(["A", "Z", "AA", "BA"]);
  });
});
