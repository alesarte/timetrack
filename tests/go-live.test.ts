import { describe, expect, it } from "vitest";
import { addMonths } from "@/lib/time";
import { earned, progressLine } from "@/lib/fees";
import { costOf, parseCraRate, rateOn } from "@/lib/mileage";
import { mostSimilar, splitCode, type Candidate } from "@/lib/similar";
import { cells, findPerson, parseSetup } from "@/lib/setup";

describe("months", () => {
  it("keeps the day, or uses the last one in a shorter month", () => {
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonths("2026-12-15", 1)).toBe("2027-01-15");
    expect(addMonths("2027-01-04", -1)).toBe("2026-12-04");
    expect(addMonths("2027-03-31", -13)).toBe("2026-02-28");
  });
});

describe("fixed fees by earned value", () => {
  const p = { id: "p", name: "Lookout" };
  const stage = (o = {}) => ({ id: "s", name: "Start-up", value: 4000.55, percent: 0, invoiced: 0, ...o });
  it("bills percent complete, less what was billed before", () => {
    expect(earned(4000.55, 60)).toBe(2400.33);
    expect(progressLine(p, stage(), 60)).toMatchObject({ amount: 2400.33, stageId: "s", quantity: 1 });
    expect(progressLine(p, stage({ invoiced: 2400.33 }), 100)!.amount).toBe(1600.22);
  });
  it("adds up to exactly the fee when finished", () => {
    let invoiced = 0;
    for (const pct of [33.33, 66.67, 90, 100]) invoiced = Math.round((invoiced + progressLine(p, stage({ value: 1000.01, invoiced }), pct)!.amount) * 100) / 100;
    expect(invoiced).toBe(1000.01);
  });
  it("bills nothing twice and refuses to go backwards", () => {
    expect(progressLine(p, stage({ invoiced: 2400.33 }), 60)).toBeNull();
    expect(() => progressLine(p, stage({ invoiced: 2400.33 }), 40)).toThrow(/already invoiced/);
    expect(() => progressLine(p, stage(), 101)).toThrow(/between 0 and 100/);
  });
});

describe("mileage", () => {
  const r = (startsOn: string, unitPrice: number, priceAfter: number) => ({ startsOn, unitPrice, tierUnits: 5000, priceAfter });
  const rates = [r("2027-01-01", 0.77, 0.71), r("2026-01-01", 0.73, 0.67)];
  it("uses the rate for the expense's own date", () => {
    expect(rateOn("2026-12-31", rates, 0.5)!.unitPrice).toBe(0.73);
    expect(rateOn("2027-01-01", rates, 0.5)!.unitPrice).toBe(0.77);
    expect(rateOn("2025-06-01", rates, 0.5)!.unitPrice).toBe(0.5);
    expect(rateOn("2025-06-01", [], null)).toBeNull();
  });
  it("drops to the lower price after 5,000 km", () => {
    expect(costOf(100, 0, rates[0])).toBe(77);
    expect(costOf(100, 4950, rates[0])).toBe(74); // 50 at .77, 50 at .71
    expect(costOf(100, 5000, rates[0])).toBe(71);
    expect(costOf(6000, 0, rates[0])).toBe(4560);
  });
  const page = `<h2>2026</h2><p>For 2026, they are:</p><ul><li>73&cent; per kilometre for the first 5,000 kilometres driven</li><li>67&cent; per kilometre driven after that</li></ul>
    <p>In the Northwest Territories, Yukon, and Nunavut, there is an additional 4&cent; per kilometre allowed for travel.</p>
    <h2>2025</h2><ul><li>72¢ per kilometre for the first 5,000 kilometres driven</li><li>66¢ per kilometre driven after that</li></ul>`;
  it("reads the year asked for, and nothing it isn't sure of", () => {
    expect(parseCraRate(page, 2026)).toEqual({ first: 0.73, after: 0.67 });
    expect(parseCraRate(page, 2025)).toEqual({ first: 0.72, after: 0.66 });
    expect(parseCraRate(page, 2027)).toBeNull();
    expect(parseCraRate("<p>2027 rates will be announced soon.</p>" + page, 2027)).toBeNull();
    expect(parseCraRate(page.replace("73&cent;", "7300&cent;"), 2026)).toBeNull();
    expect(parseCraRate(page + "<p>2026: 75¢ per kilometre for the first 5,000 kilometres, 69¢ per kilometre after that</p>", 2026)).toBeNull();
  });
});

describe("similar projects", () => {
  const c = (id: string, name: string, clientName: string, createdAt = 0): Candidate => ({ id, name, clientId: clientName, clientName, groupName: null, createdAt });
  const all = [c("1", "Library Renovation", "City of Lakeside", 5), c("2", "Water Tower Repaint", "Town of Hill", 9), c("3", "Fire Hall Roof", "City of Lakeside", 1)];
  it("prefers the named client, then shared words", () => {
    expect(mostSimilar("Hall Roof Repair", "City of Lakeside", all)!.project.id).toBe("3");
    expect(mostSimilar("Anything", "Lakeside", all)!.project.id).toBe("1");
    expect(mostSimilar("Water main", null, all)!.project.id).toBe("2");
    expect(mostSimilar("New project", null, all)).toBeNull();
  });
  it("splits GL codes from names", () => {
    expect(splitCode("1-20-30-40-500 Pump Station Repair")).toEqual({ code: "1-20-30-40-500", name: "Pump Station Repair" });
    expect(splitCode("2026 New Housing")).toEqual({ code: "", name: "2026 New Housing" });
  });
});

describe("time off setup file", () => {
  it("reads each kind of line and explains the bad ones", () => {
    const rows = parseSetup(`# comment\nwork,Zoë Lee,2026-11-01,Salaried,35,175\nopening,Zoë Lee,2026-11-01,-3.5,"Owed, last year"\ntaken,Zoë,2026-11-02,2026-11-06,Vacation,35\n,,,\nholiday,2027-02-15,Family Day,Statutory\nwork,Al,2026-02-30,Hourly,10\nparty,x`);
    expect(rows.filter((r) => r.item).length).toBe(4);
    expect(rows[1].item).toMatchObject({ hours: -3.5, note: "Owed, last year" });
    expect(rows.filter((r) => r.error).map((r) => r.line)).toEqual([7, 8]);
  });
  it("matches people without accents, and never guesses between two", () => {
    const people = [{ firstName: "Zoë", lastName: "Lee" }, { firstName: "Sam", lastName: "A" }, { firstName: "Sam", lastName: "B" }];
    expect(findPerson("zoe", people)?.lastName).toBe("Lee");
    expect(findPerson("Sam", people)).toBeNull();
    expect(findPerson("sam b", people)?.lastName).toBe("B");
    expect(cells('a,"b, c",,d')).toEqual(["a", "b, c", "", "d"]);
  });
});
