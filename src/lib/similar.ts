// Finds the project most like a new one, to suggest its settings.
const COMMON = new Set(["the", "and", "for", "project", "projects", "phase", "new", "of", "to", "in", "a", "an", "services", "support", "general"]);

export const words = (s: string) => new Set(s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !COMMON.has(w)));

const shared = (a: Set<string>, b: Set<string>) => [...a].filter((w) => b.has(w)).length;

export type Candidate = { id: string; name: string; clientId: string; clientName: string; groupName: string | null; createdAt: number };

/**
 * Scores by client, then shared words, then how recent it is.
 * Without a client to go on, at least one distinctive word has to match.
 */
export function mostSimilar(name: string, clientName: string | null, all: Candidate[]): { project: Candidate; sameClient: boolean } | null {
  const mine = words(name), client = clientName?.trim().toLowerCase() ?? "";
  const scored = all.map((p) => {
    const c = p.clientName.toLowerCase();
    // "Lakeside" or "COL Lakeside" should find "City of Lakeside".
    const sameClient = Boolean(client) && (c === client || shared(words(client), words(c)) > 0);
    const hits = shared(mine, words(`${p.name} ${p.groupName ?? ""}`)) + (client ? 0 : shared(mine, words(p.clientName)));
    return { project: p, sameClient, exact: c === client, hits };
  }).filter((x) => x.sameClient || x.hits > 0);
  scored.sort((a, b) => Number(b.exact) - Number(a.exact) || Number(b.sameClient) - Number(a.sameClient) || b.hits - a.hits || b.project.createdAt - a.project.createdAt);
  return scored[0] ? { project: scored[0].project, sameClient: scored[0].sameClient || scored[0].hits > 0 } : null;
}

/** Splits "1-20-30-40-500 Pump Station Repair" into its code and name. */
export function splitCode(s: string): { code: string; name: string } {
  const m = s.trim().match(/^(\d+(?:-\d+){2,})\s+(.+)$/);
  return m ? { code: m[1], name: m[2] } : { code: "", name: s.trim() };
}
