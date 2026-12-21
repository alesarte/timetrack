# Security

## Sign-in and access

- **Microsoft 365 single sign-on only.** There are no passwords in this app. MFA, conditional access and account lockout come from your Entra ID tenant.
- **Invite-only.** A Microsoft account can sign in only if an admin has added that email as an active user.
- **Tenant pinning.** The sign-in token must come from your tenant. Guest accounts and personal Microsoft accounts are refused.
- **Immediate revocation.** The user record is checked on every request, so deactivating someone or changing their role takes effect at once.
- **Sessions** last 10 hours (one working day). Cookies are `HttpOnly`, `Secure` and `SameSite`.
- **Roles:**
  - Member: their own time, expenses and time off.
  - Manager: projects where they are the project manager.
  - Admin: everything.

  Permission checks run inside every page and server action, not only in the menu. A member who types an admin URL gets a 404.

## Data protection

- **In transit:** TLS 1.2 or higher everywhere. HSTS preload is on, and the database rejects connections that aren't encrypted.
- **At rest:** Azure encrypts the database, storage and backups. Backup dumps are also encrypted with age before they leave the network.
- **Database isolation:** the database has no public endpoint and is reachable only from the app's private network. It accepts Entra ID tokens only, so there are no database passwords.
- **Secrets** live in Key Vault, which has purge protection, and are read by the app's managed identity. Nothing secret is stored in code or in GitHub.
- **Data residency:** all production data and backups stay in Canada (Toronto and Quebec City). The one exception is the layer 4 copy at a second provider; choose a Canadian region for it.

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
