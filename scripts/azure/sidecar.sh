#!/usr/bin/env bash
# Owner-run from repository root after staging verification.
set -euo pipefail
sub=064b7a7c-7d8a-46db-a802-27b0ee09a10b
tag=$(git rev-parse --short HEAD)
az acr build --subscription "$sub" --resource-group rg-ampliscore-prod --registry acrampliscoreprod01 --image "ampliscore-api:$tag" services/azure-api
az containerapp update --subscription "$sub" --resource-group rg-ampliscore-prod --name ca-ampliscore-api --image "acrampliscoreprod01.azurecr.io/ampliscore-api:$tag" --output none
