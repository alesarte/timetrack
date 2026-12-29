import { describe, expect, it } from "vitest";
import { blocks, bold, forClaude, readTurns, scrub, totals } from "@/lib/ask/core";
import { blocker } from "@/lib/auto/core";

const off = { names: ["Quiet Co"], clientIds: ["c9"], projectIds: ["p9"], block: blocker([{ name: "Quiet Co", emails: ["a@quiet.example"], projects: ["Secret Harbour Plan"] }], "own.example") };

describe("what the browser sends", () => {
  const u = (content: string) => ({ role: "user", content }), a = (content: string) => ({ role: "assistant", content });
  it("accepts a conversation that takes turns and ends with a question", () => expect(readTurns([u("Hi"), a("Hello"), u(" More? ")])).toEqual([u("Hi"), a("Hello"), u("More?")]));
  it("refuses anything else", () => {
    for (const bad of [null, [], [a("x")], [u("x"), a("y")], [u("x"), u("y")], [{ role: "system", content: "x" }], [u("")], [u("x".repeat(2001))], [{ role: "user", content: [{ type: "text" }] }]]) expect(readTurns(bad)).toBeNull();
  });
  it("keeps the latest turns and still starts with a question", () => {
    const long = Array.from({ length: 41 }, (_, i) => (i % 2 ? a(`a${i}`) : u(`q${i}`))), kept = readTurns(long)!;
    expect(kept).toHaveLength(17); expect(kept[0].role).toBe("user"); expect(kept.at(-1)!.content).toBe("q40");
  });
});

describe("clients kept out of Claude", () => {
  it("drops their rows by ID, by name and by project, and hides mentions elsewhere", () => {
    const { value, dropped } = scrub([{ client_id: "c9", client: "Renamed", hours: 1 }, { client: "Quiet Co", hours: 2 }, { id: "p9", name: "X" }, { project: "Secret Harbour Plan" }, { client: "Open Ltd", description: "Call about Quiet Co" }], off);
    expect(dropped).toBe(4); expect(value).toEqual([{ client: "Open Ltd", description: "(kept private)" }]);
  });
  it("leaves them out of totals and says so", () => {
    const r = forClaude({ total_hours: 5, entries: [{ client: "Quiet Co", hours: 3 }, { client: "Open Ltd", hours: 2 }] }, off) as Record<string, unknown>;
    expect(r.totals).toEqual([{ rows: 1, hours: 2 }]); expect(r.rows_left_out).toBe(1); expect(JSON.stringify(r)).not.toMatch(/Quiet|total_hours/);
  });
});

it("adds columns up to the cent and never mixes currencies", () => {
  expect(totals([{ currency: "CAD", amount: 0.1 }, { currency: "CAD", amount: 0.2 }, { currency: "USD", amount: 5 }], ["currency"])).toEqual([{ currency: "CAD", rows: 2, amount: 0.3 }, { currency: "USD", rows: 1, amount: 5 }]);
});

describe("showing an answer", () => {
  it("reads paragraphs, lists and tables", () => {
    expect(blocks("Total is **5 h**.\n\n- One\n- Two\n\n| A | B |\n|---|--:|\n| x | 1 |\n| y |\n\n1. First")).toEqual([
      { kind: "text", text: "Total is **5 h**." }, { kind: "list", ordered: false, items: ["One", "Two"] },
      { kind: "table", head: ["A", "B"], rows: [["x", "1"], ["y", ""]] }, { kind: "list", ordered: true, items: ["First"] }]);
  });
  it("keeps markup as plain words", () => expect(blocks("<img src=x> [a](http://b)")).toEqual([{ kind: "text", text: "<img src=x> [a](http://b)" }]));
  it("splits bold", () => expect(bold("a **b** c")).toEqual([{ text: "a ", strong: false }, { text: "b", strong: true }, { text: " c", strong: false }]));
});
