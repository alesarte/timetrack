import "server-only";
import { cache } from "react";
import { db } from "@/lib/db";
import { displayFrom, setDisplay } from "@/lib/display";

export const getSettings = cache(async () => {
  const s = await db.companySettings.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });
  setDisplay(displayFrom(s));
  return s;
});

export function hoursFormat(s: { timeFormat: string }): "hhmm" | "decimal" {
  return s.timeFormat === "decimal" ? "decimal" : "hhmm";
}
