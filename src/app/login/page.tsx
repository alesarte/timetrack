import { redirect } from "next/navigation";
import { signIn, authProviders } from "@/auth";
import { currentUser } from "@/lib/authz";

export const metadata = { title: "Sign in" };

const errors: Record<string, string> = {
  NotInvited: "Your account has not been added yet. Ask an administrator to invite you.",
  AccessDenied: "Sign-in was refused. Use your company Microsoft 365 account.",
  CredentialsSignin: "No active user with that email.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await currentUser()) redirect("/time");
  const { error } = await searchParams;

  return (
    <main className="flex flex-1 items-center justify-center bg-nav p-6">
      <div className="w-full max-w-sm rounded-xl bg-white p-8 shadow-xl">
        <div className="mb-6 flex items-center gap-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-600 text-lg font-black text-white">T</div>
          <span className="text-xl font-bold text-slate-900">Timetrack</span>
        </div>
        <h1 className="mb-1 text-lg font-semibold">Sign in</h1>
        <p className="mb-6 text-sm text-slate-500">Use your company Microsoft 365 account.</p>
        {error && <p className="mb-4 rounded-md bg-red-50 p-3 text-sm text-red-700">{errors[error] ?? "Sign-in failed."}</p>}

        {authProviders.microsoft && (
          <form action={async () => { "use server"; await signIn("microsoft-entra-id", { redirectTo: "/time" }); }}>
            <button className="btn-primary w-full py-2.5">Sign in with Microsoft</button>
          </form>
        )}

        {authProviders.dev && (
          <form
            className="mt-6 border-t border-dashed border-amber-300 pt-4"
            action={async (fd: FormData) => {
              "use server";
              await signIn("dev", { email: fd.get("email"), redirectTo: "/time" });
            }}
          >
            <p className="mb-2 text-xs font-semibold uppercase text-amber-700">Development login (disabled in production)</p>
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
