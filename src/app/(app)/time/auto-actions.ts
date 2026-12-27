"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/authz";
import { runAuto, undoAuto, type AutoResult } from "@/lib/auto/run";
import { safeError } from "@/lib/form";
import { parseISODate } from "@/lib/time";

export async function autoFill(input: { scope: "day" | "week"; date: string; details: string }): Promise<{ result?: AutoResult; error?: string }> {
  try {
    const user = await requireUser(), date = String(input?.date), details = String(input?.details ?? "");
    parseISODate(date);
    if (details.length > 4000) return { error: "Keep the details under 4,000 characters." };
    const result = await runAuto(user, input.scope === "week" ? "week" : "day", date, details);
    revalidatePath("/", "layout");
    return { result };
  } catch (e) {
    return { error: safeError(e)?.error };
  }
}

export async function autoUndo(runId: string): Promise<{ said?: string; error?: string }> {
  try {
    const user = await requireUser(), r = await undoAuto(user.id, String(runId).slice(0, 40));
    revalidatePath("/", "layout");
    return { said: r.left ? `Undone, except ${r.left} ${r.left === 1 ? "entry" : "entries"} you've edited or submitted since.` : "Undone." };
  } catch (e) {
    return { error: safeError(e)?.error };
  }
}
