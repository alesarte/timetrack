using './main.bicep'

// Fill these in before the first deployment. See docs/Deployment Guide.md, step 4.
// Nothing in this file is secret; secrets go in Key Vault (step 6).

// Microsoft Entra group whose members can administer the database in an emergency
param dbAdminGroupObjectId = '<object id of the Entra group "Timetrack DB Admins">'
param dbAdminGroupName = 'Timetrack DB Admins'

// age PUBLIC key (starts with age1...). The private key stays offline.
param backupAgeRecipient = '<age1...>'

// Where failure alerts go (a shared mailbox is best)
param alertEmail = '<ops mailbox>'

// The first person who can sign in. They add everyone else.
param firstAdminEmail = '<your Microsoft 365 email>'
param firstAdminName = '<First Last>'

// Optional: offsite backup copy at a second provider (S3-compatible, object lock on).
// Leave both empty to skip; the Azure backup copies still run.
param offsiteS3Bucket = ''
param offsiteS3Endpoint = ''

// Optional: weekly CSV export to SharePoint. Leave empty to skip.
param sharepointSiteId = ''
param exportGraphClientId = ''

// Optional: your own web address once a custom domain is set up (step 12)
param publicUrl = ''

// Set to true for the second pass (step 9), or pass -p deployWorkloads=true
param deployWorkloads = false
