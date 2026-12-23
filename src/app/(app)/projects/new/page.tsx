import { notFound } from "next/navigation";
import { requireRole } from "@/lib/authz";
import { PageHeader } from "@/components/ui";
import { getSettings, hoursFormat } from "@/lib/data/settings";
import { formatHours } from "@/lib/time";
import { ProjectForm } from "../project-form";
import { loadProjectForm, loadProposalForm } from "../form-data";

export const metadata = { title: "New project" };

export default async function NewProjectPage({ searchParams }: { searchParams: Promise<{ request?: string }> }) {
  await requireRole("ADMIN");
  const { request } = await searchParams;
  const format = hoursFormat(await getSettings());
  const proposed = request ? await loadProposalForm(request.slice(0, 40), (h) => formatHours(h, format)) : null;
  if (request && !proposed) notFound();
  const f = proposed ?? (await loadProjectForm(null))!;
  return (
    <div>
      <PageHeader back={{ href: "/projects", label: "Projects" }} title="New project" />
      <ProjectForm p={f.data} clients={f.clients} groups={f.groups} proposal={proposed?.info} />
    </div>
  );
}
