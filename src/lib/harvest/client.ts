// Minimal Harvest API v2 client: authentication, paging, rate limits and retries.
// The token is held in memory only and is never written to the database or logs.

const DEFAULT_BASE = "https://api.harvestapp.com";

export class HarvestError extends Error {}

type Page<T> = { [key: string]: unknown; total_entries: number; total_pages: number; links?: { next: string | null } } & Record<string, T[] | unknown>;

/** The API base can only be changed outside production, for tests against a fake server. */
export function harvestBase() {
  const override = process.env.HARVEST_API_BASE;
  if (override && process.env.NODE_ENV !== "production") return override.replace(/\/$/, "");
  return DEFAULT_BASE;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class HarvestClient {
  private base: string;
  private recent: number[] = [];
  requests = 0;

  constructor(private accountId: string, private token: string, base = harvestBase()) {
    if (!/^\d{1,12}$/.test(accountId)) throw new HarvestError("The Harvest account ID is a number, shown next to the token on Harvest's Developers page.");
    if (!token || token.length < 20 || /\s/.test(token)) throw new HarvestError("That doesn't look like a Harvest personal access token.");
    this.base = base;
  }

  /** Harvest allows 100 requests per 15 seconds; stay under it rather than wait for 429s. */
  private async throttle() {
    const now = Date.now();
    this.recent = this.recent.filter((t) => now - t < 15_000);
    if (this.recent.length >= 95) await sleep(15_000 - (now - this.recent[0]) + 50);
    this.recent.push(Date.now());
  }

  async getUrl<T>(url: string): Promise<T> {
    // Only ever send the token to the Harvest API host.
    if (!url.startsWith(this.base + "/")) throw new HarvestError("Harvest returned a link to another site; stopping.");
    for (let attempt = 0; ; attempt++) {
      await this.throttle();
      this.requests++;
      let res: Response;
      try {
        res = await fetch(url, {
          headers: {
            Authorization: `Bearer ${this.token}`,
            "Harvest-Account-Id": this.accountId,
            "User-Agent": "Timetrack data import",
            Accept: "application/json",
          },
          signal: AbortSignal.timeout(60_000),
          redirect: "error",
        });
      } catch {
        if (attempt < 4) { await sleep(2 ** attempt * 1000); continue; }
        throw new HarvestError("Couldn't reach Harvest. Check the server's internet access and try again.");
      }
      if (res.ok) return (await res.json()) as T;
      if (res.status === 401) throw new HarvestError("Harvest rejected the token. Check the token and account ID, and that the token hasn't been revoked.");
      if (res.status === 403) throw new HarvestError("This Harvest user isn't allowed to read everything. Use a token that belongs to a Harvest administrator.");
      if (res.status === 404) throw new HarvestError(`Harvest returned "not found" for ${new URL(url).pathname}. Check the account ID.`);
      if ((res.status === 429 || res.status >= 500) && attempt < 6) {
        const wait = Number(res.headers.get("Retry-After"));
        await sleep(Number.isFinite(wait) && wait > 0 ? Math.min(wait, 60) * 1000 : 2 ** attempt * 1000);
        continue;
      }
      throw new HarvestError(`Harvest returned an error (${res.status}) for ${new URL(url).pathname}.`);
    }
  }

  get<T>(path: string, params: Record<string, string | number | undefined> = {}) {
    const u = new URL(this.base + path);
    for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.set(k, String(v));
    return this.getUrl<T>(u.toString());
  }

  /** Every record of a list endpoint, following Harvest's "next" links. */
  async *all<T>(path: string, key: string, params: Record<string, string | number | undefined> = {}): AsyncGenerator<T[]> {
    let page = await this.get<Page<T>>(path, { per_page: 2000, ...params });
    for (;;) {
      yield (page[key] as T[]) ?? [];
      const next = page.links?.next;
      if (!next) return;
      page = await this.getUrl<Page<T>>(next);
    }
  }

  async list<T>(path: string, key: string, params: Record<string, string | number | undefined> = {}): Promise<T[]> {
    const out: T[] = [];
    for await (const chunk of this.all<T>(path, key, params)) out.push(...chunk);
    return out;
  }

  async count(path: string, params: Record<string, string | number | undefined> = {}) {
    const p = await this.get<Page<unknown>>(path, { per_page: 1, ...params });
    return p.total_entries ?? 0;
  }
}
