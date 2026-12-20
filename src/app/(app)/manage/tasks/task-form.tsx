"use client";
import { ActionForm, Field } from "@/components/action-form";
import { saveTask } from "../actions";

type Task = { id: string; name: string; defaultIsBillable: boolean; defaultHourlyRate: number | null; isDefault: boolean; isActive: boolean };

export function TaskForm({ task }: { task: Task | null }) {
  return (
    <ActionForm action={saveTask.bind(null, task?.id ?? null)} submitLabel={task ? "Save task" : "Add task"} className="space-y-4">
      <Field label="Name"><input name="name" required className="input" defaultValue={task?.name} /></Field>
      <Field label="Default hourly rate" hint="Used when a project bills by task and has no rate set for this task.">
        <input name="defaultHourlyRate" inputMode="decimal" className="input" defaultValue={task?.defaultHourlyRate ?? ""} />
      </Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="defaultIsBillable" defaultChecked={task?.defaultIsBillable ?? true} /> Billable by default</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isDefault" defaultChecked={task?.isDefault ?? false} /> Add to all new projects</label>
      {task && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isActive" defaultChecked={task.isActive} /> Active (untick to archive)</label>}
    </ActionForm>
  );
}
