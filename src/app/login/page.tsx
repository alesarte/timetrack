import Image from "next/image";
import { redirect } from "next/navigation";
import logo from "@/assets/brand/aurora on dark.png";
import { signIn, authProviders } from "@/auth";
import { currentAccountant, currentUser } from "@/lib/authz";

export const metadata = { title: "Sign in" };

const errors: Record<string, string> = {
  NotInvited: "Your account has not been added yet. Ask an administrator to invite you.",
  AccessDenied: "Sign-in was refused. Use your company Microsoft 365 account.",
  CredentialsSignin: "No active user with that email.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const { error, next } = await searchParams;
  // Only connecting Claude needs to carry on where it left off after signing in.
  const to = next?.startsWith("/connect?") ? next : "/time";
  if (await currentUser()) redirect(to);
  if (await currentAccountant()) redirect("/reports");

  return (
    <main className="flex flex-1 flex-col items-center justify-center bg-tarn p-6">
      <Image src={logo} alt="Aurora" unoptimized priority className="mb-8 h-16 w-auto" />
      <div className="w-full max-w-sm rounded-xl bg-surface p-8">
        <h1 className="mb-1 text-lg font-semibold">Sign in to Timetrack</h1>
        <p className="mb-6 text-sm text-slate-500">Use your company Microsoft 365 account.</p>
        {error && <p className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{errors[error] ?? "Sign-in failed."}</p>}

        {authProviders.microsoft && (
          <form action={async () => { "use server"; await signIn("microsoft-entra-id", { redirectTo: to }); }}>
            <button className="btn-primary w-full py-2.5">Sign in with Microsoft</button>
          </form>
        )}

        {authProviders.dev && (
          <form
            className="mt-6 border-t border-dashed border-amber-300 pt-4"
            action={async (fd: FormData) => {
              "use server";
              await signIn("dev", { email: fd.get("email"), redirectTo: to });
            }}
          >
            <p className="mb-2 text-sm text-amber-700">Development login (disabled in production)</p>
            <input name="email" type="email" required placeholder="admin@example.com" className="input mb-2" />
            <button className="btn-secondary w-full">Sign in</button>
          </form>
        )}

        {!authProviders.microsoft && !authProviders.dev && (
          <p className="text-sm text-red-700">No sign-in method is configured. Set the Microsoft Entra ID settings.</p>
        )}
      </div>
    </main>
  );
}
