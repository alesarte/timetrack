import { requireRole } from "@/lib/authz";
import { PageHeader } from "@/components/ui";
import { ProjectForm } from "../project-form";
import { loadProjectForm } from "../form-data";

export const metadata = { title: "New project" };

export default async function NewProjectPage() {
  await requireRole("ADMIN");
  const f = (await loadProjectForm(null))!;
  return (
    <div>
      <PageHeader back={{ href: "/projects", label: "Projects" }} title="New project" />
      <ProjectForm p={f.data} clients={f.clients} />
    </div>
  );
}
