import { describe, expect, it } from "vitest";
import { entraPoolConfig } from "../src/lib/db-config";

// pg drops a password function when a connectionString is also given, so the
// Entra config must be split into parts and must not carry a connectionString.
describe("entraPoolConfig", () => {
  it("splits the URL and keeps the token function", () => {
    const c = entraPoolConfig("postgresql://timetrack-app@timetrack-pg-abc.postgres.database.azure.com:5432/timetrack?sslmode=require");
    expect(c).toMatchObject({ host: "timetrack-pg-abc.postgres.database.azure.com", port: 5432, user: "timetrack-app", database: "timetrack", ssl: true });
    expect(typeof c.password).toBe("function");
    expect("connectionString" in c).toBe(false);
  });
  it("decodes names and defaults the port", () => {
    const c = entraPoolConfig("postgresql://Timetrack%20DB%20Admins@db.local/time%20track");
    expect(c).toMatchObject({ user: "Timetrack DB Admins", database: "time track", port: 5432 });
  });
});
