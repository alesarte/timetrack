import { afterEach, describe, expect, it, vi } from "vitest";
import { HarvestClient } from "../src/lib/harvest/client";

const TOKEN = "fake-token-0123456789abcdefghij";
const link = "https://acme.harvestapp.com/expenses/1/receipt";
type Seen = { url: string; auth: string | null };

function serve(routes: Record<string, () => Response>) {
  const seen: Seen[] = [];
  vi.stubGlobal("fetch", async (u: URL, init: RequestInit) => {
    seen.push({ url: String(u), auth: new Headers(init.headers).get("authorization") });
    const make = routes[String(u)];
    if (!make) throw new TypeError("fetch failed");
    return make();
  });
  return seen;
}
const to = (location: string) => () => new Response(null, { status: 302, headers: { location } });
const file = () => new Response("%PDF-1.4", { headers: { "content-type": "application/pdf" } });
const client = () => new HarvestClient("123456", TOKEN, "https://api.harvestapp.com");
afterEach(() => vi.unstubAllGlobals());

describe("receipt download", () => {
  it("signs in to Harvest but does not pass the token on to file storage", async () => {
    const seen = serve({ [link]: to("https://files.example.com/a.pdf"), "https://files.example.com/a.pdf": file });
    const got = await client().download(link);
    expect(new TextDecoder().decode(got.data)).toBe("%PDF-1.4");
    expect(seen.map((s) => s.auth)).toEqual([`Bearer ${TOKEN}`, null]);
  });
  it("does not trust look-alike addresses with the token", async () => {
    for (const host of ["evilharvestapp.com", "harvestapp.com.evil.com"]) {
      const seen = serve({ [`https://${host}/r`]: file });
      await client().download(`https://${host}/r`);
      expect(seen[0].auth).toBeNull();
    }
  });
  it("refuses redirects to internal or unencrypted addresses", async () => {
    for (const bad of ["http://files.example.com/a", "https://169.254.169.254/x", "https://10.40.2.4/x", "https://localhost/x", "https://[::1]/x"]) {
      const seen = serve({ [link]: to(bad), [bad]: file });
      await expect(client().download(link)).rejects.toThrow("unexpected receipt address");
      expect(seen).toHaveLength(1);
    }
  });
  it("explains a sign-in page, an error and a redirect loop", async () => {
    serve({ [link]: () => new Response("<html>", { headers: { "content-type": "text/html; charset=utf-8" } }) });
    await expect(client().download(link)).rejects.toThrow("sent a web page");
    serve({ [link]: () => new Response("", { status: 404 }) });
    await expect(client().download(link)).rejects.toThrow("acme.harvestapp.com answered 404");
    serve({ [link]: to(link) });
    await expect(client().download(link)).rejects.toThrow("too many redirects");
  });
  it("refuses files over 10 MB", async () => {
    serve({ [link]: () => new Response(new Uint8Array(10 * 1024 * 1024 + 1)) });
    await expect(client().download(link)).rejects.toThrow("larger than 10 MB");
  });
});
