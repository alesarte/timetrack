# Business Continuity Plan: Timetrack

Owner: _(name)_ · Reviewed: _(date)_ · Review every 6 months and after any incident.

## Targets

| Measure | Target |
|---|---|
| Maximum data loss (RPO), normal incident | Under 5 minutes |
| Maximum data loss, loss of the Canada Central region | Under 1 hour |
| Maximum data loss, loss of the entire Azure account | 24 hours (last nightly offsite copy) |
| Time to restore service (RTO), normal incident | 1 hour |
| Time to restore service, rebuild from scratch | 1 business day |
| Record retention | 7 years (CRA requirement for business records) |

## Protection layers

Each layer covers a failure the one above it cannot.

| # | Layer | Where | Protects against | Retention |
|---|---|---|---|---|
| 1 | Point-in-time restore (Azure managed) | Canada Central | Bad data, bad deploy, accidental deletion | 35 days, to the second |
| 2 | Geo-redundant database backups (Azure managed) | Copied to Canada East | Loss of the Toronto region | 35 days |
| 3 | Nightly encrypted dump, immutable (WORM) storage | Canada East storage account | Ransomware, a malicious admin, Azure backup failure | 90 days locked, 7 years total |
| 4 | Nightly encrypted dump, second cloud provider | S3-compatible bucket with object lock, separate account | Loss or compromise of the whole Azure subscription | 90 days locked |
| 5 | Receipts: versioning, soft delete, zone and geo redundancy | Canada Central, readable in Canada East | Deleted or overwritten receipt files | 90 days |
| 6 | Infrastructure as code (`infra/main.bicep`) and source in GitHub | GitHub | Loss of the environment's configuration | Permanent |
| 7 | Monthly automated restore test | GitHub Actions | Backups that exist but don't work | Results kept in Actions history |
| 8 | Weekly human-readable export (zip of CSV files) to SharePoint, every Sunday | SharePoint folder "Timetrack exports" | Needing the data without the app at all | Set by your SharePoint retention policy |

### Why the dumps are encrypted with a public key

The backup job holds only the **public** age key. It can create backups but cannot read them. The private key exists in three places:

1. A printed copy in the office safe
2. An encrypted USB drive held off-site by the owner
3. The `restore-test` GitHub environment, used only by the monthly test

If the private key is lost, layers 3 and 4 are unreadable. Check that copies 1 and 2 exist at every plan review.

### Why the backup storage is immutable

Container `dbdumps` has a 90-day time-based retention policy. During that window nobody can delete or overwrite a backup, including a Global Administrator or an attacker holding admin credentials. After the first successful restore test, **lock** the policy in the Azure portal. A locked policy cannot be shortened or removed.

### The SharePoint export (layer 8)

The weekly job signs in as its own Entra app registration that has the **Sites.Selected** permission. That permission grants write access to one SharePoint site only, so the job can't read or change anything else in Microsoft 365. Admins can also download the same export at any time from Manage → Data & backups. Every download is recorded in the audit log.

Set-up, once:
1. Create a SharePoint site, or choose an existing one with restricted membership (owner and a backup person).
2. Register an app in Entra ID and give it the Microsoft Graph application permission `Sites.Selected`. Grant admin consent.
3. Grant that app `write` access to the chosen site. A Global or SharePoint admin does this through Graph (`POST /sites/{site-id}/permissions`).
4. Put the app's client secret in Key Vault as `export-graph-client-secret`. Set `sharepointSiteId` and `exportGraphClientId` in `infra/prod.bicepparam`.
5. Set a retention policy on the "Timetrack exports" folder, for example 7 years.

## Who does what

| Role | Person | Backup person |
|---|---|---|
| Declares an incident | | |
| Performs restores (needs Azure and age key access) | | |
| Tells staff and clients | | |

## Runbooks

### A. Someone deleted or damaged data (most likely incident)

1. Note the time just before the damage. The audit log (`AuditLog` table) shows who changed what and when.
2. In the Azure portal, open the PostgreSQL server and choose **Restore**. Pick that time and give the new server a different name.
3. Copy the affected rows from the restored server into production, or point the app at the restored server: change the host in the web app's `DATABASE_URL` setting, run the `timetrack-migrate` job against it to recreate the logins (set its `DATABASE_HOST`), and restart the web app.
4. Record the incident below.

### B. Canada Central region outage

1. In the portal, use **Geo-restore** on the PostgreSQL server to create a server in Canada East.
2. Redeploy the template with `location=canadaeast` (`az deployment group create ... -p location=canadaeast`).
3. Run the Deploy workflow to set up the database logins and release the app, then update the Entra app registration's redirect URI if the web address changed (see the Deployment Guide).

### C. Azure subscription lost, locked or compromised

1. Create a new subscription (or a new tenant if the tenant is compromised).
2. Follow the Deployment Guide into it, up to step 9.
3. Download the newest dump from the second-provider bucket (layer 4).
4. Run `ops/restore.sh <file> <new DATABASE_URL>` with the private key from the safe, from a machine inside the new network (see "Emergency database access" in the Deployment Guide).
5. Run `ops/verify-restore.sql` against the new database, then run the Deploy workflow so the logins and permissions are set again.

### D. Ransomware or a malicious insider

1. Revoke the attacker's access: disable accounts in Entra ID and rotate all Key Vault secrets.
2. Do not trust the live database or layers 1 and 2. Restore from layer 3 or 4, which the attacker could not alter.
3. Use the audit log and Azure activity log to find the earliest malicious change, then restore from a dump taken before it.

## Testing

| Test | How often | How |
|---|---|---|
| Restore newest dump and run integrity checks | Monthly, automatic | `.github/workflows/restore-test.yml`. A failure opens a GitHub issue. |
| Point-in-time restore to a new server | Quarterly, manual | Runbook A, without switching the app over |
| Full rebuild from the second-provider copy | Yearly, manual | Runbook C, in a test subscription |
| Confirm the private key copies exist | Every plan review | Look at them |

## Incident log

| Date | What happened | Data lost | Time to recover | Follow-up |
|---|---|---|---|---|
