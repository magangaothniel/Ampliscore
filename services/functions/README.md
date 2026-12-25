# Weekly and public data jobs

Run `npm ci` and `npm test` on Node 22. Use separate staging storage, queue and a local stub of the digest endpoint for testing. The production worker targets ampliscore.app. Keep jobs off during setup.

1. Review and run `bash scripts/azure/sprint3.sh` from the repository root. Configure the Functions app with the existing storage binding, a restricted send/listen connection named `DigestBus`, and a server-only `DIGEST_SECRET` matching Vercel. Avoid putting values in the repository.
2. From this folder publish with `func azure functionapp publish fn-ampliscore-prod --javascript`. Verify the queue trigger and all three timers (weekly digest, catalog import and account cleanup) register. Set `AZURE_DIGEST_ENABLED=true` on Vercel to stop the old scheduled batch before enabling `DIGEST_ENABLED=true` in Functions. Cut over outside the Monday window. The timer checks 13:00 and 14:00 UTC and selects 08:00 America/Chicago. Confirm one job per subscriber, no delivery after opt-out, queue retries and dead-letter alerts. Do not replay after the 24-hour deduplication window without checking delivery.
3. For rollback set `DIGEST_FANOUT_PAUSED=true` and leave delivery enabled until the queue drains. Then disable the queue trigger with `AzureWebJobs.deliverDigest.Disabled=true`, disable Functions delivery and restore the Vercel flag before the next Monday. Clear the pause and re-enable the trigger when resuming.
4. Apply the catalog migration. Supply `CatalogStorage`, `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` only in protected server configuration. Place a reviewed UTF-8 JSON array in private blob `approved-catalog/k-state.json`. Use approved public catalog records and aggregate FOIA data only. No student rows, source files, identifiers, free-form comments or private syllabi. The synthetic format below accepts an omitted counts field for catalog-only entries.

```json
[{"code":"CIS 100","title":"Example","term":"Fall 2026","counts":{"A":20,"B":10,"C":5,"D":0,"F":0}}]
```

From the repository root run `node scripts/azure/check-catalog.mjs path/to/k-state.json` before uploading. Use one row per course and term. Omitted counts replace prior counts with null. The whole feed is rejected for small cells, invalid grades or unknown fields. Review institutional disclosure rules and suppress or omit counts before upload. Set `KSTATE_IMPORT_ENABLED=true` after testing. Sunday 10:00 UTC upserts up to 5,000 rows and 5 MB per feed. Missing rows remain in the catalog.

## Account closure and syllabus files

The cleanup timer defaults to off. The staging bootstrap already includes the cleanup migration. For databases created separately, check whether the Auth trigger and cleanup functions are present before applying `web/src/lib/migrations/2026-12-23-syllabus-cleanup.sql` with an authorized database owner. Avoid replaying the migration on a bootstrapped database. Confirm the trigger can write its queue as part of account deletion. An enqueue error rolls back the Auth deletion. Verify that the app reports failed closures. Do not enable in production until staging is verified.

Use a separate staging Supabase project and storage account with synthetic uploads. Supply the existing server-only Supabase settings plus a dedicated `SyllabusStorage` connection string restricted to listing and deleting blobs in the private `syllabi` container, using scoped SAS permissions. Set `SYLLABUS_CLEANUP_ACCOUNT` to the expected account name. Configure these only in server settings. Use `SYLLABUS_CLEANUP_ENABLED=true` to start the timer after validating the pairing. Keep the other jobs off during this rehearsal.

1. Create two fictional accounts. Include opaque and legacy filenames, a failed scan and an abandoned review. Close one account through the app. Verify only that account's files are removed. Check that saved courses for the second account remain intact.
2. The timer claims up to 20 closures every 15 minutes. Errors retry after an hour. The second pass runs at least 24 hours after the first clean listing. Simulate a late upload in staging and verify the second pass removes it. A completed job removes its queue row. Review legacy closures separately because the trigger only captures new hard deletions.
3. Alert on failed timer invocations and check the aggregate backlog daily. Investigate jobs older than 48 hours immediately. Unknown names, snapshots, versions, recoverable items or holds require review. Never bypass a legal hold. Verify any backup copies separately before the 30-day deadline.

```sql
select count(*) as pending, count(*) filter (where closed_at < now() - interval '48 hours') as overdue,
       now() - min(closed_at) as oldest
from public.syllabus_cleanup;
```

To pause deletion, disable `SYLLABUS_CLEANUP_ENABLED`. The trigger continues recording closures. Track the backlog until the worker resumes. Do not drop pending jobs. The local integration test uses the Azure Storage SDK to construct fictional SAS URLs and simulates all storage operations. With Functions dependencies installed, use the [PGlite prefix](../../web/tests/browser/README.md) and run `NODE_PATH="$prefix/node_modules" node --test web/tests/sql/cleanup.mjs`.
