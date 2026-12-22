-- One line per kind of record: how many there are and a fingerprint of their contents.
-- Run against two restored backups and compare the output (see restore-test.yml).
-- Works on backups from before and after holidays were added: entries and the
-- project filled in from the holiday list are left out.
SELECT 'time entries', count(*), coalesce(sum(e.hours), 0),
       md5(coalesce(string_agg(concat_ws('|', e.id, e."userId", e."projectId", e."taskId", e."spentDate", e.hours, e.notes, e."isBillable", e."billableRate", e."costRate", e."invoiceId"), E'\n' ORDER BY e.id), ''))
FROM "TimeEntry" e WHERE to_jsonb(e)->>'holidayId' IS NULL;
SELECT 'projects', count(*), md5(coalesce(string_agg(concat_ws('|', p.id, p."clientId", p.name, p."isActive", p.budget), E'\n' ORDER BY p.id), ''))
FROM "Project" p WHERE p.id NOT IN (SELECT to_jsonb(s)->>'holidayProjectId' FROM "CompanySettings" s WHERE to_jsonb(s)->>'holidayProjectId' IS NOT NULL);
SELECT 'people', count(*), md5(coalesce(string_agg(concat_ws('|', u.id, u.email, u.role, u."isActive"), E'\n' ORDER BY u.id), '')) FROM "User" u;
SELECT 'expenses', count(*), md5(coalesce(string_agg(concat_ws('|', x.id, x."userId", x."projectId", x."spentDate", x."totalCost"), E'\n' ORDER BY x.id), '')) FROM "Expense" x;
SELECT 'invoices', count(*), md5(coalesce(string_agg(concat_ws('|', i.id, i.number, i.status, i.total), E'\n' ORDER BY i.id), '')) FROM "Invoice" i;
