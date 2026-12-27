"use client";
import { ActionForm, Field } from "@/components/action-form";
import { PROVINCES } from "@/lib/leave";
import { saveUser } from "./actions";

export type UserFormData = {
  id: string | null; email: string; firstName: string; lastName: string; role: string; isContractor: boolean; allowNegativeTimeOff: boolean; autoApproveTimeOff: boolean;
  weeklyCapacityHours: string; defaultHourlyRate: string; costRate: string; timezone: string; province: string; isActive: boolean;
};

const ZONES = ["America/St_Johns", "America/Halifax", "America/Toronto", "America/Winnipeg", "America/Regina", "America/Edmonton", "America/Vancouver"];

export function UserForm({ u }: { u: UserFormData }) {
  return (
    <ActionForm action={saveUser.bind(null, u.id)} submitLabel={u.id ? "Save" : "Add person"} className="card max-w-2xl space-y-4 p-5">
      <div className="grid grid-cols-2 gap-3">
        <Field label="First name"><input name="firstName" required className="input" defaultValue={u.firstName} /></Field>
        <Field label="Last name"><input name="lastName" required className="input" defaultValue={u.lastName} /></Field>
      </div>
      <Field label="Work email" hint="Must match the Microsoft 365 account they sign in with.">
        <input name="email" type="email" required className="input" defaultValue={u.email} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Permissions">
          <select name="role" className="input" defaultValue={u.role}>
            <option value="MEMBER">Member: tracks own time</option>
            <option value="MANAGER">Manager: manages assigned projects</option>
            <option value="ADMIN">Administrator: everything</option>
          </select>
        </Field>
        <Field label="Time zone">
          <select name="timezone" className="input" defaultValue={u.timezone}>{ZONES.map((z) => <option key={z}>{z}</option>)}</select>
        </Field>
        <Field label="Works in" hint="Decides which holidays are statutory.">
          <select name="province" className="input" defaultValue={u.province}>{Object.entries(PROVINCES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </Field>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Weekly capacity (h)"><input name="weeklyCapacityHours" inputMode="decimal" className="input" defaultValue={u.weeklyCapacityHours} /></Field>
        <Field label="Default billable rate"><input name="defaultHourlyRate" inputMode="decimal" className="input" defaultValue={u.defaultHourlyRate} /></Field>
        <Field label="Cost rate" hint="What this person costs per hour. Visible to admins only."><input name="costRate" inputMode="decimal" className="input" defaultValue={u.costRate} /></Field>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isContractor" defaultChecked={u.isContractor} /> Contractor</label>
      <fieldset className="space-y-2 rounded-lg border border-slate-200 p-3">
        <legend className="px-1 text-sm font-medium text-slate-700">Time off</legend>
        <label className="flex gap-2 text-sm"><input type="checkbox" name="allowNegativeTimeOff" defaultChecked={u.allowNegativeTimeOff} />
          <span>Can go negative<span className="block text-xs text-slate-500">Lets them request more vacation than they&apos;ll have earned. These requests always go to a manager.</span></span></label>
        <label className="flex gap-2 text-sm"><input type="checkbox" name="autoApproveTimeOff" defaultChecked={u.autoApproveTimeOff} />
          <span>Approve automatically<span className="block text-xs text-slate-500">Requests within their balance are approved right away. Leave unticked to require approval.</span></span></label>
      </fieldset>
      {u.id && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isActive" defaultChecked={u.isActive} /> Active (untick to remove their access immediately; their time is kept)</label>}
    </ActionForm>
  );
}
