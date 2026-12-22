-- Whether the person paid with their own money and needs to be paid back.
ALTER TABLE "Expense" ADD COLUMN "isReimbursable" BOOLEAN NOT NULL DEFAULT false;
