# Deployment Guide: Timetrack on Azure

This guide takes you from an empty Azure subscription to a running Timetrack with backups, the monthly restore test and automatic releases. Allow half a day the first time. Most of it is waiting for Azure.

The deployment happens in two passes. The first builds the foundation (network, database, storage, Key Vault, container registry and the identities). The second adds the web app and scheduled jobs, once the secrets and images they need exist.

| Step | What | Who |
|---|---|---|
| 1 | Check access and tools | You |
| 2 | Create the database admin group | Entra admin |
| 3 | Make the backup encryption key, and the optional offsite bucket | You |
| 4 | Fill in `infra/prod.bicepparam` | You |
| 5 | First deployment (foundation) | You |
| 6 | Register the sign-in app and add Key Vault secrets | Entra admin, then you |
| 7 | Connect GitHub to Azure | You |
| 8 | Push the first images | GitHub |
| 9 | Second deployment (web app and jobs) | You |
| 10 | First release and first sign-in | GitHub, then you |
| 11 | Check backups, set up the restore test, lock the backup policy | You |
| 12 | Custom domain (optional) | You |
| 13 | Bring over Harvest data and invite people | Admin in the app |
| 14 | Running it day to day | |

---

## 1. Check access and tools

You need:

- **Azure:** Owner on the subscription, or Owner on a resource group made for Timetrack. Owner (not Contributor) is needed because the template creates role assignments.
- **Entra ID:** rights to create security groups and app registrations (the Groups Administrator and Application Administrator roles are enough), or someone who has them for steps 2 and 6.
- **GitHub:** admin on the `timetrack` repository.
- **On your computer:** Azure CLI 2.60 or later (`az version`), signed in with `az login`; `age` for the backup key (`brew install age`, `winget install FiloSottile.age` or `apt install age`); `openssl`.

If you don't have an Azure subscription yet, a free account is the cheapest way to start (see "Cost" in step 14). Sign up with your work Microsoft 365 account so the subscription sits in the same Entra tenant your staff sign in with. If you sign up with a personal Microsoft account, Azure creates a separate tenant and staff sign-in won't work.

Pick a resource group name and create it in Canada Central:

```bash
az account set --subscription "<subscription name or id>"
az group create --name timetrack-prod --location canadacentral
```

Register the resource providers the template uses (safe to run more than once):

```bash
for p in Microsoft.App Microsoft.ContainerRegistry Microsoft.DBforPostgreSQL Microsoft.KeyVault \
         Microsoft.Network Microsoft.OperationalInsights Microsoft.Insights Microsoft.Storage Microsoft.Web; do
  az provider register --namespace $p
done
```

## 2. Create the database admin group

The database accepts Entra sign-ins only. There are no database passwords. Members of this group can sign in to the database as administrators in an emergency (step 14).

1. In the Entra admin centre, create a **security** group named `Timetrack DB Admins`.
2. Add one or two people. Keep it small; add yourself only when you need it.
3. Copy the group's **Object ID**.

Or from the command line:

```bash
az ad group create --display-name "Timetrack DB Admins" --mail-nickname timetrack-db-admins --query id -o tsv
```

## 3. Make the backup encryption key

Nightly database dumps are encrypted with an age key before they leave the network. The backup job holds only the public key, so it can write backups but never read them.

On a computer you trust, ideally offline:

```bash
age-keygen -pq -o "timetrack backup key.txt"
```

`-pq` makes a post-quantum key, which stays secure even against future quantum computers; that matters for backups kept 7 years. It needs age 1.3 or later (`age --version`). The file holds the private key (`AGE-SECRET-KEY-PQ-1...`) and, in a comment, the public key (`age1pq1...`, about 2,000 characters). The backup image and restore test use age 1.3.1, so both kinds of key work.

1. Copy the public key into step 4.
2. Print the file and put it in the office safe.
3. Copy it to an encrypted USB drive kept off-site by the owner.
4. Keep it for step 11, where it goes into the `restore-test` GitHub environment.
5. Delete it from the computer once those three copies exist.

Without the private key, layers 3 and 4 of the continuity plan cannot be read. Nobody, including Microsoft, can recover it.

### Optional: offsite bucket at a second provider

Layer 4 of the continuity plan is a copy of each nightly dump at a provider other than Microsoft, so the data survives losing the whole Azure account. Any S3-compatible service works (Backblaze B2, Wasabi, AWS S3 and others).

1. Open an account at the provider under a different email and payment method from the Azure account.
2. Create a bucket in a Canadian region if the provider has one. Check their region list; if there is none, note in the continuity plan where the copy lives.
3. Turn on **object lock** in compliance mode with a default retention of 90 days. On most providers this can only be chosen when the bucket is created.
4. Create an access key that can write to that bucket only. It does not need to delete or read.
5. Note the bucket name, the S3 endpoint URL (for example `https://s3.ca-east-006.backblazeb2.com`), the key ID and the secret.

Skip this section and leave the offsite settings empty if you are not ready. The Azure backup copies still run, and you can add it later by repeating steps 4, 6 and 9.

## 4. Fill in the parameter file

Edit `infra/prod.bicepparam`. Nothing in it is secret, so it is committed to the repository.

| Setting | Value |
|---|---|
| `dbAdminGroupObjectId` | Object ID from step 2 |
| `dbAdminGroupName` | `Timetrack DB Admins` |
| `backupAgeRecipient` | Public key from step 3 (`age1pq1...`) |
| `alertEmail` | A shared mailbox that someone reads; backup and export failures go here |
| `firstAdminEmail`, `firstAdminName` | The first person who can sign in. Their email must match their Microsoft 365 sign-in exactly. |
| `offsiteS3Bucket`, `offsiteS3Endpoint` | From step 3, or leave empty |
| `sharepointSiteId`, `exportGraphClientId` | Leave empty for now; see "Weekly export to SharePoint" in step 14 |
| `publicUrl` | Leave empty until step 12 |
| `deployWorkloads` | Leave `false` |

Commit the change.

## 5. First deployment (foundation)

```bash
az deployment group create -g timetrack-prod \
  --template-file infra/main.bicep --parameters infra/prod.bicepparam \
  --name foundation
```

This takes 15 to 25 minutes, mostly for the database. When it finishes, save the outputs:

```bash
az deployment group show -g timetrack-prod -n foundation --query properties.outputs -o json
```

You need `appUrl`, `entraRedirectUri`, `keyVaultName`, `acrName` and `backupAccountName` in the next steps. The web address is fixed from this point: `https://timetrack-<suffix>.azurewebsites.net`.

## 6. Register the sign-in app and add Key Vault secrets

### Sign-in app

In the Entra admin centre, under **App registrations**, choose **New registration**:

- Name: `Timetrack`
- Supported account types: **this organizational directory only** (single tenant)
- Redirect URI: platform **Web**, value `entraRedirectUri` from step 5

Then:

1. Copy the **Application (client) ID**.
2. Under **Certificates & secrets**, create a client secret with a 24-month expiry. Copy the **Value** (not the ID) now; it is shown once. Put a reminder in the calendar a month before it expires.
3. Under **Enterprise applications**, open `Timetrack`, set **Assignment required** to Yes, and assign the staff who will use it (a group is easiest). See "Recommended Entra ID settings" in `docs/Security.md`.

### Key Vault secrets

Key Vault uses Azure role-based access. Being Owner does not let you write secrets, so first give yourself the Secrets Officer role on this vault:

```bash
KV=<keyVaultName from step 5>
az role assignment create --role "Key Vault Secrets Officer" \
  --assignee "$(az ad signed-in-user show --query id -o tsv)" \
  --scope "$(az keyvault show -n $KV --query id -o tsv)"
```

Wait a minute for the role to take effect, then add the secrets:

```bash
az keyvault secret set --vault-name $KV -n auth-secret         --value "$(openssl rand -base64 32)" -o none
az keyvault secret set --vault-name $KV -n entra-client-id     --value "<Application (client) ID>" -o none
az keyvault secret set --vault-name $KV -n entra-client-secret --value "<client secret value>" -o none

# Only if you set up the offsite bucket in step 3:
az keyvault secret set --vault-name $KV -n offsite-s3-key-id   --value "<key id>" -o none
az keyvault secret set --vault-name $KV -n offsite-s3-secret   --value "<secret>" -o none
```

To keep secrets out of your shell history, put a space before each command (bash and zsh skip those when `HISTCONTROL=ignorespace` is set), or paste them into the portal instead.

## 7. Connect GitHub to Azure

GitHub signs in to Azure with a federated credential, so no Azure password is stored in GitHub.

### Deploy identity

```bash
RG=timetrack-prod
APP_ID=$(az ad app create --display-name "Timetrack GitHub deploy" --query appId -o tsv)
az ad sp create --id $APP_ID -o none
az ad app federated-credential create --id $APP_ID --parameters '{
  "name": "github-production",
  "issuer": "https://token.actions.githubusercontent.com",
  "subject": "repo:alesarte@371615761/timetrack@1504931434:environment:production",
  "audiences": ["api://AzureADTokenExchange"]
}'
RG_ID=$(az group show -n $RG --query id -o tsv)
ACR_ID=$(az acr show -n <acrName from step 5> --query id -o tsv)
az role assignment create --assignee $APP_ID --role Contributor --scope $RG_ID
az role assignment create --assignee $APP_ID --role AcrPush --scope $ACR_ID
echo "AZURE_CLIENT_ID=$APP_ID"
```

GitHub identifies this repository to Azure with its permanent account and repository numbers (`alesarte@371615761/timetrack@1504931434`), so the subject must use that form. If a Deploy run fails with "No matching federated identity record found", the log line `subject claim - ...` shows the exact value to use.

The deploy identity can update the app and jobs in this resource group and push images. It cannot read Key Vault secrets, the database or backups, and it cannot remove the delete locks.

### GitHub settings

In the repository, under **Settings > Environments**, create an environment named `production`. Add yourself as a **required reviewer** if you want to approve each release by hand; otherwise every change that passes CI on `main` goes live.

Under **Settings > Secrets and variables > Actions > Variables**, add these repository variables:

| Variable | Value |
|---|---|
| `AZURE_CLIENT_ID` | From the commands above |
| `AZURE_TENANT_ID` | `az account show --query tenantId -o tsv` |
| `AZURE_SUBSCRIPTION_ID` | `az account show --query id -o tsv` |
| `AZURE_RESOURCE_GROUP` | `timetrack-prod` |
| `ACR_NAME` | `acrName` from step 5 |

These are identifiers, not secrets.

## 8. Push the first images

In GitHub, open **Actions > Deploy > Run workflow** on `main`.

Because the web app does not exist yet, the workflow builds the three images (app, database setup, backup), pushes them, tags them `latest`, and stops with the notice "No web app yet". That is the expected result. It takes about 10 minutes.

## 9. Second deployment (web app and jobs)

```bash
az deployment group create -g timetrack-prod \
  --template-file infra/main.bicep --parameters infra/prod.bicepparam \
  --parameters deployWorkloads=true --name workloads
```

This adds the web app, the database setup job, the nightly backup job, the weekly export job (if configured), the failure alerts, and locks that stop anyone deleting the database, the backups, the receipt files or Key Vault by accident. Allow 10 minutes.

You can set `deployWorkloads = true` in `prod.bicepparam` and commit it, so later runs of the template don't need the extra parameter.

## 10. First release and first sign-in

Run **Actions > Deploy > Run workflow** on `main` again. This time it:

1. Runs the database setup job, which creates the database logins (one each for the app, backup and export, with only the access each needs), applies the database migrations, and creates the first admin from step 4.
2. Points the web app and jobs at the new images.
3. Waits until `/api/health` reports the new version.

From now on this happens by itself after every change to `main` that passes CI.

Then:

1. Open `appUrl`. The first load after a release can take 30 seconds.
2. Sign in with the Microsoft 365 account from `firstAdminEmail`.
3. Open **Manage > Settings**. Fill in the company name, address, GST/HST number, currency, tax rates and invoice prefix.

If sign-in fails, see "Troubleshooting" in step 14.

## 11. Check backups, set up the restore test, lock the backup policy

### Run the first backup now

Rather than wait for 02:15:

```bash
az containerapp job start -n timetrack-backup -g timetrack-prod
az containerapp job execution list -n timetrack-backup -g timetrack-prod -o table   # wait for Succeeded
```

Confirm the file arrived:

```bash
az storage blob list --auth-mode login --account-name <backupAccountName> -c dbdumps -o table
```

Listing needs the Storage Blob Data Reader role on the backup account; give it to yourself the same way as the Key Vault role in step 6. If you set up the offsite bucket, check it in the provider's console too.

### Monthly restore test

The test downloads the newest dump on the 1st of each month, decrypts it, restores it into a throwaway database and runs integrity checks. A failure opens a GitHub issue.

1. Create a second identity, so the deploy identity never touches backups:

   ```bash
   R_ID=$(az ad app create --display-name "Timetrack restore test" --query appId -o tsv)
   az ad sp create --id $R_ID -o none
   az ad app federated-credential create --id $R_ID --parameters '{
     "name": "github-restore-test",
     "issuer": "https://token.actions.githubusercontent.com",
     "subject": "repo:alesarte@371615761/timetrack@1504931434:environment:restore-test",
     "audiences": ["api://AzureADTokenExchange"]
   }'
   az role assignment create --assignee $R_ID --role "Storage Blob Data Reader" \
     --scope "$(az storage account show -n <backupAccountName> --query id -o tsv)"
   echo "AZURE_RESTORE_CLIENT_ID=$R_ID"
   ```

2. In GitHub, create an environment named `restore-test`. Add a secret `AGE_PRIVATE_KEY` holding the whole private key line from step 3. Under **Deployment branches**, allow `main` only.
3. Add repository variables `AZURE_RESTORE_CLIENT_ID` (from above) and `BACKUP_ACCOUNT` (`backupAccountName`).
4. Run **Actions > Monthly restore test > Run workflow** and check it passes.

### Lock the backup policy

The backup container has a 90-day immutability policy, so nobody can delete or overwrite a dump for 90 days. Until the policy is **locked**, an Azure administrator could still remove it. Once the restore test has passed:

1. In the portal, open the backup storage account, then **Containers > dbdumps > Access policy**.
2. Choose the time-based retention policy and **Lock policy**.

Locking cannot be undone and the period can never be shortened. Storage for 90 days of dumps costs a few dollars a month at this size.

### Fill in the continuity plan

Open `docs/Business Continuity Plan.md` and fill in the owner, review date and the roles table. Record where the two offline key copies are kept.

## 12. Custom domain (optional)

To use an address such as `time.yourcompany.ca`:

1. In the portal, open the web app, then **Custom domains > Add custom domain**. Choose **App Service Managed Certificate**. The portal shows a TXT record and a CNAME record to add at your DNS provider.
2. Add both records and finish the wizard. The certificate is issued and renewed by Azure.
3. In the `Timetrack` app registration, add `https://time.yourcompany.ca/api/auth/callback/microsoft-entra-id` as a second redirect URI.
4. Set `publicUrl = 'https://time.yourcompany.ca'` in `prod.bicepparam`, commit it, and rerun step 9. This changes the address the app uses for sign-in.
5. Sign in at the new address, then remove the old redirect URI.

## 13. Bring over Harvest data and invite people

### Import from Harvest

1. In Harvest, create a personal access token (Harvest ID > Developers). Use an Administrator account, so the import sees every project and person.
2. In Timetrack, open **Manage > Import from Harvest**, paste the token and account ID, and choose **Check connection**. It shows what will be imported.
3. Choose **Start import**. A few years of data takes several minutes; you can leave the page and come back.
4. Check a few weeks of time, two or three invoices, and the uninvoiced report against Harvest.
5. Revoke the token in Harvest. Timetrack does not store it.

You can run the import again at any point before switching over. It updates what changed and does not duplicate anything. Do a last run on the day you stop using Harvest.

People imported from Harvest keep their Harvest role and active status. Check the **Team** page afterwards; only people with an active user here can sign in.

### Invoice numbers

If you will keep issuing invoices from Timetrack, set **Manage > Settings > Next invoice number** to one more than the last Harvest invoice, so the sequence continues.

### Invite people

On the **Team** page, add each person with the email they use for Microsoft 365. They can sign in straight away; there is no invitation email. Also assign them to the `Timetrack` enterprise app in Entra if you turned on "Assignment required".

---

## 14. Running it day to day

### Releases

Merge to `main`. CI runs, then Deploy releases it. The database is updated before the app switches, and if that step fails the running version is left alone.

### Rolling back

Run **Actions > Deploy > Run workflow** and enter the commit to go back to (from the repository's commit history). Images for past releases are kept in the registry, so a rollback takes about five minutes.

Database changes are not reversed by a rollback. Migrations in this project only add things, so an older version keeps working against a newer database. If that ever changes, the migration's notes will say so.

### Weekly export to SharePoint

Layer 8 of the continuity plan. To turn it on:

1. Register an app named `Timetrack export` with the Microsoft Graph **application** permission `Sites.Selected`, and grant admin consent.
2. Give it write access to one SharePoint site only. This uses a Graph call (`POST /sites/{site-id}/permissions`) or the PnP PowerShell command `Grant-PnPAzureADAppSitePermission`; your Microsoft 365 admin will know which they use.
3. Create a client secret and store it in Key Vault as `export-graph-client-secret`.
4. Set `sharepointSiteId` (the Graph site id, in the form `host,guid,guid`) and `exportGraphClientId` in `prod.bicepparam`, commit, and rerun step 9.
5. Run the job once: `az containerapp job start -n timetrack-export -g timetrack-prod`, then look for the zip in the site's "Timetrack exports" folder.

### Auto, Dext and payroll email

All three stay off until they are set up. Holidays need no setup.

**Auto and Ask Claude: the Claude key.** One key turns on both. In claude.ai, an owner opens Organization settings, Billing, API credits, and links a Console organization. In that Console organization, make a workspace for Timetrack, set a monthly spend limit on it, and create a key in it. Then, in Cloud Shell:

```bash
KV=$(az keyvault list -g timetrack-prod --query "[0].name" -o tsv)
APP=$(az webapp list -g timetrack-prod --query "[0].name" -o tsv)
read -rs KEY && az keyvault secret set --vault-name $KV -n anthropic-api-key --value "$KEY" -o none; unset KEY
az webapp config appsettings set -g timetrack-prod -n $APP -o none --settings \
  "ANTHROPIC_API_KEY=@Microsoft.KeyVault(VaultName=$KV;SecretName=anthropic-api-key)" "AUTO_MODEL=<model ID>"
```

Put the same model ID in `autoModel` in `infra/prod.bicepparam`, or a later rerun of step 9 switches Auto off.

**Auto: reading Outlook and Teams.** On the sign-in app registration, open Authentication and add the web redirect URI `https://<app address>/api/auto/callback`. Open API permissions, add the Microsoft Graph *delegated* permissions `User.Read`, `Calendars.Read`, `Mail.Read` and `Chat.Read`, then choose Grant admin consent. Each person can then read only what they can already open themselves.

**Sending from one mailbox (Dext and payroll).** Don't add `Mail.Send` under API permissions, because that covers every mailbox. Give the app the role in Exchange Online for one mailbox instead, from Exchange Online PowerShell:

```powershell
New-ServicePrincipal -AppId <sign-in app ID> -ObjectId <enterprise application object ID> -DisplayName "Timetrack"
New-ManagementScope -Name "Timetrack mailbox" -RecipientRestrictionFilter "PrimarySmtpAddress -eq '<mailbox>'"
New-ManagementRoleAssignment -App <sign-in app ID> -Role "Application Mail.Send" -CustomResourceScope "Timetrack mailbox"
Test-ServicePrincipalAuthorization -Identity <sign-in app ID> -Resource <mailbox>
```

The object ID is the one under Enterprise applications, not App registrations. The change can take up to two hours. Then, in Timetrack, open Settings, Connections, enter the addresses and choose Send me a test email.

### QuickBooks Online

1. At developer.intuit.com, create an app with the Accounting scope. Under Production, fill in the app details and the assessment questionnaire; the production keys appear once Intuit approves it.
2. Under Production redirect URIs, add `https://<app address>/api/quickbooks/callback` exactly.
3. In Cloud Shell, store the two keys. Each line waits for you to paste a key and press Enter; nothing is shown.

```bash
KV=$(az keyvault list -g timetrack-prod --query "[0].name" -o tsv)
APP=$(az webapp list -g timetrack-prod --query "[0].name" -o tsv)
read -rs V && az keyvault secret set --vault-name $KV -n quickbooks-client-id --value "$V" -o none; unset V
read -rs V && az keyvault secret set --vault-name $KV -n quickbooks-client-secret --value "$V" -o none; unset V
az webapp config appsettings set -g timetrack-prod -n $APP -o none --settings \
  "QUICKBOOKS_CLIENT_ID=@Microsoft.KeyVault(VaultName=$KV;SecretName=quickbooks-client-id)" \
  "QUICKBOOKS_CLIENT_SECRET=@Microsoft.KeyVault(VaultName=$KV;SecretName=quickbooks-client-secret)"
```

4. Set `quickbooks` to `true` in `infra/prod.bicepparam`, or a later rerun of step 9 switches it off.
5. In Timetrack, open Settings, Connections, choose Connect QuickBooks, then pick the items and tax codes. Nothing is sent until these are saved.

### Employee costs

Costs opens for one person only, named by their Microsoft 365 sign-in address. They must also be an administrator in Timetrack.

```bash
APP=$(az webapp list -g timetrack-prod --query "[0].name" -o tsv)
az webapp config appsettings set -g timetrack-prod -n $APP -o none --settings "OWNER_EMAIL=<your sign-in address>"
```

Put the same address in `ownerEmail` in `infra/prod.bicepparam`, or a later rerun of step 9 closes Costs to everyone. Don't commit that change if the repository is public.

### Accountant

Under Settings, Accountants, add the accountant's name and Microsoft 365 sign-in. It must be an account in your own tenant, and it can't belong to an active team member. If a Harvest import added them to the team, make them inactive under Team first.

### Claude connector

Needs no keys. An owner of the Claude team opens Organization settings, Connectors, adds a custom connector, and enters `https://<app address>/api/mcp`. Each person then opens Settings, Connectors in Claude, finds Timetrack and chooses Connect.

### Emergency database access

The database has no public address. It can only be reached from inside the Timetrack private network.

- **To undo damage,** use point-in-time restore in the portal (runbook A in the continuity plan). This needs no database sign-in.
- **To run SQL by hand,** a member of `Timetrack DB Admins` needs a machine inside the network, such as a temporary small Linux VM in a new subnet of `timetrack-vnet`. From there:

  ```bash
  az login
  export PGPASSWORD=$(az account get-access-token --resource-type oss-rdbms --query accessToken -o tsv)
  psql "host=<databaseHost> dbname=timetrack user='Timetrack DB Admins' sslmode=require"
  ```

  Delete the VM when finished. Every change made this way bypasses the app's audit log, so write down what you did.

### Rotating secrets

| Secret | How |
|---|---|
| Sign-in client secret | Create a new one on the app registration, update `entra-client-secret` in Key Vault, restart the web app, then delete the old one. |
| `auth-secret` | Set a new random value and restart the web app. Everyone has to sign in again. |
| Offsite bucket key | Create a new key at the provider, update `offsite-s3-key-id` and `offsite-s3-secret`. The next nightly run uses it. |
| age backup key | Make a new key pair, update `backupAgeRecipient` and rerun step 9, update `AGE_PRIVATE_KEY`. Keep the old private key until the last dump made with it has expired (7 years). |

The web app reads Key Vault references when it starts, so restart it after a change: `az webapp restart -n <appName> -g timetrack-prod`.

### Cost

The template is sized for a small team: a Basic (B1) App Service plan and a Burstable B1ms database. A rough figure in Canada Central is **US$35 to 50 a month**:

| What | Approx. US$ a month |
|---|---|
| Web app, App Service B1 Linux | 13–18 |
| Database, Burstable B1ms with 32 GB storage and geo-redundant backups | 15–22 |
| Container registry, Basic | 5 |
| Storage, logs, Key Vault, scheduled jobs, private DNS | 2–8 |

These are estimates, not a quote. Prices change and vary by agreement, so check the Azure pricing calculator before committing.

**Azure free account.** New Azure customers can sign up for a free account. Its terms change, so check Microsoft's free account page, but it has typically included a credit for the first 30 days and 12 months of some services at no charge, including a B1ms PostgreSQL server with 32 GB of storage. If those terms still apply, the first month is covered by the credit and the database is free for the first year, bringing the bill to roughly US$20–30 a month for that year. The free services stop being free after 12 months; nothing is switched off, the normal rates simply start.

**When to size up.** Past about 15 people, or if reports become slow, change the database to `Standard_B2ms` and the plan to `P0v3` in `infra/main.bicep` and rerun step 9. Both changes take a few minutes and keep all data.

**Set a budget alert.** In the portal, open **Cost Management > Budgets**, create a monthly budget on the `timetrack-prod` resource group (for example US$60), and add an email alert at 80% and 100%. Azure then emails you before a surprise turns into a bill.

### Troubleshooting

| Symptom | Likely cause |
|---|---|
| A deployment fails with `AadAuthOperationCannotBePerformedWhenServerIsNotAccessible` | The database server was still applying an earlier change. Check it shows `Ready` (`az postgres flexible-server list -g timetrack-prod -o table`) and run the deployment again. |
| Sign-in says the redirect URI doesn't match | The redirect URI on the app registration differs from `entraRedirectUri` (check `https`, and no trailing slash). |
| Sign-in works at Microsoft but Timetrack says "Sign-in was refused" | The email isn't an active user on the Team page, or differs from the Microsoft 365 sign-in name. |
| Web app shows "Application Error" or Key Vault references show red in **Configuration** | A secret is missing or misnamed, or the app identity's role on Key Vault hasn't applied yet. Wait five minutes and restart. |
| `/api/health` returns 503 | The app cannot reach the database. Check the web app's log stream for the message. |
| Deploy fails at "Update the database" | Read the database setup job's log in Log Analytics (the error message names the query). |
| Jobs or the app can't pull images | The identity's AcrPull role is still applying, or the `latest` tag is missing (rerun step 8). |
| Calls to Harvest, Microsoft Graph or the offsite bucket time out | The app subnet uses Azure's default outbound access. If your subscription has turned that off, add a NAT gateway to the `app` and `jobs` subnets. |

Logs: the web app's **Log stream** for live output; Log Analytics (`timetrack-logs-<suffix>`) for jobs, with `ContainerAppConsoleLogs_CL | where ContainerJobName_s == "timetrack-backup"`.

### Not yet tested on real Azure

The template compiles cleanly, the images build, and the database setup, the app and the export job have been run end to end against a local PostgreSQL with the same logins and permissions as production, including token-based database sign-in. These parts depend on Azure itself and will be first exercised by your deployment:

- Managed identity tokens from App Service and Container Apps reaching the database
- Key Vault references and registry pulls by managed identity
- The Container Apps jobs' schedules and the alert rules
- The GitHub workflows' Azure steps (Deploy, restore test)

If one of them fails, the error will appear in the step that runs it, and nothing earlier needs to be redone.
