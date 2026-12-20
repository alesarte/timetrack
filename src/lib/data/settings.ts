import "server-only";
import { cache } from "react";
import { db } from "@/lib/db";

export const getSettings = cache(async () => {
  return db.companySettings.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });
});

export function hoursFormat(s: { timeFormat: string }): "hhmm" | "decimal" {
  return s.timeFormat === "decimal" ? "decimal" : "hhmm";
}
