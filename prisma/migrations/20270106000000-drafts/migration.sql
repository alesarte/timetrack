-- Time that Auto or Claude wrote stays a draft until its owner verifies or edits it.
ALTER TABLE "TimeEntry" ADD COLUMN "draftFrom" TEXT;
ALTER TABLE "TimeEntry" ADD COLUMN "draftNote" TEXT;
ALTER TABLE "TimeEntry" ADD COLUMN "draftMeetings" TEXT[] DEFAULT ARRAY[]::TEXT[];
CREATE INDEX "TimeEntry_userId_draftFrom_idx" ON "TimeEntry"("userId", "draftFrom");

-- Which project and task a person's recurring meetings belong to, learned as they check drafts.
CREATE TABLE "MeetingHabit" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MeetingHabit_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MeetingHabit_userId_title_key" ON "MeetingHabit"("userId", "title");
ALTER TABLE "MeetingHabit" ADD CONSTRAINT "MeetingHabit_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MeetingHabit" ADD CONSTRAINT "MeetingHabit_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MeetingHabit" ADD CONSTRAINT "MeetingHabit_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;
