import "server-only";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { holidayHours } from "@/lib/leave";
import { toISODate } from "@/lib/time";
import { toTerm } from "@/lib/data/timeoff";

/**
 * Makes everyone's holiday time entries match the holiday list and how each
 * person works: an average day for salaried people, no entry for hourly people.
 * Safe to run at any time. Hours already submitted or approved are never changed.
 */
export async function syncHolidayEntries(actorId: string) {
  const result = await db.$transaction(async (tx) => {
    // One at a time, so two administrators saving together can't make the project twice.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(724001)`;
    const [settings, holidays, users, existing] = await Promise.all([
      tx.companySettings.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } }),
      tx.holiday.findMany(),
      tx.user.findMany({ include: { workTerms: true } }),
      tx.timeEntry.findMany({ where: { holidayId: { not: null } } }),
    ]);
    const today = toISODate(new Date());
    const since = settings.holidayHoursFrom ? toISODate(settings.holidayHoursFrom) : null;
    const byKey = new Map(existing.map((e) => [`${e.userId} ${e.holidayId}`, e]));
    let target: { projectId: string; statutory: string; observed: string } | null = null;
    const counts = { added: 0, changed: 0, removed: 0 };

    for (const u of users) {
      const terms = u.workTerms.map(toTerm);
      for (const h of holidays) {
        const date = toISODate(h.date);
        const entry = byKey.get(`${u.id} ${h.id}`);
        if (!u.isActive && date <= today) continue; // someone who left keeps the holidays they had
        const hours = u.isActive ? holidayHours(date, terms, since) : 0;
        const open = entry && (entry.status === "UNSUBMITTED" || entry.status === "REJECTED");
        if (!hours) {
          if (open) { await tx.timeEntry.delete({ where: { id: entry.id } }); counts.removed++; }
          continue;
        }
        target ??= await holidayProject(tx, settings);
        const taskId = h.isStatutory ? target.statutory : target.observed;
        if (!entry) {
          await tx.timeEntry.create({
            data: { userId: u.id, holidayId: h.id, projectId: target.projectId, taskId, spentDate: h.date, hours, notes: h.name, isBillable: false, costRate: u.costRate },
          });
          counts.added++;
        } else if (entry.taskId !== taskId || (open && Number(entry.hours) !== hours)) {
          await tx.timeEntry.update({ where: { id: entry.id }, data: { taskId, ...(open ? { hours } : {}) } });
          counts.changed++;
        }
      }
    }
    return counts;
  }, { timeout: 30_000 });
  if (result.added || result.changed || result.removed) await audit(actorId, "sync", "HolidayEntries", null, null, result);
}

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];

/** The non-billable project holidays are recorded on, under a client named after the company. */
async function holidayProject(tx: Tx, settings: { companyName: string; holidayProjectId: string | null }) {
  const task = async (name: string) =>
    (await tx.task.findFirst({ where: { name: { equals: name, mode: "insensitive" } } })) ?? tx.task.create({ data: { name, defaultIsBillable: false } });
  const statutory = await task("Statutory holiday");
  const observed = await task("Company holiday");
  let project = settings.holidayProjectId ? await tx.project.findUnique({ where: { id: settings.holidayProjectId } }) : null;
  if (!project) {
    const client = (await tx.client.findFirst({ where: { name: { equals: settings.companyName, mode: "insensitive" } } }))
      ?? (await tx.client.create({ data: { name: settings.companyName } }));
    project = await tx.project.create({
      data: { clientId: client.id, name: "Holidays", isBillable: false, billBy: "NONE", notes: "Filled in from the holiday list in Settings." },
    });
    await tx.companySettings.update({ where: { id: 1 }, data: { holidayProjectId: project.id } });
  }
  for (const taskId of [statutory.id, observed.id]) {
    await tx.projectTask.upsert({
      where: { projectId_taskId: { projectId: project.id, taskId } }, update: {}, create: { projectId: project.id, taskId, isBillable: false },
    });
  }
  return { projectId: project.id, statutory: statutory.id, observed: observed.id };
}
