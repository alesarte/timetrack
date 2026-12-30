// Timetrack production environment on Azure (Canada).
// See docs/Deployment Guide.md. Deployed in two passes:
//   1. deployWorkloads=false  network, database, storage, Key Vault, registry, identities
//   2. deployWorkloads=true   web app and the scheduled jobs (needs images and secrets in place)
//   az deployment group create -g rg-timetrack-prod -f infra/main.bicep -p infra/prod.bicepparam -p deployWorkloads=true
//
// Primary region Canada Central (Toronto). Geo-redundant copies go to the paired
// region Canada East (Quebec City), so all data stays in Canada.
//
// Nothing here uses a password to reach the database: every workload has its own
// managed identity and signs in to PostgreSQL with a short-lived Microsoft Entra token.

@description('Short name used in resource names')
param name string = 'timetrack'
param location string = 'canadacentral'
@description('false for the first pass; true once images are pushed and Key Vault secrets are set')
param deployWorkloads bool = false
@description('Entra ID group whose members administer the database')
param dbAdminGroupObjectId string
param dbAdminGroupName string
@description('age PUBLIC key used to encrypt logical backups')
param backupAgeRecipient string
@description('Image tag to run; the deploy workflow moves "latest" after each successful release')
param imageTag string = 'latest'
@description('Email for failure alerts')
param alertEmail string
@description('Email of the first Timetrack administrator, created if no administrator exists yet')
param firstAdminEmail string
param firstAdminName string = ''
@description('Public address if you add a custom domain, e.g. https://time.example.ca. Empty uses the azurewebsites.net address.')
param publicUrl string = ''

@description('Sign-in address of the one person who can see what the team costs. Empty: nobody can.')
param ownerEmail string = ''
@description('Offsite backup copy at a second provider (S3-compatible, object lock on). Leave empty to skip.')
param offsiteS3Bucket string = ''
param offsiteS3Endpoint string = ''
@description('Graph id of the SharePoint site that receives the weekly export (layer 8). Leave empty to skip the export job.')
param sharepointSiteId string = ''
@description('Client id of the app registration with Sites.Selected write access to that site only')
param exportGraphClientId string = ''
@description('The Claude model Auto uses. Leave empty to keep Auto switched off. The key goes in Key Vault as anthropic-api-key.')
param autoModel string = ''

@description('Set to true once the QuickBooks keys are in Key Vault as quickbooks-client-id and quickbooks-client-secret.')
param quickbooks bool = false

var suffix = uniqueString(resourceGroup().id)
var tags = { app: name, env: 'prod', dataClassification: 'confidential' }
var appHost = '${name}-${suffix}.azurewebsites.net'
var appUrl = empty(publicUrl) ? 'https://${appHost}' : publicUrl
var withOffsite = !empty(offsiteS3Bucket)
var withExport = !empty(sharepointSiteId)
// Database logins are named after the identities that use them.
var roleNames = { app: '${name}-app', migrate: '${name}-migrate', backup: '${name}-backup', export: '${name}-export' }


// ---------------------------------------------------------------------------
// Monitoring
// ---------------------------------------------------------------------------
resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: '${name}-logs-${suffix}'
  location: location
  tags: tags
  properties: {
    sku: { name: 'PerGB2018' }
    retentionInDays: 30 // the first 31 days of retention are included in the price
    workspaceCapping: { dailyQuotaGb: json('0.5') } // stops a logging fault from running up a bill
  }
}

resource insights 'Microsoft.Insights/components@2020-02-02' = {
  name: '${name}-ai-${suffix}'
  location: location
  kind: 'web'
  tags: tags
  properties: { Application_Type: 'web', WorkspaceResourceId: logs.id }
}

// ---------------------------------------------------------------------------
// Network: the database has no public endpoint
// ---------------------------------------------------------------------------
resource vnet 'Microsoft.Network/virtualNetworks@2023-11-01' = {
  name: '${name}-vnet'
  location: location
  tags: tags
  properties: {
    addressSpace: { addressPrefixes: ['10.40.0.0/16'] }
    subnets: [
      {
        name: 'app'
        properties: {
          addressPrefix: '10.40.1.0/24'
          // The app needs the internet for Microsoft sign-in and the Harvest import.
          // Set explicitly because new Azure networks are moving to "no outbound access" by default.
          // If outbound calls still fail, add a NAT gateway to this subnet (see the deployment guide).
          defaultOutboundAccess: true
          serviceEndpoints: [{ service: 'Microsoft.Storage' }]
          delegations: [{ name: 'web', properties: { serviceName: 'Microsoft.Web/serverFarms' } }]
        }
      }
      {
        name: 'db'
        properties: {
          addressPrefix: '10.40.2.0/24'
          delegations: [{ name: 'pg', properties: { serviceName: 'Microsoft.DBforPostgreSQL/flexibleServers' } }]
        }
      }
      {
        name: 'jobs'
        properties: {
          addressPrefix: '10.40.4.0/23'
          delegations: [{ name: 'aca', properties: { serviceName: 'Microsoft.App/environments' } }]
        }
      }
    ]
  }
}

resource dnsZone 'Microsoft.Network/privateDnsZones@2020-06-01' = {
  name: '${name}.private.postgres.database.azure.com'
  location: 'global'
  tags: tags
}

resource dnsLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2020-06-01' = {
  parent: dnsZone
  name: 'vnet'
  location: 'global'
  properties: { virtualNetwork: { id: vnet.id }, registrationEnabled: false }
}

// ---------------------------------------------------------------------------
// Database: Layer 1 (point-in-time restore, 35 days, geo-redundant to Canada East)
// ---------------------------------------------------------------------------
resource pg 'Microsoft.DBforPostgreSQL/flexibleServers@2024-08-01' = {
  name: '${name}-pg-${suffix}'
  location: location
  tags: tags
  sku: { name: 'Standard_B1ms', tier: 'Burstable' } // 1 vCore, 2 GB: enough for a small team; move to Standard_B2ms past about 15 people
  properties: {
    version: '16'
    storage: { storageSizeGB: 32, autoGrow: 'Enabled' }
    backup: { backupRetentionDays: 35, geoRedundantBackup: 'Enabled' }
    highAvailability: { mode: 'Disabled' } // set to ZoneRedundant for automatic failover (doubles DB cost)
    network: {
      delegatedSubnetResourceId: '${vnet.id}/subnets/db'
      privateDnsZoneArmResourceId: dnsZone.id
      publicNetworkAccess: 'Disabled'
    }
    authConfig: {
      activeDirectoryAuth: 'Enabled'
      passwordAuth: 'Disabled' // Entra ID tokens only: no database passwords exist to leak
      tenantId: subscription().tenantId
    }
  }
  dependsOn: [dnsLink]
}

// The server accepts one change at a time and refuses others while it is busy, so the
// changes below run in sequence: setting, then database, then each administrator.
resource pgAdmin 'Microsoft.DBforPostgreSQL/flexibleServers/administrators@2024-08-01' = {
  parent: pg
  name: dbAdminGroupObjectId
  properties: { principalType: 'Group', principalName: dbAdminGroupName, tenantId: subscription().tenantId }
  dependsOn: [pgDb]
}

resource pgSsl 'Microsoft.DBforPostgreSQL/flexibleServers/configurations@2024-08-01' = {
  parent: pg
  name: 'require_secure_transport'
  properties: { value: 'on', source: 'user-override' }
}

resource pgDb 'Microsoft.DBforPostgreSQL/flexibleServers/databases@2024-08-01' = {
  parent: pg
  name: 'timetrack'
  dependsOn: [pgSsl]
}

resource pgDiag 'Microsoft.Insights/diagnosticSettings@2021-05-01-preview' = {
  name: 'to-logs'
  scope: pg
  properties: {
    workspaceId: logs.id
    logs: [{ categoryGroup: 'audit', enabled: true }, { categoryGroup: 'allLogs', enabled: true }]
  }
}

// ---------------------------------------------------------------------------
// Storage: receipts (primary region) and backups (Canada East, immutable)
// ---------------------------------------------------------------------------
resource files 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: 'ttfiles${suffix}'
  location: location
  tags: tags
  kind: 'StorageV2'
  sku: { name: 'Standard_RAGZRS' } // zone + geo redundant, readable in Canada East
  properties: {
    allowBlobPublicAccess: false
    allowSharedKeyAccess: false // managed identity only
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
    publicNetworkAccess: 'Enabled'
    networkAcls: { defaultAction: 'Deny', bypass: 'AzureServices', virtualNetworkRules: [{ id: '${vnet.id}/subnets/app', action: 'Allow' }] }
  }
}

resource filesBlob 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' = {
  parent: files
  name: 'default'
  properties: {
    isVersioningEnabled: true
    deleteRetentionPolicy: { enabled: true, days: 90 }
    containerDeleteRetentionPolicy: { enabled: true, days: 90 }
    changeFeed: { enabled: true }
    restorePolicy: { enabled: true, days: 30 } // point-in-time restore for receipts
  }
}

resource receipts 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: filesBlob
  name: 'receipts'
  properties: { publicAccess: 'None' }
}

resource backups 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: 'ttbackup${suffix}'
  location: 'canadaeast' // different region from the database
  tags: tags
  kind: 'StorageV2'
  sku: { name: 'Standard_GRS' }
  properties: {
    accessTier: 'Cool'
    allowBlobPublicAccess: false
    allowSharedKeyAccess: false
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
    immutableStorageWithVersioning: { enabled: true }
  }
}

resource backupsBlob 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' = {
  parent: backups
  name: 'default'
  properties: {
    isVersioningEnabled: true
    deleteRetentionPolicy: { enabled: true, days: 30 }
    containerDeleteRetentionPolicy: { enabled: true, days: 30 }
  }
}

// WORM: nobody, including an administrator or ransomware with admin rights,
// can delete or overwrite a backup for 90 days. Lock the policy after the first
// successful test (see the continuity plan); once locked it cannot be shortened.
resource dbBackups 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: backupsBlob
  name: 'dbdumps'
  properties: {
    publicAccess: 'None'
    immutableStorageWithVersioning: { enabled: true }
  }
}

resource dbBackupsPolicy 'Microsoft.Storage/storageAccounts/blobServices/containers/immutabilityPolicies@2023-05-01' = {
  parent: dbBackups
  name: 'default'
  properties: { immutabilityPeriodSinceCreationInDays: 90, allowProtectedAppendWrites: false }
}

resource backupsLifecycle 'Microsoft.Storage/storageAccounts/managementPolicies@2023-05-01' = {
  parent: backups
  name: 'default'
  properties: {
    policy: {
      rules: [
        {
          name: 'archive-old-dumps'
          type: 'Lifecycle'
          definition: {
            filters: { blobTypes: ['blockBlob'], prefixMatch: ['dbdumps/daily/'] }
            actions: { baseBlob: { tierToArchive: { daysAfterModificationGreaterThan: 120 }, delete: { daysAfterModificationGreaterThan: 2555 } } } // keep 7 years (CRA record keeping)
          }
        }
      ]
    }
  }
}

// ---------------------------------------------------------------------------
// Secrets
// ---------------------------------------------------------------------------
resource kv 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: take('${name}-kv-${suffix}', 24) // Key Vault names are limited to 24 characters
  location: location
  tags: tags
  properties: {
    tenantId: subscription().tenantId
    sku: { family: 'A', name: 'standard' }
    enableRbacAuthorization: true
    enableSoftDelete: true
    softDeleteRetentionInDays: 90
    enablePurgeProtection: true
  }
}

// ---------------------------------------------------------------------------
// Container registry: images are pulled with managed identities, no registry passwords
// ---------------------------------------------------------------------------
resource acr 'Microsoft.ContainerRegistry/registries@2023-07-01' = {
  name: '${name}acr${suffix}'
  location: location
  tags: tags
  sku: { name: 'Basic' }
  properties: { adminUserEnabled: false }
}

// ---------------------------------------------------------------------------
// Identities: one per workload, each with only the access it needs
// ---------------------------------------------------------------------------
resource idApp 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = { name: roleNames.app, location: location, tags: tags }
resource idMigrate 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = { name: roleNames.migrate, location: location, tags: tags }
resource idBackup 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = { name: roleNames.backup, location: location, tags: tags }
resource idExport 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = { name: roleNames.export, location: location, tags: tags }

var roles = {
  keyVaultSecretsUser: '4633458b-17de-408a-b874-0445c86b69e6'
  blobContributor: 'ba92f5b4-2d11-453d-a403-e96b0029c9fe'
  acrPull: '7f951dda-4ed3-4680-a7ca-43fe172d538d'
}
resource pullApp 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(acr.id, idApp.id, roles.acrPull)
  scope: acr
  properties: { principalId: idApp.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.acrPull) }
}
resource pullMigrate 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(acr.id, idMigrate.id, roles.acrPull)
  scope: acr
  properties: { principalId: idMigrate.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.acrPull) }
}
resource pullBackup 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(acr.id, idBackup.id, roles.acrPull)
  scope: acr
  properties: { principalId: idBackup.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.acrPull) }
}
resource pullExport 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(acr.id, idExport.id, roles.acrPull)
  scope: acr
  properties: { principalId: idExport.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.acrPull) }
}

resource kvApp 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(kv.id, idApp.id, roles.keyVaultSecretsUser)
  scope: kv
  properties: { principalId: idApp.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.keyVaultSecretsUser) }
}
resource kvBackup 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(kv.id, idBackup.id, roles.keyVaultSecretsUser)
  scope: kv
  properties: { principalId: idBackup.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.keyVaultSecretsUser) }
}
resource kvExport 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(kv.id, idExport.id, roles.keyVaultSecretsUser)
  scope: kv
  properties: { principalId: idExport.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.keyVaultSecretsUser) }
}

// The app reads and writes receipts.
resource appBlob 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(files.id, idApp.id, roles.blobContributor)
  scope: files
  properties: { principalId: idApp.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.blobContributor) }
}

// The backup job may ADD blobs but the immutability policy stops it deleting or overwriting any.
resource backupBlob 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(backups.id, idBackup.id, roles.blobContributor)
  scope: backups
  properties: { principalId: idBackup.properties.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.blobContributor) }
}

// The setup job is a database administrator so it can create the other logins and apply migrations.
module migrateDbAdmin 'pg-admin.bicep' = {
  name: 'pg-admin-migrate'
  params: { serverName: pg.name, objectId: idMigrate.properties.principalId, principalName: roleNames.migrate }
  dependsOn: [pgAdmin] // the server accepts one administrator change at a time
}

// ---------------------------------------------------------------------------
// Jobs environment (inside the VNet, so jobs can reach the private database)
// ---------------------------------------------------------------------------
resource jobsEnv 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: '${name}-jobs'
  location: location
  tags: tags
  properties: {
    vnetConfiguration: { infrastructureSubnetId: '${vnet.id}/subnets/jobs', internal: true }
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: { customerId: logs.properties.customerId, sharedKey: logs.listKeys().primarySharedKey }
    }
  }
}

resource actionGroup 'Microsoft.Insights/actionGroups@2023-01-01' = {
  name: '${name}-alerts'
  location: 'global'
  properties: {
    groupShortName: 'timetrack'
    enabled: true
    emailReceivers: [{ name: 'ops', emailAddress: alertEmail, useCommonAlertSchema: true }]
  }
}

// ===========================================================================
// Second pass: workloads
// ===========================================================================
var dbHost = pg.properties.fullyQualifiedDomainName
var image = '${acr.properties.loginServer}/${name}:${imageTag}'

resource plan 'Microsoft.Web/serverfarms@2023-12-01' = if (deployWorkloads) {
  name: '${name}-plan'
  location: location
  tags: tags
  kind: 'linux'
  sku: { name: 'B1' } // 1 core, 1.75 GB: enough for a small team; P0v3 adds staging slots and autoscale
  properties: { reserved: true }
}

resource app 'Microsoft.Web/sites@2023-12-01' = if (deployWorkloads) {
  name: '${name}-${suffix}'
  location: location
  tags: tags
  identity: { type: 'UserAssigned', userAssignedIdentities: { '${idApp.id}': {} } }
  properties: {
    serverFarmId: plan.id
    httpsOnly: true
    virtualNetworkSubnetId: '${vnet.id}/subnets/app'
    clientCertEnabled: false
    keyVaultReferenceIdentity: idApp.id
    siteConfig: {
      linuxFxVersion: 'DOCKER|${image}'
      acrUseManagedIdentityCreds: true
      acrUserManagedIdentityID: idApp.properties.clientId
      alwaysOn: true
      ftpsState: 'Disabled'
      minTlsVersion: '1.2'
      http20Enabled: true
      vnetRouteAllEnabled: true
      healthCheckPath: '/api/health'
      appSettings: [
        { name: 'APPLICATIONINSIGHTS_CONNECTION_STRING', value: insights.properties.ConnectionString }
        { name: 'AUTH_URL', value: appUrl }
        { name: 'AUTH_SECRET', value: '@Microsoft.KeyVault(VaultName=${kv.name};SecretName=auth-secret)' }
        { name: 'AUTH_MICROSOFT_ENTRA_ID_ID', value: '@Microsoft.KeyVault(VaultName=${kv.name};SecretName=entra-client-id)' }
        { name: 'AUTH_MICROSOFT_ENTRA_ID_SECRET', value: '@Microsoft.KeyVault(VaultName=${kv.name};SecretName=entra-client-secret)' }
        { name: 'AUTH_MICROSOFT_ENTRA_ID_TENANT_ID', value: tenant().tenantId }
        { name: 'ANTHROPIC_API_KEY', value: empty(autoModel) ? '' : '@Microsoft.KeyVault(VaultName=${kv.name};SecretName=anthropic-api-key)' }
        { name: 'AUTO_MODEL', value: autoModel }
        { name: 'OWNER_EMAIL', value: ownerEmail } // the only person who can open Costs
        { name: 'QUICKBOOKS_CLIENT_ID', value: quickbooks ? '@Microsoft.KeyVault(VaultName=${kv.name};SecretName=quickbooks-client-id)' : '' }
        { name: 'QUICKBOOKS_CLIENT_SECRET', value: quickbooks ? '@Microsoft.KeyVault(VaultName=${kv.name};SecretName=quickbooks-client-secret)' : '' }
        { name: 'AZURE_CLIENT_ID', value: idApp.properties.clientId }
        { name: 'DATABASE_URL', value: 'postgresql://${roleNames.app}@${dbHost}:5432/timetrack?sslmode=require' }
        { name: 'DATABASE_AUTH', value: 'entra' }
        { name: 'RECEIPTS_CONTAINER_URL', value: '${files.properties.primaryEndpoints.blob}receipts' }
        { name: 'WEBSITES_PORT', value: '3000' }
      ]
    }
  }
  dependsOn: [kvApp, appBlob, pullApp]
}

// Database setup job, started by the deploy workflow before each release.
resource migrateJob 'Microsoft.App/jobs@2024-03-01' = if (deployWorkloads) {
  name: '${name}-migrate'
  location: location
  tags: tags
  identity: { type: 'UserAssigned', userAssignedIdentities: { '${idMigrate.id}': {} } }
  properties: {
    environmentId: jobsEnv.id
    configuration: {
      triggerType: 'Manual'
      manualTriggerConfig: { parallelism: 1, replicaCompletionCount: 1 }
      replicaTimeout: 1800
      replicaRetryLimit: 0
      registries: [{ server: acr.properties.loginServer, identity: idMigrate.id }]
    }
    template: {
      containers: [
        {
          name: 'migrate'
          image: '${acr.properties.loginServer}/${name}-migrate:${imageTag}'
          resources: { cpu: json('0.5'), memory: '1Gi' }
          env: [
            { name: 'DATABASE_HOST', value: dbHost }
            { name: 'DATABASE_NAME', value: 'timetrack' }
            { name: 'MIGRATE_ROLE', value: roleNames.migrate }
            { name: 'AZURE_CLIENT_ID', value: idMigrate.properties.clientId }
            { name: 'APP_ROLE', value: roleNames.app }
            { name: 'APP_OID', value: idApp.properties.principalId }
            { name: 'READER_ROLES', value: '${roleNames.backup}:${idBackup.properties.principalId},${roleNames.export}:${idExport.properties.principalId}' }
            { name: 'FIRST_ADMIN_EMAIL', value: firstAdminEmail }
            { name: 'FIRST_ADMIN_NAME', value: firstAdminName }
          ]
        }
      ]
    }
  }
  dependsOn: [migrateDbAdmin, pullMigrate]
}

// Layer 3: nightly encrypted logical backup
resource backupJob 'Microsoft.App/jobs@2024-03-01' = if (deployWorkloads) {
  name: '${name}-backup'
  location: location
  tags: tags
  identity: { type: 'UserAssigned', userAssignedIdentities: { '${idBackup.id}': {} } }
  properties: {
    environmentId: jobsEnv.id
    configuration: {
      triggerType: 'Schedule'
      scheduleTriggerConfig: { cronExpression: '15 7 * * *', parallelism: 1, replicaCompletionCount: 1 } // 02:15 Toronto (EST)
      replicaTimeout: 3600
      replicaRetryLimit: 2
      registries: [{ server: acr.properties.loginServer, identity: idBackup.id }]
      secrets: withOffsite ? [
        { name: 's3-key-id', keyVaultUrl: '${kv.properties.vaultUri}secrets/offsite-s3-key-id', identity: idBackup.id }
        { name: 's3-secret', keyVaultUrl: '${kv.properties.vaultUri}secrets/offsite-s3-secret', identity: idBackup.id }
      ] : []
    }
    template: {
      containers: [
        {
          name: 'backup'
          image: '${acr.properties.loginServer}/${name}-backup:${imageTag}'
          resources: { cpu: json('0.5'), memory: '1Gi' }
          env: concat([
            { name: 'DATABASE_URL', value: 'postgresql://${roleNames.backup}@${dbHost}:5432/timetrack?sslmode=require' }
            { name: 'AZURE_CLIENT_ID', value: idBackup.properties.clientId }
            { name: 'AGE_RECIPIENT', value: backupAgeRecipient }
            { name: 'AZURE_BACKUP_CONTAINER_URL', value: '${backups.properties.primaryEndpoints.blob}dbdumps' }
          ], withOffsite ? [
            { name: 'S3_BUCKET', value: offsiteS3Bucket }
            { name: 'S3_ENDPOINT', value: offsiteS3Endpoint }
            { name: 'AWS_ACCESS_KEY_ID', secretRef: 's3-key-id' }
            { name: 'AWS_SECRET_ACCESS_KEY', secretRef: 's3-secret' }
          ] : [])
        }
      ]
    }
  }
  dependsOn: [kvBackup, backupBlob, pullBackup]
}

// Layer 8: weekly human-readable export (CSV files in a zip) to SharePoint
resource exportJob 'Microsoft.App/jobs@2024-03-01' = if (deployWorkloads && withExport) {
  name: '${name}-export'
  location: location
  tags: tags
  identity: { type: 'UserAssigned', userAssignedIdentities: { '${idExport.id}': {} } }
  properties: {
    environmentId: jobsEnv.id
    configuration: {
      triggerType: 'Schedule'
      scheduleTriggerConfig: { cronExpression: '0 8 * * 0', parallelism: 1, replicaCompletionCount: 1 } // Sundays 03:00 Toronto (EST)
      replicaTimeout: 1800
      replicaRetryLimit: 2
      registries: [{ server: acr.properties.loginServer, identity: idExport.id }]
      secrets: [
        { name: 'graph-secret', keyVaultUrl: '${kv.properties.vaultUri}secrets/export-graph-client-secret', identity: idExport.id }
      ]
    }
    template: {
      containers: [
        {
          name: 'export'
          image: image
          command: ['node', 'export-job.mjs']
          resources: { cpu: json('0.5'), memory: '1Gi' }
          env: [
            { name: 'DATABASE_URL', value: 'postgresql://${roleNames.export}@${dbHost}:5432/timetrack?sslmode=require' }
            { name: 'DATABASE_AUTH', value: 'entra' }
            { name: 'AZURE_CLIENT_ID', value: idExport.properties.clientId }
            { name: 'GRAPH_TENANT_ID', value: tenant().tenantId }
            { name: 'GRAPH_CLIENT_ID', value: exportGraphClientId }
            { name: 'GRAPH_CLIENT_SECRET', secretRef: 'graph-secret' }
            { name: 'SHAREPOINT_SITE_ID', value: sharepointSiteId }
            { name: 'SHAREPOINT_FOLDER', value: 'Timetrack exports' }
          ]
        }
      ]
    }
  }
  dependsOn: [kvExport, pullExport]
}

// ---------------------------------------------------------------------------
// Alerts: you hear about a failed backup the same morning
// ---------------------------------------------------------------------------
// The log table appears only after a job first runs, so both log alerts skip the
// check that Azure otherwise makes when the alert is created.
resource backupFailedAlert 'Microsoft.Insights/scheduledQueryRules@2023-03-15-preview' = if (deployWorkloads) {
  name: '${name}-backup-failed'
  location: location
  properties: {
    severity: 1
    enabled: true
    scopes: [logs.id]
    evaluationFrequency: 'PT6H'
    windowSize: 'P1D'
    skipQueryValidation: true
    criteria: {
      allOf: [
        {
          query: 'ContainerAppConsoleLogs_CL | where Log_s contains "[backup] done"'
          timeAggregation: 'Count'
          operator: 'LessThan'
          threshold: 1
          failingPeriods: { numberOfEvaluationPeriods: 1, minFailingPeriodsToAlert: 1 }
        }
      ]
    }
    actions: { actionGroups: [actionGroup.id] }
  }
}

resource exportFailedAlert 'Microsoft.Insights/scheduledQueryRules@2023-03-15-preview' = if (deployWorkloads && withExport) {
  name: '${name}-export-failed'
  location: location
  properties: {
    severity: 2
    enabled: true
    scopes: [logs.id]
    // Log alerts can look back two days at most, so a weekly job is watched for its
    // failure message. This does not catch a run that never starts.
    evaluationFrequency: 'PT6H'
    windowSize: 'P1D'
    skipQueryValidation: true
    criteria: {
      allOf: [
        {
          query: 'ContainerAppConsoleLogs_CL | where Log_s contains "[export] FAILED"'
          timeAggregation: 'Count'
          operator: 'GreaterThan'
          threshold: 0
          failingPeriods: { numberOfEvaluationPeriods: 1, minFailingPeriodsToAlert: 1 }
        }
      ]
    }
    actions: { actionGroups: [actionGroup.id] }
  }
}

resource siteDownAlert 'Microsoft.Insights/metricAlerts@2018-03-01' = if (deployWorkloads) {
  name: '${name}-unhealthy'
  location: 'global'
  properties: {
    severity: 1
    enabled: true
    scopes: [app.id]
    evaluationFrequency: 'PT5M'
    windowSize: 'PT15M'
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.SingleResourceMultipleMetricCriteria'
      allOf: [{ name: 'health', metricName: 'HealthCheckStatus', operator: 'LessThan', threshold: 100, timeAggregation: 'Average', criterionType: 'StaticThresholdCriterion' }]
    }
    actions: [{ actionGroupId: actionGroup.id }]
  }
}

// Stop anyone deleting the database, the backups or the secrets by accident.
// The locks sit on those resources, not the resource group: a group-wide lock
// also covers the network, and the database service has to change its subnet.
var lockNote = 'Production time tracking data. Remove only with a written change request.'
resource pgLock 'Microsoft.Authorization/locks@2020-05-01' = if (deployWorkloads) {
  name: 'do-not-delete'
  scope: pg
  properties: { level: 'CanNotDelete', notes: lockNote }
}
resource backupsLock 'Microsoft.Authorization/locks@2020-05-01' = if (deployWorkloads) {
  name: 'do-not-delete'
  scope: backups
  properties: { level: 'CanNotDelete', notes: lockNote }
}
resource filesLock 'Microsoft.Authorization/locks@2020-05-01' = if (deployWorkloads) {
  name: 'do-not-delete'
  scope: files
  properties: { level: 'CanNotDelete', notes: lockNote }
}
resource kvLock 'Microsoft.Authorization/locks@2020-05-01' = if (deployWorkloads) {
  name: 'do-not-delete'
  scope: kv
  properties: { level: 'CanNotDelete', notes: lockNote }
}

output appUrl string = appUrl
output appName string = '${name}-${suffix}'
output entraRedirectUri string = '${appUrl}/api/auth/callback/microsoft-entra-id'
output acrName string = acr.name
output acrLoginServer string = acr.properties.loginServer
output keyVaultName string = kv.name
output databaseHost string = dbHost
output backupAccountName string = backups.name
output filesAccountName string = files.name
