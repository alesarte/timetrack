import { getSettings } from "@/lib/data/settings";
import { cookies } from "next/headers";
import { Appearance } from "@/components/appearance";
import { SettingsForm } from "./settings-form";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const s = await getSettings();
  const theme = (await cookies()).get("tt-theme")?.value;
  return (
    <div className="space-y-6">
    <Appearance saved={theme === "light" || theme === "dark" ? theme : "system"} />
    <SettingsForm s={{
      ...s,
      holidayHoursFrom: s.holidayHoursFrom?.toISOString().slice(0, 10) ?? "",
      firstPayday: s.firstPayday?.toISOString().slice(0, 10) ?? "",
      defaultTaxPercent: Number(s.defaultTaxPercent),
      defaultTax2Percent: s.defaultTax2Percent === null ? null : Number(s.defaultTax2Percent),
    }} />
    </div>
  );
}
