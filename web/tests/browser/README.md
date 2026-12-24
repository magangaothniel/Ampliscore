# Local sharing rehearsal

Run from the repository root with Node 22, Chrome and the existing web dependencies. Stop any local Next development server for this checkout first. The test starts its own instance on 127.0.0.1 port 3198. Next may fetch public fonts when compiling.

```sh
prefix=$(mktemp -d)
npm install --prefix "$prefix" --ignore-scripts --no-audit --no-fund @electric-sql/pglite@0.3.14 playwright-core@1.51.1
NODE_PATH="$prefix/node_modules" node --test web/tests/browser/sharing.mjs
NODE_PATH="$prefix/node_modules" node web/tests/sql/check-sharing.cjs
NODE_PATH="$prefix/node_modules" node web/tests/sql/check-access.cjs
NODE_PATH="$prefix/node_modules" node --test web/tests/sql/stripe-access.mjs
```

The test enables sharing only in the local child process. It uses two fresh browser contexts, fictional identities, a loopback preview endpoint and an in-memory PostgreSQL database. The public reader runs as `anon`. Publish, revoke and copy run as `authenticated`. Sign-in and ordinary profile and course reads are simulated. The test does not require cloud credentials or a paid scan.

The 390px recipient signs in in a second tab, copies a setup without grades, retries at four courses, checks a revoked link and keeps the original copy. Republishing produces a new link and exercises the fifth-course upgrade prompt. The SQL checks also compare the exact fields in the shared snapshot. Hosted configuration, real email delivery, provider billing and production RLS still need separate verification.

The Stripe integration check can run independently from the repository root with only PGlite and the web dependencies. It uses the Stripe SDK to sign fictional events locally, the actual webhook handler and migrated database functions, and a simulated Supabase transport. It needs no credentials or running server.
