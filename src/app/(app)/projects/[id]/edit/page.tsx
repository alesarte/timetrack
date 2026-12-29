import { notFound } from "next/navigation";
import { requireUser, canManageProject } from "@/lib/authz";
import { getSettings } from "@/lib/data/settings";
import { PageHeader } from "@/components/ui";
import { ProjectForm } from "../../project-form";
import { loadProjectForm } from "../../form-data";

export const metadata = { title: "Edit project" };

export default async function EditProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!(await canManageProject(user, id))) notFound();
  const f = await loadProjectForm(id);
  if (!f) notFound();
  return (
    <div>
      <PageHeader back={{ href: `/projects/${id}`, label: f.data.name }} title="Edit project" />
      <ProjectForm p={f.data} showNotes={user.role === "ADMIN" || (await getSettings()).notesForManagers} clients={f.clients} groups={f.groups} />
    </div>
  );
}
