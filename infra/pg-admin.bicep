// Makes a managed identity a Microsoft Entra administrator of the database server.
// A separate module because the identity's object id is only known while deploying.
param serverName string
param objectId string
param principalName string

resource pg 'Microsoft.DBforPostgreSQL/flexibleServers@2024-08-01' existing = {
  name: serverName
}

resource admin 'Microsoft.DBforPostgreSQL/flexibleServers/administrators@2024-08-01' = {
  parent: pg
  name: objectId
  properties: { principalType: 'ServicePrincipal', principalName: principalName, tenantId: tenant().tenantId }
}
