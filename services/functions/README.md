# Weekly and public data jobs

Run `npm ci` and `npm test` on Node 22. Use separate staging storage, queue and a local stub of the digest endpoint for testing. The production worker targets ampliscore.app. Keep jobs off during setup.

1. Review and run `bash scripts/azure/sprint3.sh` from the repository root. Configure the Functions app with the existing storage binding, a restricted send/listen connection named `DigestBus`, and a server-only `DIGEST_SECRET` matching Vercel. Avoid putting values in the repository.
2. From this folder publish with `func azure functionapp publish fn-ampliscore-prod --javascript`. Verify the queue trigger and both timers register. Set `AZURE_DIGEST_ENABLED=true` on Vercel to stop the old scheduled batch before enabling `DIGEST_ENABLED=true` in Functions. Cut over outside the Monday window. The timer checks 13:00 and 14:00 UTC and selects 08:00 America/Chicago. Confirm one job per subscriber, no delivery after opt-out, queue retries and dead-letter alerts. Do not replay after the 24-hour deduplication window without checking delivery.
3. For rollback set `DIGEST_FANOUT_PAUSED=true` and leave delivery enabled until the queue drains. Then disable the queue trigger with `AzureWebJobs.deliverDigest.Disabled=true`, disable Functions delivery and restore the Vercel flag before the next Monday. Clear the pause and re-enable the trigger when resuming.
4. Apply the catalog migration. Supply `CatalogStorage`, `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` only in protected server configuration. Place a reviewed UTF-8 JSON array in private blob `approved-catalog/k-state.json`. Use approved public catalog records and aggregate FOIA data only. No student rows, source files, identifiers, free-form comments or private syllabi. The synthetic format below accepts an omitted counts field for catalog-only entries.

```json
[{"code":"CIS 100","title":"Example","term":"Fall 2026","counts":{"A":20,"B":10,"C":5,"D":0,"F":0}}]
```

From the repository root run `node scripts/azure/check-catalog.mjs path/to/k-state.json` before uploading. Use one row per course and term. Omitted counts replace prior counts with null. The whole feed is rejected for small cells, invalid grades or unknown fields. Review institutional disclosure rules and suppress or omit counts before upload. Set `KSTATE_IMPORT_ENABLED=true` after testing. Sunday 10:00 UTC upserts up to 5,000 rows and 5 MB per feed. Missing rows remain in the catalog.
