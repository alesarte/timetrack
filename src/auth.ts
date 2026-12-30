import NextAuth, { type NextAuthConfig } from "next-auth";
import MicrosoftEntraID from "next-auth/providers/microsoft-entra-id";
import Credentials from "next-auth/providers/credentials";
import { db } from "@/lib/db";

/**
 * Sign-in rules
 * - Production: Microsoft 365 (Entra ID) single sign-on only. MFA and conditional
 *   access are enforced by your Entra tenant, not by this app.
 * - Invite-only: the email must belong to an active user, or an accountant, an admin has added.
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
        if (user?.isActive) return { id: user.id, email: user.email, name: `${user.firstName} ${user.lastName}` };
        const accountant = await db.accountant.findUnique({ where: { email } });
        return accountant?.isActive ? { id: accountant.id, email, name: accountant.name } : null;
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
      if (!dbUser?.isActive) {
        const accountant = await db.accountant.findUnique({ where: { email } });
        if (!accountant?.isActive) return "/login?error=NotInvited";
        await db.accountant.update({ where: { id: accountant.id }, data: { lastLoginAt: new Date() } });
        await db.auditLog.create({ data: { action: "login", entityType: "Accountant", entityId: accountant.id, after: { provider: account?.provider ?? null } } });
        return true;
      }
      await db.user.update({ where: { id: dbUser.id }, data: { lastLoginAt: new Date() } });
      await db.auditLog.create({
        data: { actorId: dbUser.id, action: "login", entityType: "User", entityId: dbUser.id, after: { provider: account?.provider ?? null } },
      });
      return true;
    },
    async jwt({ token, user }) {
      if (user?.email) {
        const email = user.email.toLowerCase(), dbUser = await db.user.findUnique({ where: { email } });
        if (dbUser?.isActive) token.uid = dbUser.id;
        else token.accountant = (await db.accountant.findUnique({ where: { email } }))?.id;
      }
      return token;
    },
    async session({ session, token }) {
      if (token.uid) (session.user as { id?: string }).id = token.uid as string;
      else if (token.accountant) Object.assign(session.user, { id: undefined, accountant: token.accountant });
      return session;
    },
  },
});

export const authProviders = {
  microsoft: Boolean(process.env.AUTH_MICROSOFT_ENTRA_ID_ID),
  dev: devLoginEnabled,
};
