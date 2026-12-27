import { requireRole } from "@/lib/authz";
import { PageHeader } from "@/components/ui";
import { UserForm } from "../user-form";

export default async function NewUserPage() {
  await requireRole("ADMIN");
  return (
    <div>
      <PageHeader back={{ href: "/team", label: "Team" }} title="Add person" />
      <UserForm u={{ id: null, email: "", firstName: "", lastName: "", role: "MEMBER", isContractor: false, allowNegativeTimeOff: false, autoApproveTimeOff: false, weeklyCapacityHours: "40", defaultHourlyRate: "", costRate: "", timezone: "America/Edmonton", province: "AB", isActive: true }} />
    </div>
  );
}
