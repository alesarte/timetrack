import { describe, it, expect } from "vitest";
import { mapTimezone, mapRole, lineKind } from "../src/lib/harvest/import";
import { HarvestClient } from "../src/lib/harvest/client";

describe("Harvest mapping", () => {
  it("maps Harvest time zone names to IANA zones", () => {
    expect(mapTimezone("Eastern Time (US & Canada)")).toBe("America/Toronto");
    expect(mapTimezone("Newfoundland")).toBe("America/St_Johns");
    expect(mapTimezone("America/Halifax")).toBe("America/Halifax");
    expect(mapTimezone("Mars/Olympus")).toBeNull();
    expect(mapTimezone(null)).toBeNull();
  });
  it("maps access roles, highest first", () => {
    expect(mapRole(["member", "administrator"])).toBe("ADMIN");
    expect(mapRole(["manager", "project_creator"])).toBe("MANAGER");
    expect(mapRole(["member"])).toBe("MEMBER");
    expect(mapRole(undefined)).toBe("MEMBER");
  });
  it("maps invoice item kinds", () => {
    expect(lineKind("Service")).toBe("SERVICE");
    expect(lineKind("Product")).toBe("PRODUCT");
    expect(lineKind("Expense")).toBe("EXPENSE");
    expect(lineKind("Consulting")).toBe("SERVICE");
    expect(lineKind(null)).toBe("SERVICE");
  });
});

describe("HarvestClient", () => {
  it("rejects malformed credentials before calling Harvest", () => {
    expect(() => new HarvestClient("abc", "x".repeat(40))).toThrow(/account ID/);
    expect(() => new HarvestClient("123", "short")).toThrow(/token/);
  });
  it("never sends the token to another host", async () => {
    const c = new HarvestClient("123", "x".repeat(40), "https://api.harvestapp.com");
    await expect(c.getUrl("https://evil.example.com/v2/users")).rejects.toThrow(/another site/);
    await expect(c.getUrl("https://api.harvestapp.com.evil.example/v2/users")).rejects.toThrow(/another site/);
  });
});
