-- Sanity checks run after a test restore. Any failure aborts the job.
DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM "User" WHERE "isActive";
  IF n = 0 THEN RAISE EXCEPTION 'no active users after restore'; END IF;
  SELECT count(*) INTO n FROM "TimeEntry";
  IF n = 0 THEN RAISE EXCEPTION 'no time entries after restore'; END IF;
  SELECT count(*) INTO n FROM "TimeEntry" WHERE "spentDate" >= current_date - 7;
  IF n = 0 THEN RAISE WARNING 'no time entries in the last 7 days: is the backup stale?'; END IF;
  SELECT count(*) INTO n FROM pg_trigger WHERE tgname = 'AuditLog_no_update';
  IF n = 0 THEN RAISE EXCEPTION 'audit log protection trigger missing'; END IF;
END $$;
SELECT 'users' AS item, count(*) FROM "User"
UNION ALL SELECT 'time entries', count(*) FROM "TimeEntry"
UNION ALL SELECT 'expenses', count(*) FROM "Expense"
UNION ALL SELECT 'invoices', count(*) FROM "Invoice";
