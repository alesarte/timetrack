import { describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ projectUser: { findMany: vi.fn() }, timeEntry: { groupBy: vi.fn() } }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ db }));
vi.mock("@/lib/data/proposals", () => ({ UNLISTED: "x" }));
import { recentPicks, trackableProjects } from "@/lib/data/projects";

const day = (n: number) => new Date(Date.now() + n * 86_400_000);
const project = (id: string) => ({ id, name: id, code: null, groupName: null, starred: false, isBillable: true, clientId: "c", clientName: "C", tasks: [{ id: "t", name: "T", isBillable: true }] });

describe("choosing a project", () => {
  it("asks only for the person's own active assignments, on active projects of active clients", async () => {
    db.projectUser.findMany.mockResolvedValue([]);
    await trackableProjects("me");
    expect(db.projectUser.findMany.mock.calls[0][0].where).toEqual({ userId: "me", isActive: true, project: { isActive: true, client: { isActive: true, OR: [{ parentId: null }, { parent: { isActive: true } }] } } });
  });

  it("puts what was just tracked first, even with time entered ahead, and leaves out other projects", async () => {
    const row = (projectId: string, spent: number, made: number) => ({ projectId, taskId: "t", _max: { spentDate: day(spent), createdAt: day(made) } });
    db.timeEntry.groupBy.mockResolvedValue([row("ahead", 6, -3), row("gone", 0, 0), row("now", 0, 0), row("older", -4, -4)]);
    expect((await recentPicks("me", ["ahead", "now", "older"].map(project))).map((r) => r.projectId)).toEqual(["now", "ahead", "older"]);
  });
});
