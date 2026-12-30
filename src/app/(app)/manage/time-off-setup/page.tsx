import { requireRole } from "@/lib/authz";
import { Icon } from "@/components/icons";
import Link from "next/link";
import { SetupForm } from "./form";

export const metadata = { title: "Time off setup" };

export default async function TimeOffSetupPage() {
  await requireRole("ADMIN");
  return (
    <div>
      <Link href="/manage/time-off-types" className="mb-3 inline-flex items-center gap-1 text-sm text-brand-700 hover:underline"><Icon name="back" className="h-4 w-4" />Time off types</Link>
      <h2 className="mb-4 text-lg font-bold">Set up time off from a file</h2>
      <SetupForm />
    </div>
  );
}
