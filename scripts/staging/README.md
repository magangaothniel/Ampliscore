# Existing staging database

For the original 11-table staging project, run [achievements.sql](achievements.sql) once in the staging SQL Editor. This adds the missing badge history table. Refresh the dashboard twice to check first-grade recognition and persistence. Never rerun the bootstrap on this project.

Use [readiness.sql](readiness.sql) for an aggregate configuration check. Follow the [owner checklist](../../docs/HUMAN_ACTION_ITEMS.md) for the separate rating closure migration on existing projects. The report checks the six academic foreign keys used for account closure and reads the latest completed expiry job from pg_cron. Use the SQL Editor with access to job history. Missing or inaccessible history needs separate review. A successful job alone cannot confirm a specific student’s entitlement or storage deletion.

# Empty staging database

Use [bootstrap.sql](bootstrap.sql) once in the Supabase SQL Editor for **ampliscore-staging** only. Check the project name before running the entire file as the database owner. The main branch can display a Production badge within this separate project. The script refuses a database with Auth users or public tables, views or foreign tables. It cannot identify an empty project by its dashboard name.

The transaction creates the five core tables, RLS, explicit API permissions, signup and referral triggers, Cron badge history and the seven bundled migrations. Success returns `Staging schema ready`. If a statement fails, stop and review the error before retrying. Never run the individual migrations again on this database. No student data is imported. The closure trigger queues work without connecting to Azure.

This is a staging baseline for the roadmap tests. It omits operational tables such as beta codes, reports and support, Storage buckets and external services. Before connecting a preview, isolate auth redirects, server endpoints, storage and test billing. Keep production credentials and student records out of staging. Use fictional accounts only.

To rebuild after modifying a source migration, run these commands from the repository root with the [temporary PGlite installation](../../web/tests/browser/README.md).

```sh
node scripts/staging/build.mjs
node scripts/staging/build.mjs --check
NODE_PATH="$prefix/node_modules" node --test scripts/staging/check.mjs
```

The test uses a disposable database with simulated Auth and Cron. In Supabase, verify the expiry schedule registered and a new fictional signup creates its own profile before continuing.
