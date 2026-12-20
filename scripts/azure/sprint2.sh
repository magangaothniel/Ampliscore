#!/usr/bin/env bash
# Owner-run only. Paid services. Run from the repository root.
set -euo pipefail
sub=064b7a7c-7d8a-46db-a802-27b0ee09a10b
group=rg-ampliscore-prod
args=(--subscription "$sub" --resource-group "$group" --location centralus --output none)
az cognitiveservices account create "${args[@]}" --name safety-ampliscore-prod --custom-domain safety-ampliscore-prod --kind ContentSafety --sku S0 --yes
az search service create "${args[@]}" --name search-ampliscore-prod --sku basic --partition-count 1 --replica-count 1
# Stop here if retired for this subscription. Do not silently substitute a paid SKU.
az redis create "${args[@]}" --name redis-ampliscore-prod --sku Basic --vm-size c0 --minimum-tls-version 1.2
