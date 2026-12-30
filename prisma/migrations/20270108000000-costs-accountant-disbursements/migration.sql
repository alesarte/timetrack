-- Disbursements are a percent of labour on an invoice, set for each client.
ALTER TABLE "Client" ADD COLUMN "disbursementPercent" DECIMAL(6,3);
ALTER TABLE "InvoiceLineItem" ADD COLUMN "ofLabour" DECIMAL(6,3);

-- They were never an expense type. Past expenses keep the category; nobody can choose it.
UPDATE "ExpenseCategory" SET "isActive" = false WHERE name ILIKE 'disbursement%';

-- Changes to time off that is already approved.
ALTER TABLE "TimeOffRequest" ADD COLUMN "replacesId" TEXT;
ALTER TABLE "TimeOffRequest" ADD CONSTRAINT "TimeOffRequest_replacesId_fkey" FOREIGN KEY ("replacesId") REFERENCES "TimeOffRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "Accountant" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'America/Edmonton',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Accountant_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Accountant_email_key" ON "Accountant"("email");

CREATE TABLE "CostPlan" (
    "id" TEXT NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "sealed" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CostPlan_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CostPlan_effectiveFrom_key" ON "CostPlan"("effectiveFrom");

-- What people cost was readable by every administrator. It now lives, encrypted, in CostPlan.
UPDATE "TimeEntry" SET "costRate" = NULL WHERE "costRate" IS NOT NULL;
UPDATE "User" SET "costRate" = NULL WHERE "costRate" IS NOT NULL;
UPDATE "Project" SET "costBudget" = NULL WHERE "costBudget" IS NOT NULL;
