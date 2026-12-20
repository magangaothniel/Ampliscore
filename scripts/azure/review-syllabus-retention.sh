#!/usr/bin/env bash
# Owner-run, read-only. Inspect configuration without listing student files.
set -euo pipefail
scope=(--subscription 064b7a7c-7d8a-46db-a802-27b0ee09a10b --resource-group rg-ampliscore-prod)
account=stampliscoreprod01
az storage account show "${scope[@]}" --name "$account" \
  --query '{account:name,publicBlobAccess:allowBlobPublicAccess}' --output json
az storage account blob-service-properties show "${scope[@]}" --account-name "$account" \
  --query '{softDelete:deleteRetentionPolicy,containerRecovery:containerDeleteRetentionPolicy,versioning:isVersioningEnabled,restore:restorePolicy}' --output json
# Keep disabled rules visible. A missing policy or missing permission needs review.
az storage account management-policy show "${scope[@]}" --account-name "$account" \
  --query 'policy.rules[].{enabled:enabled,filters:definition.filters,baseDelete:definition.actions.baseBlob.delete,versionDelete:definition.actions.version.delete,snapshotDelete:definition.actions.snapshot.delete}' --output json
