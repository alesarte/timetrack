CREATE TYPE "PayType" AS ENUM ('SALARIED', 'HOURLY');

ALTER TABLE "CompanySettings" ADD COLUMN "leaveYearStartMonth" INTEGER NOT NULL DEFAULT 11,
ADD COLUMN "firstPayday" DATE,
ADD COLUMN "holidayHoursFrom" DATE,
ADD COLUMN "holidayProjectId" TEXT;
-- Earlier holidays are already on people's timesheets, so filling them in would count them twice.
UPDATE "CompanySettings" SET "holidayHoursFrom" = CURRENT_DATE;

ALTER TABLE "User" ADD COLUMN "allowNegativeTimeOff" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "autoApproveTimeOff" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "TimeOffType" ADD COLUMN "accrues" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "carryoverDays" DECIMAL(6,2);

CREATE TABLE "WorkTerm" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "payType" "PayType" NOT NULL,
    "weeklyHours" DECIMAL(5,2) NOT NULL,
    "vacationHours" DECIMAL(7,2) NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WorkTerm_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "TimeOffAdjustment" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "hours" DECIMAL(8,2) NOT NULL,
    "note" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TimeOffAdjustment_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "Holiday" (
    "id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "name" TEXT NOT NULL,
    "isStatutory" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "Holiday_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WorkTerm_userId_effectiveFrom_key" ON "WorkTerm"("userId", "effectiveFrom");
CREATE INDEX "TimeOffAdjustment_userId_date_idx" ON "TimeOffAdjustment"("userId", "date");
CREATE UNIQUE INDEX "Holiday_date_key" ON "Holiday"("date");

ALTER TABLE "TimeEntry" ADD COLUMN "holidayId" TEXT;
CREATE UNIQUE INDEX "TimeEntry_userId_holidayId_key" ON "TimeEntry"("userId", "holidayId");
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_holidayId_fkey" FOREIGN KEY ("holidayId") REFERENCES "Holiday"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WorkTerm" ADD CONSTRAINT "WorkTerm_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TimeOffAdjustment" ADD CONSTRAINT "TimeOffAdjustment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A system with no time off types yet gets a starting set. 0 hours = no yearly limit.
INSERT INTO "TimeOffType" ("id", "name", "isPaid", "defaultAnnualHours")
SELECT gen_random_uuid()::text, v.name, v.paid, 0
FROM (VALUES ('Vacation', true), ('Sick', true), ('Unpaid Leave', false)) AS v(name, paid)
WHERE NOT EXISTS (SELECT 1 FROM "TimeOffType");

UPDATE "TimeOffType" SET "accrues" = true, "carryoverDays" = 5 WHERE "name" = 'Vacation';
