-- The person confirms who pays for each expense before it can be submitted.
ALTER TABLE "Expense" ADD COLUMN "confirmedAt" TIMESTAMP(3);
ALTER TABLE "Expense" ADD COLUMN "confirmedNotes" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- Expense checks use the same Claude credits as questions, but not the same daily limit.
ALTER TABLE "AskUse" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'ask';
