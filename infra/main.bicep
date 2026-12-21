// Timetrack production environment on Azure (Canada).
// Deploy:  az deployment group create -g rg-timetrack-prod -f infra/main.bicep -p infra/prod.bicepparam
//
// Primary region Canada Central (Toronto). Geo-redundant copies go to the paired
// region Canada East (Quebec City), so all data stays in Canada.

@description('Short name used in resource names')
param name string = 'timetrack'
param location string = 'canadacentral'
@description('Entra ID group whose members administer the database')
param dbAdminGroupObjectId string
param dbAdminGroupName string
@description('age PUBLIC key used to encrypt logical backups')
param backupAgeRecipient string
@description('Container image, e.g. ghcr.io/org/timetrack:sha')
param appImage string
@description('Email for budget and failure alerts')
param alertEmail string
@description('Graph id of the SharePoint site that receives the weekly export (layer 8)')
param sharepointSiteId string
@description('Client id of the app registration with Sites.Selected write access to that site only')
param exportGraphClientId string

var suffix = uniqueString(resourceGroup().id)
var tags = { app: name, env: 'prod', dataClassification: 'confidential' }

// ---------------------------------------------------------------------------
// Monitoring
// ---------------------------------------------------------------------------
resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: '${name}-logs-${suffix}'
  location: location
  tags: tags
  properties: { sku: { name: 'PerGB2018' }, retentionInDays: 90 }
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
  sku: { name: 'Standard_B2ms', tier: 'Burstable' } // ample for under 25 users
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

resource pgAdmin 'Microsoft.DBforPostgreSQL/flexibleServers/administrators@2024-08-01' = {
  parent: pg
  name: dbAdminGroupObjectId
  properties: { principalType: 'Group', principalName: dbAdminGroupName, tenantId: subscription().tenantId }
}

resource pgSsl 'Microsoft.DBforPostgreSQL/flexibleServers/configurations@2024-08-01' = {
  parent: pg
  name: 'require_secure_transport'
  properties: { value: 'on', source: 'user-override' }
}

resource pgDb 'Microsoft.DBforPostgreSQL/flexibleServers/databases@2024-08-01' = {
  parent: pg
  name: 'timetrack'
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
  name: '${name}-kv-${suffix}'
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
// Web app
// ---------------------------------------------------------------------------
resource plan 'Microsoft.Web/serverfarms@2023-12-01' = {
  name: '${name}-plan'
  location: location
  tags: tags
  kind: 'linux'
  sku: { name: 'P0v3' }
  properties: { reserved: true }
}

resource app 'Microsoft.Web/sites@2023-12-01' = {
  name: '${name}-${suffix}'
  location: location
  tags: tags
  identity: { type: 'SystemAssigned' }
  properties: {
    serverFarmId: plan.id
    httpsOnly: true
    virtualNetworkSubnetId: '${vnet.id}/subnets/app'
    clientCertEnabled: false
    siteConfig: {
      linuxFxVersion: 'DOCKER|${appImage}'
      alwaysOn: true
      ftpsState: 'Disabled'
      minTlsVersion: '1.2'
      http20Enabled: true
      vnetRouteAllEnabled: true
      healthCheckPath: '/api/health'
      appSettings: [
        { name: 'APPLICATIONINSIGHTS_CONNECTION_STRING', value: insights.properties.ConnectionString }
        { name: 'AUTH_URL', value: 'https://${name}-${suffix}.azurewebsites.net' }
        { name: 'AUTH_SECRET', value: '@Microsoft.KeyVault(VaultName=${kv.name};SecretName=auth-secret)' }
        { name: 'AUTH_MICROSOFT_ENTRA_ID_ID', value: '@Microsoft.KeyVault(VaultName=${kv.name};SecretName=entra-client-id)' }
        { name: 'AUTH_MICROSOFT_ENTRA_ID_SECRET', value: '@Microsoft.KeyVault(VaultName=${kv.name};SecretName=entra-client-secret)' }
        { name: 'AUTH_MICROSOFT_ENTRA_ID_TENANT_ID', value: subscription().tenantId }
        { name: 'DATABASE_URL', value: '@Microsoft.KeyVault(VaultName=${kv.name};SecretName=database-url)' }
        { name: 'RECEIPTS_CONTAINER_URL', value: '${files.properties.primaryEndpoints.blob}receipts' }
        { name: 'WEBSITES_PORT', value: '3000' }
      ]
    }
  }
}

// App reads secrets and writes receipts using its managed identity.
var roles = {
  keyVaultReaderRole: '4633458b-17de-408a-b874-0445c86b69e6'
  blobContributor: 'ba92f5b4-2d11-453f-a403-e96b0029c9fe'
}

resource appKv 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(kv.id, app.id, roles.keyVaultReaderRole)
  scope: kv
  properties: { principalId: app.identity.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.keyVaultReaderRole) }
}

resource appBlob 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(files.id, app.id, roles.blobContributor)
  scope: files
  properties: { principalId: app.identity.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.blobContributor) }
}

// ---------------------------------------------------------------------------
// Layer 3: nightly encrypted logical backup job (runs inside the VNet)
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

resource backupJob 'Microsoft.App/jobs@2024-03-01' = {
  name: '${name}-backup'
  location: location
  tags: tags
  identity: { type: 'SystemAssigned' }
  properties: {
    environmentId: jobsEnv.id
    configuration: {
      triggerType: 'Schedule'
      scheduleTriggerConfig: { cronExpression: '15 7 * * *', parallelism: 1, replicaCompletionCount: 1 } // 02:15 Toronto (EST)
      replicaTimeout: 3600
      replicaRetryLimit: 2
      secrets: [
        { name: 'database-url', keyVaultUrl: '${kv.properties.vaultUri}secrets/backup-database-url', identity: 'system' }
        { name: 's3-key-id', keyVaultUrl: '${kv.properties.vaultUri}secrets/offsite-s3-key-id', identity: 'system' }
        { name: 's3-secret', keyVaultUrl: '${kv.properties.vaultUri}secrets/offsite-s3-secret', identity: 'system' }
      ]
    }
    template: {
      containers: [
        {
          name: 'backup'
          image: '${split(appImage, ':')[0]}-backup:latest'
          resources: { cpu: json('0.5'), memory: '1Gi' }
          env: [
            { name: 'DATABASE_URL', secretRef: 'database-url' }
            { name: 'AGE_RECIPIENT', value: backupAgeRecipient }
            { name: 'AZURE_BACKUP_CONTAINER_URL', value: '${backups.properties.primaryEndpoints.blob}dbdumps' }
            { name: 'AWS_ACCESS_KEY_ID', secretRef: 's3-key-id' }
            { name: 'AWS_SECRET_ACCESS_KEY', secretRef: 's3-secret' }
          ]
        }
      ]
    }
  }
}

// ---------------------------------------------------------------------------
// Layer 8: weekly human-readable export (CSV files in a zip) to SharePoint
// ---------------------------------------------------------------------------
resource exportJob 'Microsoft.App/jobs@2024-03-01' = {
  name: '${name}-export'
  location: location
  tags: tags
  identity: { type: 'SystemAssigned' }
  properties: {
    environmentId: jobsEnv.id
    configuration: {
      triggerType: 'Schedule'
      scheduleTriggerConfig: { cronExpression: '0 8 * * 0', parallelism: 1, replicaCompletionCount: 1 } // Sundays 03:00 Toronto (EST)
      replicaTimeout: 1800
      replicaRetryLimit: 2
      secrets: [
        { name: 'database-url', keyVaultUrl: '${kv.properties.vaultUri}secrets/backup-database-url', identity: 'system' }
        { name: 'graph-secret', keyVaultUrl: '${kv.properties.vaultUri}secrets/export-graph-client-secret', identity: 'system' }
      ]
    }
    template: {
      containers: [
        {
          name: 'export'
          image: appImage
          command: ['node', 'export-job.mjs']
          resources: { cpu: json('0.5'), memory: '1Gi' }
          env: [
            { name: 'DATABASE_URL', secretRef: 'database-url' }
            { name: 'GRAPH_TENANT_ID', value: subscription().tenantId }
            { name: 'GRAPH_CLIENT_ID', value: exportGraphClientId }
            { name: 'GRAPH_CLIENT_SECRET', secretRef: 'graph-secret' }
            { name: 'SHAREPOINT_SITE_ID', value: sharepointSiteId }
            { name: 'SHAREPOINT_FOLDER', value: 'Timetrack exports' }
          ]
        }
      ]
    }
  }
}

resource exportKv 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(kv.id, exportJob.id, roles.keyVaultReaderRole)
  scope: kv
  properties: { principalId: exportJob.identity.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.keyVaultReaderRole) }
}

resource exportFailedAlert 'Microsoft.Insights/scheduledQueryRules@2023-03-15-preview' = {
  name: '${name}-export-failed'
  location: location
  properties: {
    severity: 2
    enabled: true
    scopes: [logs.id]
    evaluationFrequency: 'PT12H'
    windowSize: 'P8D'
    criteria: {
      allOf: [
        {
          query: 'ContainerAppConsoleLogs_CL | where ContainerJobName_s == "${name}-export" and Log_s has "[export] done"'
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

// The backup job may ADD blobs but the immutability policy stops it deleting or overwriting any.
resource jobBlob 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(backups.id, backupJob.id, roles.blobContributor)
  scope: backups
  properties: { principalId: backupJob.identity.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.blobContributor) }
}

resource jobKv 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(kv.id, backupJob.id, roles.keyVaultReaderRole)
  scope: kv
  properties: { principalId: backupJob.identity.principalId, principalType: 'ServicePrincipal', roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roles.keyVaultReaderRole) }
}

// ---------------------------------------------------------------------------
// Alerts: you hear about a failed backup the same morning
// ---------------------------------------------------------------------------
resource actionGroup 'Microsoft.Insights/actionGroups@2023-01-01' = {
  name: '${name}-alerts'
  location: 'global'
  properties: {
    groupShortName: 'timetrack'
    enabled: true
    emailReceivers: [{ name: 'ops', emailAddress: alertEmail, useCommonAlertSchema: true }]
  }
}

resource backupFailedAlert 'Microsoft.Insights/scheduledQueryRules@2023-03-15-preview' = {
  name: '${name}-backup-failed'
  location: location
  properties: {
    severity: 1
    enabled: true
    scopes: [logs.id]
    evaluationFrequency: 'PT6H'
    windowSize: 'P1D'
    criteria: {
      allOf: [
        {
          query: 'ContainerAppConsoleLogs_CL | where ContainerJobName_s == "${name}-backup" and Log_s has "[backup] done"'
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

resource siteDownAlert 'Microsoft.Insights/metricAlerts@2018-03-01' = {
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

// Stop anyone deleting the resource group, database or backup vault by accident.
resource lock 'Microsoft.Authorization/locks@2020-05-01' = {
  name: 'do-not-delete'
  properties: { level: 'CanNotDelete', notes: 'Production time tracking data. Remove only with a written change request.' }
}

output appUrl string = 'https://${app.properties.defaultHostName}'
output appPrincipalId string = app.identity.principalId
output databaseHost string = pg.properties.fullyQualifiedDomainName
output keyVaultName string = kv.name
