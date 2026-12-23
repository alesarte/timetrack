-- CreateEnum
CREATE TYPE "ProposalStatus" AS ENUM ('PENDING', 'DONE');

-- AlterTable
ALTER TABLE "CompanySettings" ADD COLUMN     "mileageCheckedAt" TIMESTAMP(3),
ADD COLUMN     "unlistedProjectId" TEXT;

-- AlterTable
ALTER TABLE "ExpenseCategory" ADD COLUMN     "followsCra" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "InvoiceLineItem" ADD COLUMN     "stageId" TEXT;

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "groupName" TEXT,
ADD COLUMN     "keepSettings" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "clientId" TEXT;

-- AlterTable
ALTER TABLE "TimeEntry" ADD COLUMN     "proposalId" TEXT;

-- CreateTable
CREATE TABLE "ProjectStage" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "value" DECIMAL(12,2) NOT NULL,
    "percentComplete" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ProjectStage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectProposal" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "clientName" TEXT,
    "requestedById" TEXT NOT NULL,
    "status" "ProposalStatus" NOT NULL DEFAULT 'PENDING',
    "projectId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectProposal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseRate" (
    "id" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "startsOn" DATE NOT NULL,
    "unitPrice" DECIMAL(12,4) NOT NULL,
    "tierUnits" DECIMAL(12,2),
    "priceAfter" DECIMAL(12,4),
    "source" TEXT,

    CONSTRAINT "ExpenseRate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProjectStage_projectId_idx" ON "ProjectStage"("projectId");

-- CreateIndex
CREATE INDEX "ProjectProposal_status_idx" ON "ProjectProposal"("status");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseRate_categoryId_startsOn_key" ON "ExpenseRate"("categoryId", "startsOn");

-- CreateIndex
CREATE INDEX "InvoiceLineItem_projectId_idx" ON "InvoiceLineItem"("projectId");

-- CreateIndex
CREATE INDEX "TimeEntry_proposalId_idx" ON "TimeEntry"("proposalId");

-- AddForeignKey
ALTER TABLE "ProjectStage" ADD CONSTRAINT "ProjectStage_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectProposal" ADD CONSTRAINT "ProjectProposal_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectProposal" ADD CONSTRAINT "ProjectProposal_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_proposalId_fkey" FOREIGN KEY ("proposalId") REFERENCES "ProjectProposal"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseRate" ADD CONSTRAINT "ExpenseRate_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ExpenseCategory"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceLineItem" ADD CONSTRAINT "InvoiceLineItem_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "ProjectStage"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Projects already changed in Timetrack keep those changes at the next Harvest import.
UPDATE "Project" SET "keepSettings" = true
WHERE id IN (SELECT "entityId" FROM "AuditLog" WHERE "entityType" = 'Project' AND action = 'update');

-- A fixed fee is billed by stage; start each existing one with a single stage.
INSERT INTO "ProjectStage" (id, "projectId", name, value)
SELECT gen_random_uuid()::text, id, 'Fixed fee', fee FROM "Project" WHERE "isFixedFee" AND fee > 0;

-- Mileage follows the CRA rates for the provinces: one price for a person's first 5,000 km each year, a lower one after.
UPDATE "ExpenseCategory" SET "followsCra" = true WHERE "unitPrice" IS NOT NULL AND "unitName" ~* '^(km|kms|kilomet)';
INSERT INTO "ExpenseRate" (id, "categoryId", "startsOn", "unitPrice", "tierUnits", "priceAfter", source)
SELECT gen_random_uuid()::text, c.id, r.d::date, r.p, 5000, r.a, 'CRA'
FROM "ExpenseCategory" c, (VALUES ('2025-01-01', 0.72, 0.66), ('2026-01-01', 0.73, 0.67), ('2027-01-01', 0.77, 0.71)) AS r(d, p, a) WHERE c."followsCra";
