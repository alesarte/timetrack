// Demo data for local development. Never run against production.
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

if (process.env.NODE_ENV === "production") throw new Error("Refusing to seed a production database.");
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

async function main() {
  await db.companySettings.upsert({ where: { id: 1 }, update: {}, create: { id: 1, companyName: "Demo Company" } });

  const [admin, manager, member] = await Promise.all([
    db.user.upsert({ where: { email: "admin@example.com" }, update: {}, create: { email: "admin@example.com", firstName: "Alex", lastName: "Admin", role: "ADMIN", defaultHourlyRate: 175, costRate: 80 } }),
    db.user.upsert({ where: { email: "manager@example.com" }, update: {}, create: { email: "manager@example.com", firstName: "Morgan", lastName: "Manager", role: "MANAGER", defaultHourlyRate: 150, costRate: 65 } }),
    db.user.upsert({ where: { email: "member@example.com" }, update: {}, create: { email: "member@example.com", firstName: "Sam", lastName: "Member", role: "MEMBER", defaultHourlyRate: 120, costRate: 50 } }),
  ]);

  const taskNames = [["Project Management", true], ["Design", true], ["Construction Admin", true], ["Meetings", true], ["Internal", false]] as const;
  const tasks = await Promise.all(taskNames.map(([name, billable]) =>
    db.task.upsert({ where: { name }, update: {}, create: { name, defaultIsBillable: billable, isDefault: true } })));

  const clients = await Promise.all(["Northwind Developments", "City of Lakeside", "Internal"].map(async (name) =>
    (await db.client.findFirst({ where: { name } })) ?? db.client.create({ data: { name } })));

  const projectDefs = [
    { client: 0, name: "Harbourfront Tower", code: "NW-101", billBy: "PROJECT" as const, hourlyRate: 160, budgetBy: "PROJECT_HOURS" as const, budget: 400 },
    { client: 1, name: "Library Renovation", code: "CL-204", billBy: "TASKS" as const, hourlyRate: null, budgetBy: "PROJECT_FEES" as const, budget: 50000 },
    { client: 2, name: "Administration", code: "INT", billBy: "NONE" as const, hourlyRate: null, budgetBy: "NONE" as const, budget: null, isBillable: false },
  ];
  for (const def of projectDefs) {
    const existing = await db.project.findFirst({ where: { name: def.name } });
    if (existing) continue;
    const project = await db.project.create({
      data: {
        clientId: clients[def.client].id, name: def.name, code: def.code, billBy: def.billBy, hourlyRate: def.hourlyRate,
        budgetBy: def.budgetBy, budget: def.budget, isBillable: def.isBillable ?? true,
        tasks: { create: tasks.map((t) => ({ taskId: t.id, isBillable: t.defaultIsBillable && (def.isBillable ?? true), hourlyRate: def.billBy === "TASKS" ? 140 : null })) },
        users: { create: [
          { userId: admin.id }, { userId: manager.id, isProjectManager: true }, { userId: member.id },
        ] },
      },
    });
    console.log("project", project.name);
  }

  for (const [name, unitName, unitPrice] of [["Mileage", "km", 0.72], ["Meals", null, null], ["Travel", null, null], ["Printing", null, null]] as const) {
    await db.expenseCategory.upsert({ where: { name }, update: {}, create: { name, unitName, unitPrice } });
  }
  for (const [name, hours, isPaid] of [["Vacation", 120, true], ["Sick", 40, true], ["Statutory Holiday", 0, true], ["Unpaid Leave", 0, false]] as const) {
    await db.timeOffType.upsert({ where: { name }, update: {}, create: { name, defaultAnnualHours: hours, isPaid } });
  }
  console.log("Seed complete. Dev logins: admin@example.com, manager@example.com, member@example.com");
}

main().finally(() => db.$disconnect());
