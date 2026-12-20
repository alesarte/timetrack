using './main.bicep'

// Fill these in before the first deployment.
param dbAdminGroupObjectId = '<object id of the Entra group "Timetrack DB Admins">'
param dbAdminGroupName = 'Timetrack DB Admins'
param backupAgeRecipient = '<age1... public key; keep the private key offline>'
param appImage = 'ghcr.io/<github-org>/timetrack:latest'
param alertEmail = '<ops mailbox>'
