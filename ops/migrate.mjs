// One-off database setup job, run on every deployment before the new app version starts.
// Runs inside the private network as the "migrate" managed identity, which is a
// Microsoft Entra administrator of the database server. It:
//
//   1. creates a database login for each workload identity (app, backup, export)
//   2. applies any new database migrations (prisma migrate deploy)
//   3. grants each login only what it needs:
//        app    - read and write rows; cannot change tables, triggers or the audit rules
//        backup, export - read tables and sequences, plus adding audit log entries
//   4. creates the first administrator if there is none yet
//
// Environment:
//   DATABASE_HOST, DATABASE_NAME          server and database
//   MIGRATE_ROLE                          this job's database login (its Entra admin name)
//   AZURE_CLIENT_ID                       client id of this job's managed identity
//   APP_ROLE, APP_OID                     app login name and its identity's object id
//   READER_ROLES                          "name:objectId,name:objectId" for read-only logins
//   FIRST_ADMIN_EMAIL, FIRST_ADMIN_NAME   optional, used only while no administrator exists
// Local testing: set DATABASE_URL instead of DATABASE_HOST; roles are then created without logins.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import pg from "pg";

const log = (m) => console.log(`[migrate] ${m}`);
const env = process.env;
const ident = (s) => {
  if (!/^[A-Za-z0-9_-]{1,63}$/.test(s)) throw new Error(`Unsafe role name: ${s}`);
  return `"${s}"`;
};

async function token() {
  const { ManagedIdentityCredential } = await import("@azure/identity");
  const t = await new ManagedIdentityCredential({ clientId: env.AZURE_CLIENT_ID }).getToken("https://ossrdbms-aad.database.windows.net/.default");
  return t.token;
}

function urlFor(database, password) {
  if (env.DATABASE_URL) {
    const u = new URL(env.DATABASE_URL);
    u.pathname = `/${database}`;
    return u.toString();
  }
  const u = new URL(`postgresql://${env.DATABASE_HOST}:5432/${database}`);
  u.username = env.MIGRATE_ROLE;
  u.password = password;
  u.searchParams.set("sslmode", "require");
  return u.toString();
}

async function connect(database, password) {
  const c = new pg.Client({ connectionString: urlFor(database, password) });
  await c.connect();
  return c;
}

async function main() {
  const local = Boolean(env.DATABASE_URL);
  const password = local ? "" : await token();
  const dbName = env.DATABASE_NAME || "timetrack";
  const appRole = env.APP_ROLE;
  const readers = (env.READER_ROLES || "").split(",").filter(Boolean).map((p) => {
    const [name, oid] = p.split(":");
    return { name, oid };
  });
  const principals = [...(appRole ? [{ name: appRole, oid: env.APP_OID }] : []), ...readers];

  // 1. Logins for the workload identities (done from the "postgres" database, as Azure requires).
  const admin = await connect("postgres", password);
  try {
    const { rows } = await admin.query(`SELECT 1 FROM pg_proc WHERE proname = 'pgaadauth_create_principal_with_oid'`);
    const entra = rows.length > 0;
    for (const p of principals) {
      ident(p.name);
      const exists = (await admin.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [p.name])).rowCount;
      if (exists) continue;
      if (entra) {
        if (!/^[0-9a-f-]{36}$/i.test(p.oid ?? "")) throw new Error(`Missing object id for ${p.name}`);
        await admin.query("SELECT * FROM pgaadauth_create_principal_with_oid($1, $2, 'service', false, false)", [p.name, p.oid]);
      } else {
        await admin.query(`CREATE ROLE ${ident(p.name)} NOLOGIN`);
      }
      log(`created login ${p.name}`);
    }
  } finally {
    await admin.end();
  }

  // 2. Migrations, as this job's own login, so it owns the tables.
  log("applying migrations");
  const r = spawnSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], {
    stdio: "inherit",
    env: { ...env, DATABASE_URL: urlFor(dbName, password) },
  });
  if (r.status !== 0) throw new Error("prisma migrate deploy failed");

  // 3. Permissions. Repeated on every run so new tables are always covered.
  const db = await connect(dbName, password);
  try {
    if (appRole) {
      const a = ident(appRole);
      await db.query(`GRANT CONNECT ON DATABASE ${ident(dbName)} TO ${a}`);
      await db.query(`GRANT USAGE ON SCHEMA public TO ${a}`);
      await db.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${a}`);
      await db.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${a}`);
      await db.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${a}`);
      await db.query(`REVOKE ALL ON TABLE "_prisma_migrations" FROM ${a}`);
      log(`granted read and write to ${appRole}`);
    }
    for (const p of readers) {
      const n = ident(p.name);
      await db.query(`GRANT CONNECT ON DATABASE ${ident(dbName)} TO ${n}`);
      await db.query(`GRANT USAGE ON SCHEMA public TO ${n}`);
      await db.query(`GRANT SELECT ON ALL TABLES IN SCHEMA public TO ${n}`);
      // pg_dump reads each sequence's position, so the backup needs SELECT on them too.
      await db.query(`GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO ${n}`);
      await db.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO ${n}`);
      await db.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON SEQUENCES TO ${n}`);
      // So the export can record that it ran. The audit log is append-only.
      await db.query(`GRANT INSERT ON TABLE "AuditLog" TO ${n}`);
      await db.query(`GRANT USAGE ON SEQUENCE "AuditLog_id_seq" TO ${n}`);
      log(`granted read-only (plus adding audit entries) to ${p.name}`);
    }

    // 4. First administrator.
    const email = (env.FIRST_ADMIN_EMAIL || "").trim().toLowerCase();
    if (email) {
      const admins = (await db.query(`SELECT 1 FROM "User" WHERE role = 'ADMIN' AND "isActive"`)).rowCount;
      if (!admins) {
        const [first, ...rest] = (env.FIRST_ADMIN_NAME || email.split("@")[0]).trim().split(/\s+/);
        await db.query(
          `INSERT INTO "User" (id, email, "firstName", "lastName", role, "isActive", "updatedAt")
           VALUES ($1, $2, $3, $4, 'ADMIN', true, now())
           ON CONFLICT (email) DO UPDATE SET role = 'ADMIN', "isActive" = true, "updatedAt" = now()`,
          [`adm${randomBytes(10).toString("hex")}`, email, first || email, rest.join(" ")],
        );
        await db.query(`INSERT INTO "AuditLog" (action, "entityType", after) VALUES ('create-first-admin', 'User', $1)`, [JSON.stringify({ email })]);
        log(`first administrator ready: ${email}`);
      }
    }
  } finally {
    await db.end();
  }
  log("done");
}

main().catch((e) => {
  console.error(`[migrate] failed: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
