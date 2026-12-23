import Link from "next/link";
import { SetupForm } from "./form";

export const metadata = { title: "Time off setup" };

export default function TimeOffSetupPage() {
  return (
    <div>
      <Link href="/manage/time-off-types" className="mb-3 inline-block text-sm text-brand-700 hover:underline">← Time off types</Link>
      <h2 className="mb-4 text-lg font-bold">Set up time off from a file</h2>
      <SetupForm />
    </div>
  );
}
