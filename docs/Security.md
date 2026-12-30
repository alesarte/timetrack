# Security

## Sign-in and access

- **Microsoft 365 single sign-on only.** There are no passwords in this app. MFA, conditional access and account lockout come from your Entra ID tenant.
- **Invite-only.** A Microsoft account can sign in only if an admin has added that email as an active user.
- **Tenant pinning.** The sign-in token must come from your tenant. Guest accounts and personal Microsoft accounts are refused.
- **Immediate revocation.** The user record is checked on every request, so deactivating someone or changing their role takes effect at once.
- **Sessions** last 10 hours (one working day). Cookies are `HttpOnly`, `Secure` and `SameSite`.
- **Roles:**
  - Member: their own time, expenses and time off.
  - Project manager: ticked on each project. They see and edit that project, its rates, budget, team and reports. They lose access when the project is archived.
  - Timesheet manager: set for each person under Settings, Managers. They see and approve the weekly timesheets of the people assigned to them, with the expenses submitted in those weeks. It gives no access to projects, invoices or time off requests.
  - Administrator: everything except employee costs, including archived projects.
  - Owner: one administrator, named by the `OWNER_EMAIL` app setting. Only this person can open Costs (pay, employer costs, margins and bonuses). See below.
  - Accountant: someone outside the team who runs and exports reports, and opens receipts. They have no staff record, so they don't appear in the team, timesheets or payroll, and every other page sends them back to Reports. An administrator adds them under Settings, Accountants. They need an account in your own Microsoft 365.

  Permission checks run inside every page and server action, not only in the menu. A member who types an admin URL gets a 404.

## Data protection

- **In transit:** TLS 1.2 or higher everywhere. HSTS preload is on, and the database rejects connections that aren't encrypted.
- **At rest:** Azure encrypts the database, storage and backups. Backup dumps are also encrypted with age before they leave the network.
- **Database isolation:** the database has no public endpoint and is reachable only from the app's private network. It accepts Entra ID tokens only, so there are no database passwords.
- **Secrets** live in Key Vault, which has purge protection, and are read by the app's managed identity. Nothing secret is stored in code or in GitHub.
- **Data residency:** all production data and backups stay in Canada (Toronto and Quebec City). The one exception is the layer 4 copy at a second provider; choose a Canadian region for it.

## Employee costs

- **One person.** Every costs page, action and download checks the signed-in address against `OWNER_EMAIL` and answers "not found" to everyone else, other administrators included. With the setting empty, nobody can open them. The setting can only be changed in Azure, not in the app.
- **Sealed in the database.** The figures are encrypted with a key derived from `AUTH_SECRET`, so database access, the nightly dump or a restored copy doesn't show them.
- **Kept out of everything else.** They aren't in reports, project pages, the weekly export, Claude, the connector or the activity log. The log records that costs were saved, loaded or downloaded, never the amounts. Importing from Harvest doesn't bring in cost rates.
- **What this can't stop.** Someone with administrator access to the Azure subscription, or who can release code from this repository, could change the setting or read the secret. Keep both to the owner.
- **Keep a copy.** If `AUTH_SECRET` is ever changed, saved costs can't be opened. Costs, Setup, Download a copy makes a file that loads them again. The file isn't encrypted, so store it somewhere private.

## Claude and QuickBooks

- **Claude connector:** each person connects their own Claude account and approves it on a Timetrack page. Every request runs with that person's current permissions, and stops working when they are deactivated. Access lasts an hour and is renewed with a one-time token; reusing an old one ends the connection. Only Claude's own return address is accepted. Claude can draft an invoice, but can't email a client or record a payment. Anyone can disconnect under Settings.
- **QuickBooks:** only administrators can connect it. The tokens are encrypted in the database with a key derived from `AUTH_SECRET`, so a copy of the database can't be used to reach QuickBooks. If `AUTH_SECRET` is changed, connect QuickBooks again. Timetrack sends customers, invoices and payments, and never deletes anything in QuickBooks.

## Database logins

Each part of the system signs in to the database as its own Entra managed identity, with only the access it needs. The database setup job creates these logins and grants on every release.

| Login | Can | Cannot |
|---|---|---|
| `timetrack-app` (web app) | Read and write the app's tables; add audit rows | Change the table structure, switch off triggers, update or delete audit rows, read migration history |
| `timetrack-backup` (nightly dump) | Read every table | Change anything |
| `timetrack-export` (weekly export) | Read every table; add an audit row for the export | Change anything else |
| `timetrack-migrate` (setup job, runs only during a release) | Change the table structure and grant access | Runs for a few minutes per release; nothing else uses it |
| `Timetrack DB Admins` group | Emergency administration | Members should be added only when needed |

Database tokens last about an hour and are renewed automatically. The GitHub deploy identity has no database access and cannot read Key Vault secrets or backups.

## Application hardening

- Server-side validation of every input with Zod.
- Database constraints back up the app's rules:
  - hours between 0 and 24
  - one running timer per person
  - an append-only audit log, enforced by a trigger
- Error messages shown to users never include database details.
- Security headers on every response:
  - a strict Content Security Policy
  - `frame-ancestors 'none'` (blocks clickjacking)
  - `nosniff`, a referrer policy and a permissions policy
- The container runs as a non-root user.

## Receipt files

- Accepted only if the file's own bytes identify it as a PDF or an image (JPG, PNG, GIF, WEBP or HEIC). The file name and the browser's claimed type are ignored, so a web page renamed to `.png` is refused.
- Maximum 10 MB per file.
- Stored under random names in a private container. There are no public links.
- Each download checks that the person owns the expense or manages its project.
- Files are served with a sandboxing security policy, so even a crafted file cannot run code in the app.
- Production storage has versioning, 90-day soft delete and point-in-time restore. See the continuity plan.

## Invoices

- Only admins can see, create or change invoices, download their PDFs or export the invoice register. For anyone else these pages return "not found".
- When an invoice is created, its time and expenses are claimed in one database transaction. If two people invoice the same work at once, one of them gets a message asking them to try again, and no item ends up on two invoices.
- Once an invoice is marked as sent, the database itself refuses to change or delete its time entries and expenses, and refuses to delete the invoice. To correct a sent invoice, return it to draft (only possible before any payment is recorded) or write it off. One exception: when an administrator moves tasks to another project and chooses to take invoiced hours along, those entries can change project. Their task, hours, rate, person, date and invoice still can't change, and the move is in the audit log.
- Payments can't exceed the amount owing. Totals are recalculated on the server from the lines, never taken from the browser.
- Creating, editing, sending, writing off and deleting invoices, and recording or deleting payments, are all written to the audit log.

## Harvest import

- Only admins can run it. It needs a personal access token from a Harvest administrator. The token is kept in memory for the length of the run and is never saved to the database, the import history or the audit log. Revoke it in Harvest once the move is finished.
- The token is only ever sent to Harvest's own sites over HTTPS: the API address and, for receipts, the account's `harvestapp.com` address. If the API returned a link to any other address, the import would stop.
- Receipt links lead to the account's Harvest site, which redirects to where the file is kept. The token is dropped on that redirect. Only HTTPS links to public addresses are accepted, at most 10 MB each, and every file goes through the same type check as an upload.
- People who already exist here keep their role and active status. New people get the role they had in Harvest.
- The import cannot change time or expenses on an invoice that has been sent. Such changes are skipped and listed in the import notes.
- Each run is recorded in the import history and the audit log. Only one import can run at a time.

## Auto

Auto drafts time entries with Claude from a person's own calendar, email and Teams.

- It reads with that person's own Microsoft permission, only after they click, and only for the one day they have open. The permission is held in memory for up to an hour and never saved.
- Before anything goes to Claude, the person says which meetings happened, how long they ran, and which projects unscheduled calls were for. Calls they skip are not sent.
- Sent to Claude: meeting titles and people, email subjects and people with Outlook's short preview, the person's own Teams messages and call lengths, the notes they typed, their assigned projects, their recent entries and their corrections. Full emails and attachments are never read. Items marked private or confidential are left out.
- Emails, chats and typed notes are not stored in Timetrack. A run records its dates, counts and the entries it made. A draft keeps a short note of what it rests on, such as a meeting title and the number of emails, which only its owner sees and which is cleared once the draft is checked. Meeting titles are kept with the project they were checked against, for that person only, so a recurring meeting lands in the right place.
- A client can be kept out: its projects and entries, and anything that names it or involves its contacts, stay out of the request. Name matching can miss a nickname or an abbreviation.
- Email text comes from outside, so it is treated as untrusted. Claude is given no tools and can only return draft entries. The server accepts only the person's own projects, tasks, days and unlocked entries. Every draft must point to a real meeting, message or note, or it is dropped. A crafted email could at worst produce a wrong draft.
- Drafts count nowhere until their owner verifies or edits them, one at a time: not in reports, budgets, payroll or invoices. A week with drafts can't be submitted, and Auto won't fill another day while one has drafts. Entries Claude logs through the connector are drafts too.
- A private meeting's Teams chat and call are left out along with it.
- Nobody's timesheet is submitted for them. People are reminded and submit their own.
- Learning compares drafts with what people kept, changed or deleted. A person's own wording is used only for that person. The team shares counts of project and task changes, never descriptions.
- A person can run it 25 times a day. The key is in Key Vault, with a monthly spend limit set in the Claude Console.

## Expense checks

Before an expense is saved, Timetrack compares it with the last year of expenses and asks about anything unusual. Claude reads it once for mistakes the comparison can't see.

- The person answers every question before the expense saves. Nothing is changed for them. Reviewers see each question and answer.
- The comparison runs on the server on every save, so it can't be skipped. A week with an unchecked expense can't be submitted. Expenses imported from Harvest are exempt.
- Sent to Claude: this expense, up to 25 of the same person's similar expenses with their notes, and team counts and usual amounts. Colleagues' names and notes are never sent, and neither are receipts or anyone's name or email.
- Expenses for clients kept out of Claude are not sent. The comparison still runs.
- Notes are treated as untrusted. Claude has no tools and can only return questions.
- If Claude is slow or unavailable, or a person passes 60 checks in a day, the expense saves on the comparison alone.
- A row records who, when, and how much of the credit it used.

## Ask Claude

The panel answers questions about Timetrack. It uses the same key and spend limit as Auto.

- It has only the lookups marked as reading. Tools that add, change or delete are never offered to it, and the server refuses them if named.
- Each lookup runs as the person asking and goes through the same permission checks as the pages, so nobody can learn more here than they can see on screen.
- Sent to Claude: the conversation, the person's name, and the results of each lookup. For administrators that can include everyone's hours, billable amounts, invoices and time off. Employee costs are never included.
- Clients kept out of Claude are removed from results before they are sent, and a question that names one is not sent. Totals by task or person can still include their hours.
- Questions and answers are not saved in Timetrack. A row records who asked, when, and how much of the credit it used. Each person can ask 60 questions a day.
- Descriptions in results are treated as information. Because the panel can't change anything and shows plain text with no links or images, a planted instruction could at worst produce a wrong answer.

## Email to Dext and payroll

The app can send only from the one mailbox it has been given in Exchange Online. Only administrators can change the addresses, send, or see payroll. Each scheduled email is recorded before it goes, so two servers can't both send it.

## Audit trail

Every create, update, delete, approval and sign-in is written to `AuditLog`, with the before and after values, the user and their IP address. The database refuses to update or delete audit rows, even for the app's own database account.

## Development pipeline

- CI on every change: type checking, linting, unit tests and a production build.
- A dependency audit fails the build on high-severity issues.
- Gitleaks scans for leaked secrets. CodeQL runs static analysis.
- The development login cannot be turned on when `NODE_ENV=production`.

## Recommended Entra ID settings

1. Require MFA for the Timetrack enterprise app through conditional access.
2. Set "Assignment required" on the enterprise app and assign only staff.
3. Allow sign-in only from compliant devices or your office IPs, if that suits how you work.
