// Small helpers for reading FormData in server actions.
export type FormState = { error?: string; ok?: boolean } | undefined;

export function str(fd: FormData, key: string, max = 500): string {
  const v = String(fd.get(key) ?? "").trim();
  if (v.length > max) throw new Error(`${key} is too long.`);
  return v;
}

export function optStr(fd: FormData, key: string, max = 500): string | null {
  return str(fd, key, max) || null;
}

export function num(fd: FormData, key: string, opts: { min?: number; max?: number } = {}): number | null {
  const raw = str(fd, key, 30).replace(/[$,\s]/g, "");
  if (raw === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`${key} must be a number.`);
  if (opts.min !== undefined && n < opts.min) throw new Error(`${key} must be at least ${opts.min}.`);
  if (opts.max !== undefined && n > opts.max) throw new Error(`${key} must be at most ${opts.max}.`);
  return n;
}

export function bool(fd: FormData, key: string): boolean {
  const v = fd.get(key);
  return v === "on" || v === "true" || v === "1";
}

export function oneOf<T extends string>(fd: FormData, key: string, values: readonly T[], fallback: T): T {
  const v = str(fd, key, 50) as T;
  return values.includes(v) ? v : fallback;
}

export function optDate(fd: FormData, key: string): Date | null {
  const v = str(fd, key, 10);
  if (!v) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error(`${key} must be a date.`);
  return new Date(`${v}T00:00:00Z`);
}

/** Turns thrown errors into a message safe to show the user. */
export function safeError(e: unknown): FormState {
  if (e && typeof e === "object" && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_")) throw e; // let redirects through
  if (e instanceof Error && !/prisma|sql|constraint|invalid `/i.test(e.message)) return { error: e.message };
  if (e && typeof e === "object" && "code" in e && (e as { code: string }).code === "P2002") return { error: "That name is already in use." };
  console.error(e);
  return { error: "Something went wrong. Please try again." };
}
