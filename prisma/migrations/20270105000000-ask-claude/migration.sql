-- One row for each question put to Claude inside Timetrack, for limits and cost. The words are not kept.
CREATE TABLE "AskUse" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AskUse_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AskUse_userId_createdAt_idx" ON "AskUse"("userId", "createdAt");
ALTER TABLE "AskUse" ADD CONSTRAINT "AskUse_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
