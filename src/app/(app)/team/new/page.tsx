import { requireRole } from "@/lib/authz";
import { getSettings } from "@/lib/data/settings";
import { PageHeader } from "@/components/ui";
import { UserForm } from "../user-form";

export default async function NewUserPage() {
  await requireRole("ADMIN");
  const s = await getSettings();
  return (
    <div>
      <PageHeader back={{ href: "/team", label: "Team" }} title="Add person" />
      <UserForm u={{ id: null, email: "", firstName: "", lastName: "", role: "MEMBER", isContractor: false, allowNegativeTimeOff: false, autoApproveTimeOff: false, weeklyCapacityHours: String(Number(s.defaultCapacityHours)), defaultHourlyRate: "", costRate: "", timezone: s.defaultTimezone, province: "AB", isActive: true }} />
    </div>
  );
}
