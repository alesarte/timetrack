// Azure Database for PostgreSQL scope for Microsoft Entra tokens.
const PG_SCOPE = "https://ossrdbms-aad.database.windows.net/.default";

/**
 * In Azure the database accepts Microsoft Entra tokens only; there is no
 * database password anywhere. Each new connection asks the app's managed
 * identity for a token (cached until shortly before it expires). Open
 * connections stay valid after their token expires.
 */
export function entraPassword() {
  let cached: { token: string; expires: number } | null = null;
  return async () => {
    if (cached && cached.expires - Date.now() > 5 * 60_000) return cached.token;
    const { DefaultAzureCredential, ManagedIdentityCredential } = await import("@azure/identity");
    const clientId = process.env.AZURE_CLIENT_ID;
    const credential = clientId ? new ManagedIdentityCredential({ clientId }) : new DefaultAzureCredential();
    const t = await credential.getToken(PG_SCOPE);
    if (!t) throw new Error("Couldn't get a database token from the managed identity.");
    cached = { token: t.token, expires: t.expiresOnTimestamp };
    return t.token;
  };
}

/**
 * The connection string is split into its parts for Entra sign-in: if pg is given
 * a connectionString it overwrites the password function with the (empty) password
 * from the string, and every sign-in fails.
 */
export function entraPoolConfig(url: string) {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: Number(u.port || 5432),
    user: decodeURIComponent(u.username),
    database: decodeURIComponent(u.pathname.slice(1)),
    ssl: u.searchParams.get("sslmode") === "disable" ? false : true,
    password: entraPassword(),
    max: 10,
  };
}
