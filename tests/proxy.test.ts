import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "../src/proxy";

const go = (cookie?: string) =>
  proxy(new NextRequest("https://timetrack.example/time", { headers: cookie ? { cookie } : {} })).headers.get("location");

describe("proxy session check", () => {
  it("lets whole and split session cookies through", () => {
    expect(go("__Secure-authjs.session-token=a")).toBeNull();
    expect(go("authjs.session-token=a")).toBeNull();
    expect(go("__Secure-authjs.session-token.0=a; __Secure-authjs.session-token.1=b")).toBeNull();
  });
  it("sends visitors without a session to the login page", () => {
    expect(go()).toBe("https://timetrack.example/login");
    expect(go("authjs.csrf-token=a")).toBe("https://timetrack.example/login");
  });
});
