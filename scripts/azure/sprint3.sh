#!/usr/bin/env bash
# Paid resources. Owner-run only, after checking Flex availability and pricing.
set -euo pipefail
sub=064b7a7c-7d8a-46db-a802-27b0ee09a10b
group=rg-ampliscore-prod
args=(--subscription "$sub" --resource-group "$group" --output none)
bus=sb-ampliscore-prod
az servicebus namespace create "${args[@]}" --name "$bus" --location centralus --sku Standard
az servicebus queue create "${args[@]}" --namespace-name "$bus" --name weekly-digests --enable-duplicate-detection true --duplicate-detection-history-time-window P1D --max-delivery-count 10
az functionapp create "${args[@]}" --name fn-ampliscore-prod --storage-account stampliscoreprod01 --flexconsumption-location centralus --runtime node --runtime-version 22
az storage container create --account-name stampliscoreprod01 --subscription "$sub" --name approved-catalog --auth-mode login --output none
