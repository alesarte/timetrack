-- AlterTable
ALTER TABLE "CompanySettings" ADD COLUMN     "companyAddress" TEXT,
ADD COLUMN     "taxRegistrationNumber" TEXT;

-- AlterTable
ALTER TABLE "Expense" ADD COLUMN     "invoiceLineId" TEXT;

-- AlterTable
ALTER TABLE "TimeEntry" ADD COLUMN     "invoiceLineId" TEXT;

-- CreateIndex
CREATE INDEX "Expense_invoiceId_idx" ON "Expense"("invoiceId");

-- CreateIndex
CREATE INDEX "Expense_invoiceLineId_idx" ON "Expense"("invoiceLineId");

-- CreateIndex
CREATE INDEX "TimeEntry_invoiceLineId_idx" ON "TimeEntry"("invoiceLineId");

-- AddForeignKey
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_invoiceLineId_fkey" FOREIGN KEY ("invoiceLineId") REFERENCES "InvoiceLineItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_invoiceLineId_fkey" FOREIGN KEY ("invoiceLineId") REFERENCES "InvoiceLineItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Integrity rules the app also enforces. They are repeated here so that a bug,
-- a script or a direct database edit cannot break them.
-- ---------------------------------------------------------------------------
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_amounts_valid" CHECK (
  "subtotal" >= 0 AND "taxAmount" >= 0 AND "tax2Amount" >= 0 AND "discountAmount" >= 0 AND "total" >= 0
  AND COALESCE("taxPercent", 0) BETWEEN 0 AND 100
  AND COALESCE("tax2Percent", 0) BETWEEN 0 AND 100
  AND COALESCE("discountPercent", 0) BETWEEN 0 AND 100
);
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_dates" CHECK ("dueDate" >= "issueDate");
ALTER TABLE "InvoicePayment" ADD CONSTRAINT "InvoicePayment_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_line_needs_invoice" CHECK ("invoiceLineId" IS NULL OR "invoiceId" IS NOT NULL);
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_line_needs_invoice" CHECK ("invoiceLineId" IS NULL OR "invoiceId" IS NOT NULL);

-- Only draft invoices can be deleted.
CREATE OR REPLACE FUNCTION invoice_block_delete() RETURNS trigger AS $$
BEGIN
  IF OLD.status <> 'DRAFT' THEN
    RAISE EXCEPTION 'Invoice % has been sent and cannot be deleted', OLD.number;
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "Invoice_no_delete_unless_draft" BEFORE DELETE ON "Invoice"
  FOR EACH ROW EXECUTE FUNCTION invoice_block_delete();

-- Time and expenses on a sent invoice cannot be changed or deleted, so the
-- records always match what the client was billed. Return the invoice to
-- draft first.
CREATE OR REPLACE FUNCTION invoiced_item_guard() RETURNS trigger AS $$
DECLARE
  inv_status TEXT;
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
    IF (NEW.hours, NEW."billableRate", NEW."isBillable", NEW."projectId", NEW."taskId", NEW."spentDate", NEW."userId", NEW."invoiceId", NEW."invoiceLineId")
       IS DISTINCT FROM (OLD.hours, OLD."billableRate", OLD."isBillable", OLD."projectId", OLD."taskId", OLD."spentDate", OLD."userId", OLD."invoiceId", OLD."invoiceLineId") THEN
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
CREATE TRIGGER "TimeEntry_invoiced_guard" BEFORE UPDATE OR DELETE ON "TimeEntry"
  FOR EACH ROW EXECUTE FUNCTION invoiced_item_guard();
CREATE TRIGGER "Expense_invoiced_guard" BEFORE UPDATE OR DELETE ON "Expense"
  FOR EACH ROW EXECUTE FUNCTION invoiced_item_guard();
