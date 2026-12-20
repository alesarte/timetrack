import { getSettings } from "@/lib/data/settings";
import { SettingsForm } from "./settings-form";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const s = await getSettings();
  return (
    <SettingsForm s={{
      ...s,
      defaultTaxPercent: Number(s.defaultTaxPercent),
      defaultTax2Percent: s.defaultTax2Percent === null ? null : Number(s.defaultTax2Percent),
    }} />
  );
}
