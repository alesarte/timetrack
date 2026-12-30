import Image from "next/image";
import logo from "@/assets/brand/aurora on dark.png";
import { requireUser } from "@/lib/authz";
import { base, OAuthError, readAsk } from "@/lib/connector/oauth";
import { Agree } from "./agree";

export const metadata = { title: "Connect Claude" };

export default async function ConnectPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser(), sp = await searchParams, q = Object.fromEntries(Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === "string"));
  let problem: string | null = null;
  try { await readAsk(q, `${base({ url: "http://localhost:3000" })}/api/mcp`); } catch (e) { if (!(e instanceof OAuthError)) throw e; problem = e.message; }
  const admin = user.role === "ADMIN";
  return (
    <main className="flex flex-1 flex-col items-center justify-center bg-tarn p-6">
      <Image src={logo} alt="Aurora" unoptimized priority className="mb-8 h-16 w-auto" />
      <div className="w-full max-w-md rounded-xl bg-surface p-8">
        <h1 className="mb-3 text-lg font-semibold">Connect Claude to Timetrack</h1>
        {problem ? <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{problem}</p> : (
          <>
            <p className="text-sm text-slate-600">You are signed in as <strong>{user.firstName} {user.lastName}</strong>. Your Claude account will be able to:</p>
            <ul className="my-4 list-disc space-y-1.5 pl-5 text-sm">
              <li>See your projects and time, and add, change, delete or submit your time</li>
              <li>See budgets and reports for projects you run, and time for people whose timesheets you approve</li>
              {admin && <li>See invoices and uninvoiced work for the whole company, and draft invoices</li>}
            </ul>
            <p className="mb-5 text-sm text-slate-600">It can&apos;t see or do anything you can&apos;t, and it can&apos;t email clients or record payments. Only continue if you started this from Claude. You can disconnect it any time under Settings.</p>
            <Agree ask={q} />
          </>
        )}
      </div>
    </main>
  );
}
