-- Sanity checks run after a test restore. Any failure aborts the job.
DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM "User" WHERE "isActive";
  IF n = 0 THEN RAISE EXCEPTION 'no active users after restore'; END IF;
  SELECT count(*) INTO n FROM "TimeEntry";
  IF n = 0 THEN
    -- Normal on a new system. If the audit log or an import says there should be some, they were lost.
    IF EXISTS (SELECT 1 FROM "ImportRun" WHERE status = 'succeeded')
       OR EXISTS (SELECT 1 FROM "AuditLog" c WHERE c."entityType" = 'TimeEntry' AND c.action = 'create'
                  AND NOT EXISTS (SELECT 1 FROM "AuditLog" d WHERE d."entityType" = 'TimeEntry'
                                  AND d.action = 'delete' AND d."entityId" = c."entityId"))
    THEN RAISE EXCEPTION 'no time entries after restore, but there should be some'; END IF;
    RAISE NOTICE 'no time entries yet: nothing has been recorded in this system';
  END IF;
  SELECT count(*) INTO n FROM "TimeEntry" WHERE "spentDate" >= current_date - 7;
  IF n = 0 THEN RAISE WARNING 'no time entries in the last 7 days: is the backup stale?'; END IF;
  SELECT count(*) INTO n FROM pg_trigger WHERE tgname = 'AuditLog_no_update';
  IF n = 0 THEN RAISE EXCEPTION 'audit log protection trigger missing'; END IF;
END $$;
SELECT 'users' AS item, count(*) FROM "User"
UNION ALL SELECT 'time entries', count(*) FROM "TimeEntry"
UNION ALL SELECT 'expenses', count(*) FROM "Expense"
UNION ALL SELECT 'invoices', count(*) FROM "Invoice";
