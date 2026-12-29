-- AlterTable
ALTER TABLE "Client" ADD COLUMN     "department" TEXT,
ADD COLUMN     "parentId" TEXT;

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "costShares" JSONB;

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "costShare" DECIMAL(12,2),
ADD COLUMN     "isGeneral" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "ClientTask" (
    "clientId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,

    CONSTRAINT "ClientTask_pkey" PRIMARY KEY ("clientId","taskId")
);

-- CreateIndex
CREATE INDEX "Client_parentId_idx" ON "Client"("parentId");

-- AddForeignKey
ALTER TABLE "Client" ADD CONSTRAINT "Client_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientTask" ADD CONSTRAINT "ClientTask_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientTask" ADD CONSTRAINT "ClientTask_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

