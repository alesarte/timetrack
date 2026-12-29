import { describe, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { buildBreakdown, spread, type BreakdownInput } from "../src/lib/breakdown";
import { column, xlsx } from "../src/lib/xlsx";

const input = (o: Partial<BreakdownInput> = {}): BreakdownInput => ({
  projects: [{ id: "g", code: null, name: "General" }, { id: "a", code: "2-20", name: "Bridge" }, { id: "b", code: "1-10", name: "Arena" }, { id: "c", code: null, name: "Trail" }],
  shares: { general: ["g"], shares: { a: 30000, b: 10000 } },
  hours: [{ projectId: "g", person: "Ana", hours: 4 }, { projectId: "a", person: "Ana", hours: 2 }, { projectId: "c", person: "Bo", hours: 1 }],
  labour: new Map([["g", 40000], ["a", 20000], ["c", 10000]]), expenses: new Map(), other: 3500, ...o,
});

describe("spread", () => {
  it("always adds back up", () => {
    expect(spread(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(spread(-100, [1, 2]).reduce((a, b) => a + b, 0)).toBe(-100);
    expect(spread(5, [0, 0])).toEqual([0, 0]);
  });
});

describe("buildBreakdown", () => {
  it("shares general work by consulting value and keeps the invoice total", () => {
    const b = buildBreakdown(input());
    expect(b.sharedBy).toBe("value");
    expect(b.rows.map((r) => [r.name, r.totalHours, r.labour])).toEqual([["Arena", 1, 100], ["Bridge", 5, 500], ["Trail", 1, 100]]);
    expect(b.rows.map((r) => r.other)).toEqual([5, 25, 5]);
    expect(b.totals.total).toBe(735);
  });

  it("falls back to each project's hours, then leaves general work on its own line", () => {
    const byHours = buildBreakdown(input({ shares: { general: ["g"], shares: {} } }));
    expect(byHours.sharedBy).toBe("hours");
    expect(byHours.rows.find((r) => r.name === "Bridge")!.totalHours).toBe(4.67);
    const alone = buildBreakdown(input({ shares: { general: ["g"], shares: {} }, hours: [{ projectId: "g", person: "Ana", hours: 4 }], labour: new Map([["g", 40000]]) }));
    expect(alone.sharedBy).toBeNull();
    expect(alone.rows.map((r) => r.name)).toEqual(["General"]);
    expect(alone.totals.total).toBe(435);
  });

  it("takes a discount off in proportion", () => {
    const b = buildBreakdown(input({ other: -7000 }));
    expect(b.totals.other).toBe(-70);
    expect(b.totals.total).toBe(630);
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
