import { notFound } from "next/navigation";
import { requireRole, canManageProject } from "@/lib/authz";
import { PageHeader } from "@/components/ui";
import { ProjectForm } from "../../project-form";
import { loadProjectForm } from "../../form-data";

export const metadata = { title: "Edit project" };

export default async function EditProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireRole("MANAGER");
  const { id } = await params;
  if (!(await canManageProject(user, id))) notFound();
  const f = await loadProjectForm(id);
  if (!f) notFound();
  return (
    <div>
      <PageHeader back={{ href: `/projects/${id}`, label: f.data.name }} title="Edit project" />
      <ProjectForm p={f.data} clients={f.clients} groups={f.groups} />
    </div>
  );
}
