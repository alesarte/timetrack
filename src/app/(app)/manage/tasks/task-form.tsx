"use client";
import { ActionForm, Field } from "@/components/action-form";
import { saveTask } from "../actions";

type Task = { id: string; name: string; defaultIsBillable: boolean; defaultHourlyRate: number | null; isDefault: boolean; isActive: boolean; clientId: string | null };

export function TaskForm({ task, clients }: { task: Task | null; clients: { id: string; name: string }[] }) {
  return (
    <ActionForm action={saveTask.bind(null, task?.id ?? null)} submitLabel={task ? "Save task" : "Add task"} className="space-y-4">
      <Field label="Name"><input name="name" required className="input" defaultValue={task?.name} /></Field>
      <Field label="Default hourly rate" hint="Used when a project bills by task and has no rate set for this task.">
        <input name="defaultHourlyRate" inputMode="decimal" className="input" defaultValue={task?.defaultHourlyRate ?? ""} />
      </Field>
      <Field label="Only for this client" hint="It won't be offered on anyone else's projects.">
        <select name="clientId" className="input" defaultValue={task?.clientId ?? ""}><option value="">Any client</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      </Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="defaultIsBillable" defaultChecked={task?.defaultIsBillable ?? true} /> Billable by default</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isDefault" defaultChecked={task?.isDefault ?? false} /> Add to all new projects</label>
      {task && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isActive" defaultChecked={task.isActive} /> Active (untick to archive)</label>}
    </ActionForm>
  );
}
