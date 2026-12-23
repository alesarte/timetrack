import { cookies } from "next/headers";
import { requireUser } from "@/lib/authz";
import { Appearance } from "@/components/appearance";

export const metadata = { title: "Settings" };

export default async function MySettingsPage() {
  await requireUser();
  const theme = (await cookies()).get("tt-theme")?.value;
  return (
    <div>
      <h1 className="page-title mb-5">Settings</h1>
      <Appearance saved={theme === "light" || theme === "dark" ? theme : "system"} />
    </div>
  );
}
