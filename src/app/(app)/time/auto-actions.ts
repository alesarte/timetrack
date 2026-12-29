"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/authz";
import { askAbout, runAuto, undoAuto, type AutoResult, type DayQuestions } from "@/lib/auto/run";
import { Answers } from "@/lib/auto/core";
import { safeError } from "@/lib/form";
import { parseISODate } from "@/lib/time";

export async function autoQuestions(input: { date: string }): Promise<{ questions?: DayQuestions; error?: string }> {
  try {
    const user = await requireUser(), date = String(input?.date);
    parseISODate(date);
    return { questions: await askAbout(user, date) };
  } catch (e) {
    return { error: safeError(e)?.error };
  }
}

export async function autoFill(input: { date: string; details: string; answers?: Answers }): Promise<{ result?: AutoResult; error?: string }> {
  try {
    const user = await requireUser(), date = String(input?.date), details = String(input?.details ?? "");
    parseISODate(date);
    if (details.length > 4000) return { error: "Keep the details under 4,000 characters." };
    const result = await runAuto(user, date, details, Answers.parse(input.answers ?? {}));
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
    return { said: r.left ? `Undone, except ${r.left} ${r.left === 1 ? "entry" : "entries"} you've checked or edited since.` : "Undone." };
  } catch (e) {
    return { error: safeError(e)?.error };
  }
}
