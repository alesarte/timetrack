// Creates the first administrator in a new database.
// Usage: npx tsx ops/create-admin.ts you@company.ca "First" "Last"
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

const [email, firstName, lastName] = process.argv.slice(2);
if (!email || !firstName || !lastName) {
  console.error('Usage: npx tsx ops/create-admin.ts email "First" "Last"');
  process.exit(1);
}
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
db.user
  .upsert({ where: { email: email.toLowerCase() }, update: { role: "ADMIN", isActive: true }, create: { email: email.toLowerCase(), firstName, lastName, role: "ADMIN" } })
  .then((u) => console.log(`Admin ready: ${u.email}`))
  .finally(() => db.$disconnect());
