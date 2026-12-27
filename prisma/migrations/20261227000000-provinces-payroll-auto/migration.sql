-- Adds only; the version before this one keeps working on the updated database.
-- AlterTable
ALTER TABLE "Client" ADD COLUMN     "allowAi" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "CompanySettings" ADD COLUMN     "dextAddress" TEXT,
ADD COLUMN     "dextAutomatic" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "dextFrom" DATE,
ADD COLUMN     "mailFrom" TEXT,
ADD COLUMN     "payrollCc" TEXT,
ADD COLUMN     "payrollDay" INTEGER,
ADD COLUMN     "payrollTo" TEXT;

-- AlterTable
ALTER TABLE "Expense" ADD COLUMN     "dextProblem" TEXT,
ADD COLUMN     "dextSentAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Holiday" ADD COLUMN     "statutoryIn" TEXT[] DEFAULT ARRAY['AB', 'BC']::TEXT[];

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "province" TEXT NOT NULL DEFAULT 'AB';

-- CreateTable
CREATE TABLE "HolidayYear" (
    "year" INTEGER NOT NULL,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HolidayYear_pkey" PRIMARY KEY ("year")
);

-- CreateTable
CREATE TABLE "AutoRun" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'running',
    "sources" JSONB,
    "changes" JSONB,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "AutoRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Delivery" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'sending',
    "items" INTEGER NOT NULL DEFAULT 0,
    "problem" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "Delivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AutoRun_userId_createdAt_idx" ON "AutoRun"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Delivery_key_key" ON "Delivery"("key");

-- CreateIndex
CREATE INDEX "Delivery_kind_createdAt_idx" ON "Delivery"("kind", "createdAt");

-- AddForeignKey
ALTER TABLE "AutoRun" ADD CONSTRAINT "AutoRun_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Label the holidays already recorded. Early August and September 30 are statutory in British Columbia only.
UPDATE "Holiday" SET "statutoryIn" = CASE
  WHEN NOT "isStatutory" THEN ARRAY[]::TEXT[]
  WHEN "name" IN ('August holiday', 'National Day for Truth and Reconciliation') THEN ARRAY['BC']
  ELSE ARRAY['AB', 'BC'] END;
