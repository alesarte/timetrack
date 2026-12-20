import { requireRole } from "@/lib/authz";
import { ManageTabs } from "./tabs";

export default async function ManageLayout({ children }: { children: React.ReactNode }) {
  await requireRole("ADMIN");
  return (
    <div>
      <h1 className="page-title mb-4">Manage</h1>
      <ManageTabs />
      {children}
    </div>
  );
}
