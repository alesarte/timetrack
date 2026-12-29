-- AlterTable
ALTER TABLE "User" ADD COLUMN     "managerId" TEXT;

-- AlterTable
ALTER TABLE "CompanySettings" ADD COLUMN     "allowReimbursement" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "autoLock" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "autoSubmit" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "budgetBillableOnly" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "clock24" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "currencyFormat" TEXT NOT NULL DEFAULT 'before',
ADD COLUMN     "dateFormat" TEXT NOT NULL DEFAULT 'words',
ADD COLUMN     "deadlineEvery" TEXT NOT NULL DEFAULT 'month',
ADD COLUMN     "deadlineHour" INTEGER NOT NULL DEFAULT 17,
ADD COLUMN     "defaultCapacityHours" DECIMAL(6,2) NOT NULL DEFAULT 35,
ADD COLUMN     "defaultTimezone" TEXT NOT NULL DEFAULT 'America/Edmonton',
ADD COLUMN     "fiscalYearStartMonth" INTEGER NOT NULL DEFAULT 11,
ADD COLUMN     "invoiceApprovalWarnings" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "invoiceLabels" JSONB,
ADD COLUMN     "invoiceMessages" JSONB,
ADD COLUMN     "invoiceSubject" TEXT,
ADD COLUMN     "keepInvoicedOnDelete" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "lockAfterDays" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "managerSelfApproval" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "navColor" TEXT NOT NULL DEFAULT 'tarn',
ADD COLUMN     "notesForManagers" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "numberFormat" TEXT NOT NULL DEFAULT 'comma',
ADD COLUMN     "remind" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "remindAfterHours" INTEGER NOT NULL DEFAULT 24,
ADD COLUMN     "remindBeforeHours" INTEGER NOT NULL DEFAULT 24,
ADD COLUMN     "remindEmail" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "remindInApp" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "remindPercent" INTEGER NOT NULL DEFAULT 50,
ADD COLUMN     "remindWho" TEXT NOT NULL DEFAULT 'unsubmitted',
ADD COLUMN     "requireNotes" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "roundMinutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "roundUp" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "showTotalHours" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Client" ADD COLUMN     "quickbooksId" TEXT;

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "poNumber" TEXT,
ADD COLUMN     "quickbooksAt" TIMESTAMP(3),
ADD COLUMN     "quickbooksId" TEXT,
ADD COLUMN     "quickbooksProblem" TEXT,
ADD COLUMN     "showTotalHours" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "InvoicePayment" ADD COLUMN     "groupId" TEXT,
ADD COLUMN     "quickbooksId" TEXT,
ADD COLUMN     "quickbooksProblem" TEXT;

-- CreateTable
CREATE TABLE "InvoiceMessage" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "to" TEXT[],
    "cc" TEXT[],
    "bcc" TEXT[],
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "sentById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvoiceMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuickBooksConnection" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "realmId" TEXT NOT NULL,
    "companyName" TEXT,
    "accessToken" TEXT NOT NULL,
    "accessExpiresAt" TIMESTAMP(3) NOT NULL,
    "refreshToken" TEXT NOT NULL,
    "serviceItemId" TEXT,
    "expenseItemId" TEXT,
    "taxCodeId" TEXT,
    "taxCode2Id" TEXT,
    "noTaxCodeId" TEXT,
    "sendFrom" DATE NOT NULL,
    "problem" TEXT,
    "connectedById" TEXT,
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QuickBooksConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConnectorClient" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "redirectUris" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConnectorClient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConnectorCode" (
    "hash" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "redirectUri" TEXT NOT NULL,
    "challenge" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConnectorCode_pkey" PRIMARY KEY ("hash")
);

-- CreateTable
CREATE TABLE "ConnectorGrant" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "accessHash" TEXT NOT NULL,
    "accessExpiresAt" TIMESTAMP(3) NOT NULL,
    "refreshHash" TEXT NOT NULL,
    "previousRefresh" TEXT,
    "refreshExpiresAt" TIMESTAMP(3) NOT NULL,
    "lastUsedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConnectorGrant_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InvoiceMessage_invoiceId_idx" ON "InvoiceMessage"("invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectorGrant_accessHash_key" ON "ConnectorGrant"("accessHash");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectorGrant_refreshHash_key" ON "ConnectorGrant"("refreshHash");

-- CreateIndex
CREATE UNIQUE INDEX "ConnectorGrant_previousRefresh_key" ON "ConnectorGrant"("previousRefresh");

-- CreateIndex
CREATE INDEX "ConnectorGrant_userId_idx" ON "ConnectorGrant"("userId");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceMessage" ADD CONSTRAINT "InvoiceMessage_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceMessage" ADD CONSTRAINT "InvoiceMessage_sentById_fkey" FOREIGN KEY ("sentById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConnectorCode" ADD CONSTRAINT "ConnectorCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConnectorGrant" ADD CONSTRAINT "ConnectorGrant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

