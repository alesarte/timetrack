import { requireRole } from "@/lib/authz";
import { ManageHead } from "./tabs";

export default async function ManageLayout({ children }: { children: React.ReactNode }) {
  await requireRole("ADMIN");
  return (
    <div>
      <ManageHead />
      {children}
    </div>
  );
}
