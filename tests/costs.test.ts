import { describe, expect, it } from "vitest";
import { bonus, costOver, newPerson, NEW_PLAN, Plan, planParts, planYear, sumCosts, teamOnly } from "@/lib/costs";
import { addDays } from "@/lib/time";

// Invented people and round numbers. Real figures never belong in this repository.
const person = (over = {}) => ({ ...newPerson({ key: "a", userId: null, name: "Example", weeklyHours: 40, billRate: 100, province: "AB" }), amount: 104_000, vacationDays: 10, statDays: 10, sickDays: 5, target: 80, health: 1000, software: 100, bonus: true, ...over });
const plan: Plan = {
  assumptions: { weeks: 52, cppRate: 5, cppExemption: 4000, ympe: 70_000, cpp2Rate: 4, yampe: 80_000, eiRate: 1.5, eiMultiplier: 1.4, eiMax: 60_000, wcb: { AB: { rate: 1, max: 100_000 }, BC: { rate: 2, max: 50_000 } }, shared: 9000, targetMargin: 25 },
  people: [person(), person({ key: "b", name: "Hourly", pay: "HOURLY", amount: 50, weeklyHours: 20, vacationDays: 0, statDays: 0, sickDays: 0, health: 0, software: 0, wcb: "BC" })],
};

describe("planned costs", () => {
  const { people: [a, b], firm } = planYear(plan);
  it("adds contributions up to their yearly limits", () => {
    expect([a.cpp, a.cpp2, a.ei, a.wcbCost].map(Math.round)).toEqual([3300, 400, 1260, 1000]);
    expect(b.base).toBe(52_000);
    expect(b.cpp2).toBe(0);
    expect(b.wcbCost).toBe(1000); // British Columbia has its own rate and limit
  });
  it("works out hours, breakeven and margin", () => {
    expect(a.threshold).toBe(2080 - 25 * 8);
    expect(a.targetHours).toBe(1504);
    expect(a.shared + b.shared).toBeCloseTo(9000);
    expect(a.loaded).toBeCloseTo(104_000 + 5960 + 1000 + 1200 + a.shared);
    expect(a.breakeven).toBeCloseTo(a.loaded / 1504);
    expect(a.profit).toBeCloseTo(150_400 - a.loaded);
    expect(firm.neededRate).toBeCloseTo(firm.loaded / (firm.targetHours * 0.75));
  });
  it("charges salaries by the calendar and hourly pay by hours worked", () => {
    expect(sumCosts(costOver(a, 73, 365, 999))).toBeCloseTo(a.loaded / 5);
    expect(sumCosts(costOver(b, 73, 365, 100))).toBeCloseTo(5000 * (1 + b.payroll / b.base) + b.fixed / 5);
    expect(sumCosts(costOver(b, 0, 365, 0))).toBe(0);
  });
  it("breaks a cost into parts that add up", () => {
    const c = costOver(a, 365, 365, 0);
    expect(c.pay).toBe(a.base);
    expect(c.cpp + c.ei + c.wcb).toBeCloseTo(a.payroll);
    expect(c.health + c.software + c.shared).toBeCloseTo(a.fixed);
  });
  it("leaves planned roles out, and shares their part of the shared costs among the team", () => {
    const team = planYear(teamOnly({ ...plan, people: [person({ userId: "u1" }), person({ key: "b", name: "Planned" })] }));
    expect(team.people.map((p) => p.userId)).toEqual(["u1"]);
    expect(team.people[0].shared).toBe(9000);
  });
  it("copes with an empty plan", () => {
    expect(planYear(NEW_PLAN).firm.neededRate).toBe(0);
    expect(planYear({ ...plan, people: [person({ weeklyHours: 0 })] }).people[0].breakeven).toBe(0);
  });
});

describe("bonus", () => {
  const [a] = planYear(plan).people;
  it("rounds the rate up and pays only hours above target", () => {
    expect(a.bonusRate).toBe(50); // exactly $50 stays $50
    expect(planYear({ ...plan, people: [person({ amount: 104_100 })] }).people[0].bonusRate).toBe(55);
    expect(bonus(a, 1500, a.threshold, 1).payable).toBe(0);
    expect(bonus(a, 1524, a.threshold, 1)).toMatchObject({ over: 20, payable: 1000, wcb: 10, capped: false });
  });
  it("stops at the cap, and pays nobody who isn't eligible", () => {
    expect(bonus(a, 1880, a.threshold, 1)).toMatchObject({ payable: 15_600, capped: true });
    expect(bonus({ ...a, bonus: false, bonusLimit: 0 }, 1880, a.threshold, 1)).toMatchObject({ payable: 0, capped: false });
  });
});

describe("which plan applies", () => {
  const plans = [{ effectiveFrom: "2027-01-01" }, { effectiveFrom: "2026-01-01" }, { effectiveFrom: "2028-01-01" }], back = (d: string) => addDays(d, -1);
  it("splits a range where a new plan starts", () => {
    expect(planParts(plans, "2026-12-01", "2027-01-31", back)).toEqual([{ plan: plans[1], from: "2026-12-01", to: "2026-12-31" }, { plan: plans[0], from: "2027-01-01", to: "2027-01-31" }]);
  });
  it("uses the first plan for anything earlier, and nothing without a plan", () => {
    expect(planParts(plans, "2025-05-01", "2025-05-31", back)).toEqual([{ plan: plans[1], from: "2025-05-01", to: "2025-05-31" }]);
    expect(planParts([], "2025-05-01", "2025-05-31", back)).toEqual([]);
  });
});
