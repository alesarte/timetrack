import NextAuth, { type NextAuthConfig } from "next-auth";
import MicrosoftEntraID from "next-auth/providers/microsoft-entra-id";
import Credentials from "next-auth/providers/credentials";
import { db } from "@/lib/db";

/**
 * Sign-in rules
 * - Production: Microsoft 365 (Entra ID) single sign-on only. MFA and conditional
 *   access are enforced by your Entra tenant, not by this app.
 * - Invite-only: the email must belong to an active user an admin has added.
 * - The tenant ID in the token must match ours, so guest or personal Microsoft
 *   accounts from other tenants are refused even if the app registration changes.
 * - A passwordless "dev login" exists for local development and is impossible
 *   to enable when NODE_ENV is production.
 */
const devLoginEnabled =
  process.env.NODE_ENV !== "production" && process.env.DEV_LOGIN === "true";

const tenantId = process.env.AUTH_MICROSOFT_ENTRA_ID_TENANT_ID;

const providers: NextAuthConfig["providers"] = [];

if (process.env.AUTH_MICROSOFT_ENTRA_ID_ID) {
  providers.push(
    MicrosoftEntraID({
      clientId: process.env.AUTH_MICROSOFT_ENTRA_ID_ID,
      clientSecret: process.env.AUTH_MICROSOFT_ENTRA_ID_SECRET,
      issuer: `https://login.microsoftonline.com/${tenantId}/v2.0`,
      // The default also downloads the person's photo and stores it in the session cookie,
      // which makes the cookie too big. The app doesn't show photos.
      profile: (p) => ({ id: p.sub, name: p.name, email: p.email, image: null }),
    }),
  );
}

if (devLoginEnabled) {
  providers.push(
    Credentials({
      id: "dev",
      name: "Development login",
      credentials: { email: { label: "Email", type: "email" } },
      async authorize(credentials) {
        const email = String(credentials?.email ?? "").toLowerCase().trim();
        const user = await db.user.findUnique({ where: { email } });
        if (!user || !user.isActive) return null;
        return { id: user.id, email: user.email, name: `${user.firstName} ${user.lastName}` };
      },
    }),
  );
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers,
  session: { strategy: "jwt", maxAge: 60 * 60 * 10 }, // 10 hours: one working day
  pages: { signIn: "/login" },
  trustHost: true,
  callbacks: {
    async signIn({ user, account, profile }) {
      if (account?.provider === "microsoft-entra-id") {
        if (!tenantId || (profile as { tid?: string } | undefined)?.tid !== tenantId) return false;
      }
      const email = (user.email ?? "").toLowerCase();
      const dbUser = await db.user.findUnique({ where: { email } });
      if (!dbUser || !dbUser.isActive) return "/login?error=NotInvited";
      await db.user.update({ where: { id: dbUser.id }, data: { lastLoginAt: new Date() } });
      await db.auditLog.create({
        data: { actorId: dbUser.id, action: "login", entityType: "User", entityId: dbUser.id, after: { provider: account?.provider ?? null } },
      });
      return true;
    },
    async jwt({ token, user }) {
      if (user?.email) {
        const dbUser = await db.user.findUnique({ where: { email: user.email.toLowerCase() } });
        if (dbUser) token.uid = dbUser.id;
      }
      return token;
    },
    async session({ session, token }) {
      if (token.uid) (session.user as { id?: string }).id = token.uid as string;
      return session;
    },
  },
});

export const authProviders = {
  microsoft: Boolean(process.env.AUTH_MICROSOFT_ENTRA_ID_ID),
  dev: devLoginEnabled,
};
