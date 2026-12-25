# Local browser and database checks

Run from the repository root with Node 22, Chrome and the existing web dependencies. Stop any local Next development server for this checkout first. Each browser test starts its own instance on 127.0.0.1 port 3198. Next may fetch public fonts when compiling.

```sh
prefix=$(mktemp -d)
npm install --prefix "$prefix" --ignore-scripts --no-audit --no-fund @electric-sql/pglite@0.3.14 playwright-core@1.51.1
NODE_PATH="$prefix/node_modules" node --test --test-concurrency=1 web/tests/browser/homepage.mjs web/tests/browser/checkout.mjs web/tests/browser/recovery.mjs web/tests/browser/first-course.mjs web/tests/browser/badges.mjs web/tests/browser/sharing.mjs web/tests/browser/syllabus.mjs
NODE_PATH="$prefix/node_modules" node web/tests/sql/check-sharing.cjs
NODE_PATH="$prefix/node_modules" node web/tests/sql/check-access.cjs
NODE_PATH="$prefix/node_modules" node --test --test-concurrency=1 web/tests/sql/stripe-access.mjs web/tests/sql/account-closure.mjs web/tests/sql/cleanup.mjs scripts/staging/check.mjs
```

The homepage check covers registration, both calculators, no beta recruitment and horizontal fit at 390px and 1280px. The checkout check enables passes only in its child process, intercepts checkout, simulates a connection failure, waits through the 15-second pending state and confirms Pro on retry without a new purchase. It checks the two pass prices on the homepage, the same attempt ID on retry, provider-specific Settings and recovery from a failed billing portal request.

The recovery test runs the browser SDK at 390px with simulated delivery and local Auth responses. It checks request throttling, the update URL, an expired link and its replacement, mismatched passwords, retry after an update error, and a fresh login. Opening the update page without a code should show the expired link message. The separate confirmation page should route a signed-in student without a university to onboarding. Hosted mail delivery and external OAuth still need separate checks.

The first-course check uses a 390px Chrome viewport with simulated authentication, email and API transport. The staging schema runs in disposable PostgreSQL. The test drops the response after committing a course and again after committing a category. It retries each and checks for a single course and a single category at 100%. It interrupts a quiz save before writing and again after commit, corrects the score to 9.5/10 and checks that all three attempts share one ID. It then fails the course average update and checks that retrying the average sends no additional assignment write. It verifies the 95% grade after reload, 4.00 dashboard GPA and first week of activity. The same walkthrough adds an ungraded exam, interrupts a zero score before and after commit and checks the resulting 47.5% average and 0.00 GPA. A concurrent write simulates another tab grading an assignment first. The Pacific time calendar check retries a lost save at 11:59 p.m. local due time, compares the date and dashboard reminder and confirms grading clears it and updates the course average.

The badge check simulates unavailable history, recovery and reload with a stale course average. It expects the first grade and Dean’s List to sync once.

The import check intercepts the parse request in Chrome. It sends fictional file contents through the dialog at 390px, verifies manual retry after busy and server errors, and checks file replacement, review and the upgrade link. A simulated assignment write fails once. The test verifies that cleanup targets the new course and its owner, the edited draft survives, and the retry links ungraded work to the new course without another scan. The test also checks denied saves, slot changes between review and save, unconfirmed cleanup, invalid inputs, expired sign-in, cancellation and timeout. Run the browser tests sequentially because they share the same local port.

The sharing test enables sharing only in the local child process. It uses two fresh browser contexts, fictional identities, a loopback preview endpoint and an in-memory PostgreSQL database. The public reader runs as `anon`. Publish, revoke and copy run as `authenticated`. Sign-in and ordinary profile and course reads are simulated. The test does not require cloud credentials or a paid scan.

The 390px recipient signs in in a second tab, copies a setup without grades, retries at four courses, checks a revoked link and keeps the original copy. Republishing produces a new link and exercises the fifth-course upgrade prompt. The SQL checks also compare the exact fields in the shared snapshot. Hosted configuration, real email delivery, provider billing and production RLS still need separate verification.

The Stripe integration check can run independently from the repository root with only PGlite and the web dependencies. It uses the Stripe SDK to sign fictional events locally, the actual webhook handler and migrated database functions, and a simulated Supabase transport. It needs no credentials or running server.

Run the signed-out checks separately against production and ordinary staging. Skip the disabled-checkout assertion during an authorized billing rehearsal. Fresh Chrome contexts block service workers, third-party requests, API routes and non-GET requests. The tests open signup, login and password reset forms without submitting them. They check both calculators with fictional inputs, the homepage at 390px and 1440px, and staging checkout and indexing settings. Verify deployment revisions separately.

```sh
NODE_PATH="$prefix/node_modules" node --test --test-concurrency=1 web/tests/browser/calculators.mjs web/tests/browser/launch.mjs
```

The local sharing test compares a late Pacific exam against Central time and verifies both copied dates on the recipient’s calendar.

The closure tests require the existing Functions dependencies. They use simulated billing and avatar storage with disposable Auth and PostgreSQL, including a failing enqueue trigger and successful retry. The staging report is tested against simulated Cron configuration.
