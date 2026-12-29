-- Moving tasks between projects may take invoiced time along, and only within a
-- transaction that asks for it. What the client was billed for, the hours, rate,
-- task, person, date and invoice, stays frozen either way.
CREATE OR REPLACE FUNCTION invoiced_item_guard() RETURNS trigger AS $$
DECLARE
  inv_status TEXT;
  regroup BOOLEAN := current_setting('timetrack.regroup', true) = 'on';
BEGIN
  IF OLD."invoiceId" IS NULL THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  SELECT status INTO inv_status FROM "Invoice" WHERE id = OLD."invoiceId";
  IF inv_status IS NULL OR inv_status = 'DRAFT' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'This item is on a sent invoice and cannot be deleted';
  END IF;
  IF TG_TABLE_NAME = 'TimeEntry' THEN
    IF (NEW.hours, NEW."billableRate", NEW."isBillable", NEW."taskId", NEW."spentDate", NEW."userId", NEW."invoiceId", NEW."invoiceLineId")
       IS DISTINCT FROM (OLD.hours, OLD."billableRate", OLD."isBillable", OLD."taskId", OLD."spentDate", OLD."userId", OLD."invoiceId", OLD."invoiceLineId") THEN
      RAISE EXCEPTION 'This time is on a sent invoice and cannot be changed';
    END IF;
    IF regroup IS NOT TRUE AND NEW."projectId" IS DISTINCT FROM OLD."projectId" THEN
      RAISE EXCEPTION 'This time is on a sent invoice and cannot be changed';
    END IF;
  ELSE
    IF (NEW."totalCost", NEW."isBillable", NEW."projectId", NEW."categoryId", NEW."spentDate", NEW."userId", NEW."invoiceId", NEW."invoiceLineId")
       IS DISTINCT FROM (OLD."totalCost", OLD."isBillable", OLD."projectId", OLD."categoryId", OLD."spentDate", OLD."userId", OLD."invoiceId", OLD."invoiceLineId") THEN
      RAISE EXCEPTION 'This expense is on a sent invoice and cannot be changed';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
