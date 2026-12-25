# Roadmap progress

## December 25 launch status

| Workstream | Verified | Remaining milestone |
| --- | --- | --- |
| Sprint 0 · foundation | Six Azure services documented as deployed, plus isolated web and database staging | Verify billed services and retention on Azure |
| Sprint 1 · import and grades | Five hosted fictional previews, four saved courses, 12 assignments and GPA persistence. All authorized scans used. Private [demo](DEMO.md) and launch cuts recorded | Storage cleanup rehearsal and activation |
| Authentication | Phone-width reset, expired link, update retry and fresh login passed offline | Verify delivery and sign-in with a controlled staging inbox |
| Public calculators | Live phone and desktop Chrome checks passed for semester and cumulative GPA, final targets, extra credit and signup links. Both URLs appear in the sitemap | Monitor usage after launch |
| Setup sharing | Hosted desktop login, private copying and revocation passed. Local phone-width checks cover repeat copies, limits and calendar dates | Complete hosted phone and exam checks before production rollout |
| Pricing and referrals | Local Stripe events, pass expiry, referral cap and scan quota checks passed | [Hosted sandbox rehearsal](STRIPE_STAGING.md), then coordinated activation |
| Sprint 2 · Dec 27–Jan 10 | Prediction, moderation, search and cache code with offline tests | Verify paid service availability, staging behavior and provider rollout |
| Sprint 3 · Jan 11–Feb 15 | Functions and queue code, catalog validation and local tests | Hosted queue and timer checks, approved data, deletion rehearsal and release |
| iOS | Initial purchase, authentication and import work exists | Paused pending device and TestFlight work |
| Launch and Imagine Cup | Architecture and launch plans documented | Jan 6–13 internal launch checks, Jan 19 public launch, Jan 25 target of 100 registrations. Verify at least 10 qualifying services above $1 each and eligibility before Feb 28 submission |

See [activation checklist](HUMAN_ACTION_ITEMS.md) for provider dependencies. Earlier entries below describe historical states.

## Milestone history

- PR #50 merged at 53b861c including GPA fixes 4e01978. Six tests and web TypeScript passed after moving two byte-identical generated iCloud duplicates outside the checkout.

- Sprint 1 already implemented. Isolated rendering passed for trigger, upload, four-course limit and referral after the final slot. Verified Courses mounting and review flow in source. No paid scan.

- 6f8168f recorded Sprint 1. Public final exam and GPA calculators include local calculations, canonical and Open Graph metadata, sitemap entries and signup links. Web TypeScript and eight tests passed.

- 979a26b shipped calculators. Setup sharing includes revocation and idempotent copy. Isolated PostgreSQL verified privacy, ownership, copy, retry and revocation. Web TypeScript and eight tests passed.

- 2e582cd shipped setup sharing behind a flag. Added optional passes, GPA scenario gate, one successful free scan and one referral month. Both TS checks and eight web tests passed. Offline SQL exercised reservations, retry, expiry, duplicate receipts and Apple access. Cron and vendor billing remain untested.

- da8d0a0 shipped pass support. Sprint 2 uses the production Azure model for predictions, with a labeled weighted estimate until activation. Added optional Azure moderation, professor suggestions, Redis caching and throttling. Web and sidecar TypeScript, eight web tests, compiled sidecar mocks and script syntax passed.

- 611207c shipped Sprint 2. Added opt-in digest fan-out, per-user delivery and K-State import scaffolding. DST, message identity, aggregate validation, catalog permissions, web TypeScript and eight web tests passed. Azure host registration remains untested.

- 016e8d3 shipped the Functions scaffolding. The homepage leads with real-time college GPA tracking and includes a working 3.00 to 3.23 sample. Nine web tests, TypeScript, 60-page production build, rendered hero, calculator metadata and sitemap checks passed.

- a9046bd verified on ampliscore.app with the new GPA-first message and interactive example markup. iOS code adds opt-in Face ID, Apple signup, server-confirmed purchases, and editable syllabus imports. Two mobile tests, nine web tests and both TypeScript checks passed. Offline PostgreSQL verified atomic save, duplicate retry, rollback and isolation. See PRODUCTION_ARCHITECTURE.md.

- Password recovery shipped in d323a7a. Hosted acceptance verified all 16 preview rows across five fictional syllabi. Four courses retained 12 assignments and 11 weights after reload. The fifth syllabus was preview-only. A quiz score of 9.5/10 yielded 95% in the course and 4.00 on the dashboard and planner.

- First-course onboarding and plan access changes shipped in c089836. A simulated failed starting GPA update exposed an incorrect cumulative GPA on the deployed dashboard. The fix requires a confirmed profile update before showing a new GPA and refreshes the cached profile after saves.

- Verified 1a73a9a on the deployed frontend at phone and desktop widths with simulated services. A failed starting GPA save retained the inputs. The retry persisted a 3.25 cumulative GPA across both views.

- Added a read-only Azure retention review script, pre-upload storage notice and opaque filenames for the next API deployment. Existing files remain unchanged. Live retention settings still need owner verification.

- Corrected the pending sharing migration to include manually marked exams and preserve exam markers in recipient calendars. In-memory PostgreSQL covered snapshot contents, dates, independent copies, free limits, retries and revocation. To repeat locally, install @electric-sql/pglite@0.3.14 in a temporary npm prefix and run `NODE_PATH="$prefix/node_modules" node web/tests/sql/check-sharing.cjs` from the repository root.

- Checkout confirmation now waits for verified Pro access. Simulated browser checks covered a missing checkout ID, signed-out visitor, delayed grant and successful retry. Stripe test-mode checkout and webhook tests remain outstanding.

- The pending free-scan migration rejects expired reservations without charging the allowance. Offline PostgreSQL verified retry, account separation, the successful scan cap, four-month pass grants, payment replay, referral expiry and subscription preservation. Repeat with `NODE_PATH="$prefix/node_modules" node web/tests/sql/check-access.cjs` using the same temporary PGlite installation as sharing. The cron stub verifies registration only. The local phone preview with passes enabled verified referral progress, manual copy fallback and Free versus Pro messaging.

- Two isolated Chrome profiles exercised the local sharing UI against the migration in PGlite. Recipient preview excluded grades and assignment titles. Copy, retry at four courses, revocation, retained copies and fifth-course upgrade passed. Authentication and the database API were simulated.
- Eight Stripe route tests cover the three plans, delayed payments, receipt replay, failed writes, cancellation and expanded customer records with simulated providers. The subscription webhook now confirms the returned Pro grant before acknowledging delivery. Live Stripe test mode, hosted Supabase and Azure retention still require external checks.

- The retention report now runs as one file in Azure Cloud Shell. Five offline tests cover redaction, incomplete configuration, filtered rules, versions and snapshots. The live configuration and the account closure deadline remain unverified.

- Signed-out shared previews now offer sign-in and signup before copying. The invitation page detects a new login in a second tab. Revocation while a preview is open now gives the recipient an explanation. Local Chrome verified these states, grade privacy, copy retries and the Free upgrade prompt with simulated users and in-memory PostgreSQL.

- December 23. The supplied Azure summary confirms public blob access and blob soft delete are disabled. Lifecycle and other recovery settings remain unresolved. The revised read-only Cloud Shell report queries Resource Manager directly and distinguishes missing policies from access errors. Seven offline tests passed. Production is the only hosted environment.

- Added a [repeatable local sharing rehearsal](../web/tests/browser/README.md) for environments without hosted staging. Chrome passed the guest, second-tab login, copy, retry, revocation and course-limit flows with the actual migration in disposable PostgreSQL.

- [Local Stripe integration](../web/tests/browser/README.md) passed with SDK-signed fictional events, the webhook handler and disposable PostgreSQL. Verified immediate and delayed grants, duplicate delivery, missing-profile retries, cancellation with and without remaining pass access, expiry and the used free scan limit. Supabase transport and cron scheduling were simulated. Web TypeScript, targeted lint, 27 web tests and both SQL suites passed.

- Azure API quota client passed with the Supabase SDK and local PostgreSQL. Simulated HTTP and identities covered concurrent reservations, release, expired and stale tickets, retry, free limits, separate users and Pro. Sidecar TypeScript and three existing tests passed. From the root, use the [temporary PGlite prefix](../web/tests/browser/README.md), run `(cd services/azure-api && npx tsc)` then `NODE_PATH="$prefix/node_modules" node --test services/azure-api/tests/sql/quota.mjs`.

- Six Azure API tests and TypeScript passed. The compiled parse handler with simulated providers released reservations on archive, extraction, empty text and schema failures, withheld previews after failed commits and stopped busy or exhausted requests before storage. No uploads or paid scans. Repeat in services/azure-api with `npx tsc && node --test tests/*.test.mjs`.

- Added manual retry using the same file after busy, server and connection errors. At 390px, local Chrome verified 409 and 500 retries, 422 replacement, successful review, clearing the retry file on close after a connection error and the 402 upgrade link. Sharing regression, web TypeScript, targeted lint and 27 unit tests passed. All uploads were intercepted locally.

- Phone Chrome passed an intercepted assignment insert failure followed by a successful save. Verified cleanup filters, retained course edits, category and ungraded assignment links, the referral prompt and no second scan. Web TypeScript and targeted lint passed. No live database writes.

- Import recovery passed in phone Chrome. A newly full account keeps its edited review and can retry after freeing a slot or upgrading in a separate tab. Covered missing counts, rejected course, category and assignment writes, unconfirmed cleanup, invalid files, expired session, missing preview, cancellation, timeout and retry. Sharing, web TypeScript, targeted lint and 27 unit tests passed. Chrome used installed Next 16.2.6 while the lockfile specified 16.3.1.

- Applied GitHub's published fixes for alerts #94, #96, #122, #126 and #223 (Next 16.4.1), #215 and #232 (cross-spawn 7.1.0), and #107 (shell-quote 1.11.0). Clean script-disabled installs and workspace installs passed web and mobile TypeScript, 27 web tests and two mobile tests. Both browser suites passed against the clean web install. SWC targets macOS 11 and Sharp/libvips target 10.15. Loaded both and generated a PNG on 11.7.11. No esbuild or tsx changes.

- GitHub returned zero open critical alerts after 6382138. Sprint 2 checks covered disabled services, throttling, stale Redis entries, fallback, autocomplete and rejecting incomplete moderation responses. Sidecar TypeScript and seven tests passed. Search seed validation accepted a fictional directory and rejected unexpected fields without network access. No Azure services activated.

- Sprint 3 local handlers passed five Functions tests including DST, cursor progress, queue draining, retry and campus ingestion. Web TypeScript, 28 tests including opt-out and delivery idempotency, JS type checking, shell syntax and offline catalog preflight passed. K-State import now rejects duplicate course terms and malformed counts, reads the checked blob version and retries transient failures. No hosted jobs or data writes.

- Mobile readiness passed web and mobile TypeScript, 29 web tests, six mobile tests, a disposable PostgreSQL mobile save test and an offline iOS JS export without bytecode. Mobile reviews use the server moderation route. Apple sign-in checks module availability. Purchases require matching Apple profile access and account, with failed webhook writes requesting redelivery. Tested simulated cancellation, restore, account switching and missing native support. Repeat the migration check from the root with `NODE_PATH="$prefix/node_modules" node --experimental-strip-types --test mobile/tests/sql/import.mjs` using the browser test prefix.

- Added a pending Auth deletion trigger and disabled Azure Functions cleanup timer. Disposable PostgreSQL and fake storage verified rollback, restricted access, account isolation, retry, environment mismatch, stale leases and late uploads. Eight read-only retention tests passed. Portal evidence confirms the proposed prefix only. Activation and actual deletion remain unverified.

- The supplied Azure report confirms an enabled seven-day creation rule covering syllabus uploads. Exclusive scope and actual removal remain unverified. Supabase shows a healthy separate staging project. The [empty staging bootstrap](../scripts/staging/README.md) passed disposable PostgreSQL checks with Auth and Cron fixtures, including account isolation, referrals, sharing, mobile save, quota, cleanup and refusal to overwrite an occupied database. No hosted SQL was executed.

## Hosted staging

The owner verified 11 of 11 tables with RLS enabled, one expiry job, one signup trigger and a free profile with referral defaults. The two public variables were entered in Vercel. Isolated staging uses its own Supabase browser policy and same-origin auth links, disables the production Azure fallback and blocks /api and beta.html. Web TypeScript and 33 tests passed. An isolated webpack build served login with HTTP 200 and noindex, redirected the callback locally and returned 404 for all four job paths and beta.html. Next.js 16.4.1 emitted an advisory warning. Review compatible patches separately.

The owner deployed ampliscore-staging.vercel.app and showed the matching Supabase Site URL and both exact redirects. The hosted login page returned HTTP 200 with noindex and a browser connection policy scoped to staging Supabase and the app itself.

Hosted staging passed the first-grade walkthrough. The signed-in test user accepted terms and saved College Algebra (MATH 100, Fall 2026, three credits), Quizzes at 100% and Quiz 1 at 95/100. The course showed 95% (A) on reopening. Dashboard GPA stayed 4.00 after refresh. The badge counter still showed 0 of 6. Check badge updates separately.

The original staging bootstrap omitted achievements. Added a standalone staging migration and included it in new bootstraps. Dashboard now evaluates badges from displayed grades and marks unavailable history. Local Chrome confirmed two badges during an outage, one sync on recovery and no repeat celebration. Two-account Chrome sharing passed preview, copy, privacy, course limit and revocation checks. Staging SQL tests, web TypeScript and 33 unit tests passed. No hosted migration or feature activation.

After the owner applied the badge migration, the hosted staging dashboard showed First Grade In and Dean’s List (2 of 6) at 4.00 GPA. Both survived two refreshes without a sync warning or repeat celebration. College Algebra retained 95/100. The course had no sharing control.

Hosted staging sharing is enabled. The signed-out College Algebra preview showed course details and Quizzes at 100% while omitting the quiz title, score and GPA. After revocation the refreshed preview showed the unavailable page. A new link opened successfully and remains active for the recipient test.

Local Chrome with simulated accounts and disposable PostgreSQL passed the expanded sharing test. The preview showed two exam dates and hid assignment names, scores and the homework date. Retrying the copy after reaching the four-course limit left exactly two generic, ungraded exams with the original timestamps. Sharing SQL checks, TypeScript, targeted ESLint and 33 web tests passed.

The full staging bootstrap passed a disposable PostgreSQL rehearsal with simulated Auth and Cron. At four courses, a retry returned the same copy. Revocation invalidated the old link and preserved the recipient’s ungraded exam and category. A fresh link hit the free course limit. The five-minute expiry command removed the referral reward, preserved simulated Apple and Stripe access, and a fourth signup did not renew the reward. Bootstrap consistency, both SQL suites, web TypeScript and 33 web tests passed.

Two regular Chrome profiles passed the hosted staging copy check. After the recipient signed in, the original preview offered Add to my courses without a manual refresh. The recipient accepted the staging terms and copied College Algebra with Quizzes at 100% and no Quiz 1 or grades. The owner revoked the replacement link. A refreshed guest preview was unavailable and the recipient retained the ungraded copy after reload.

Fixed the double separator in the course heading when the professor is absent. Local Chrome passed with and without a professor, including repeat copy and revocation. Web TypeScript and all 33 unit tests passed. The browser test passed lint. Course detail lint still reports the same 16 errors and one warning as the previous revision.

The deployed recipient copy showed the corrected course heading. The owner tab returned to login. The shared preview now formats dates in the recipient’s browser time zone. Local Chrome showed the same instant on April 14 in Pacific time and April 15 in Central time. Both copied exam dates matched the Pacific calendar after sign-in. The quota fixture locates SQL relative to its module so the API suite also runs from the service directory.

Added optional staging Stripe checkout and webhook support. The rehearsal is disabled by default. A fictional build generated 61 pages. All 100 static browser assets were free of the fictional server credential markers. The upgrade page rendered the test banner. Off-domain checkout and webhook requests, billing portal and digest cron returned 404 on loopback. All 37 web tests and two local Stripe database tests passed, including a duplicate test delivery, wrong signing key and live-mode event rejection on staging. Hosted sandbox checkout remains unverified.

Weekly summaries now use current-term graded courses and the dashboard GPA calculation. A real zero counts toward GPA and appears in the at-risk list. A student without a completed grade sees no numeric GPA. Queued opt-outs stop before grade reads. The cleanup worker now compares exact blob origins and paths with scoped Azure Storage URLs. Local testing covered the real SDK URL format, mismatched targets, late arrivals, retry and a second student’s files. Web and Functions suites passed (39 and 6 tests), along with the cleanup and bootstrap integrations, web TypeScript and targeted lint. No email was sent and no hosted deletion was attempted.

## Internal launch rehearsal

The private 40-second demo shows the import option without uploading a file. A fictional quiz raises GPA from 3.00 to 3.50. In a separate 390px Chrome test, signup and login used simulated authentication and email. Disposable PostgreSQL ran the staging signup trigger and saved the course once despite a lost response and retry. A 9.5/10 quiz persisted as 95% after reload and the dashboard showed 4.00.

A lost category response followed by a retry left one Quizzes category at 100%. Manual grade entry keeps the draft in the open form and reuses its ID until confirmation or dismissal. Local Chrome interrupted a quiz before writing, dropped the next response after commit and changed 8/10 to 9.5/10 on retry. Only one quiz persisted. A separate failure updating the average recovered through **Retry average** with no extra assignment write. Reload showed 95% and the dashboard showed 4.00. Closing or refreshing the form ends draft recovery.

The [demo](DEMO.md) passed the local screen and caption review. It is ready for a GPA and finals preview with fictional grades. No upload or public post was made.

A fictional ungraded exam preserved 95% and 4.00. An interrupted score submission kept the zero in the form. After the next attempt committed but lost its response, the app confirmed the saved score from the existing assignment. Reload showed 47.5% from 9.5/20 points and the dashboard showed 0.00. When another tab saved 10/10 first, the stale 7/10 submission preserved 10/10 and displayed a conflict notice.

## Calendar and reminder milestone

At 390px in Pacific time, a fictional exam due tomorrow at 11:59 p.m. stayed on the intended day despite its UTC timestamp crossing midnight. Retrying a lost calendar insert left one exam. The dashboard showed Due tomorrow, and scoring from the calendar cleared the reminder and persisted 73.8%. Course and calendar saves now share average synchronization. The calendar requires the category the database expects. Reminder copy reflects the daily 48-hour window. Simulated email failure, retry, opt-out, push-only delivery and redacted dry runs passed. All 43 web tests and four local Chrome workflows passed with web TypeScript and targeted lint. Hosted email delivery remains unverified.

The official launch cuts are private. Hold all outreach for the official launch after production verification.

## Password recovery and storage

The 390px Chrome rehearsal used fictional credentials and simulated delivery. A rate-limited request could be retried. The confirmation omitted the address. An expired link led back to the request page. A new link opened the password form, mismatched passwords blocked submission and a rejected update could be retried. A fresh login reached the dashboard. Opening the update page without a code displayed no form. The separate authentication confirmation page routed the signed-in student without a university to onboarding.

The owner reported a cloud storage upgrade. Provider, scope, sync status, recovery and retention remain unverified. All six files restored from the local launch ZIP matched the originals byte for byte. Eight offline retention checks passed. Keep the seven-day syllabus lifecycle check and the 30-day account deletion review open until the owner verifies cloud settings and recoverable copies. See [storage verification](HUMAN_ACTION_ITEMS.md#storage-upgrade-verification).

## Launch preparation

The homepage now omits beta recruitment. Local Chrome verified registration and calculator links without horizontal overflow at 390px and 1280px. The standalone page and tester records remain unchanged.

Fictional Stripe prices covered $4.99 monthly, $12.99 once and $24.99 yearly, rejected mismatches and recovered from an unavailable lookup. Staging now checks the selected sandbox price before creating a session. Phone Chrome recovered from a connection failure and confirmed delayed Pro access without another purchase. Real sandbox prices and webhook deliveries remain unverified.

Disposable PostgreSQL verified that referral expiry preserves a subsequent four-month purchase. Simulated account closure invalidated the owner’s public link and preserved the recipient’s independent copy. The cleanup batch continued after finding a retained blob version. Reminder tests covered timestamp retries, a persistent failure signal and stable email keys across reordered rows.

The staging schema previously required a linked owner for every professor rating. A pending migration preserves the published rating with a null owner on closure. Disposable PostgreSQL verified unlinking, rollback, ownership isolation and an aggregate staging readiness report for RLS, triggers, expiry configuration and the closure queue. Apply the migration separately to existing projects only after reviewing the current foreign key. Hosted configuration and end-to-end closure remain open.

The account route now relies on the schema’s Auth cascade for academic data. The offline route test rejected a cancellation failure and an avatar removal error, then forced a database cleanup trigger failure. The grade remained 95. Retrying removed the account and its academic rows, queued one closure, kept the rating unlinked and preserved the other student’s profile and avatar. Billing, avatar deletion and rating unlinking remain separate from the Auth transaction.

All seven local browser workflows passed on rerun. The first syllabus run timed out at login. The helper now waits for React to reflect an edit before submitting the form.

## December 25 dependency and launch checks

GitHub reported 143 open alerts across web (14), mobile (110), Azure API (1) and Functions (18). After 2b01dd0, GitHub marked every one of the original 143 alerts fixed. Two further GitHub queries returned zero open alerts. This verifies the repository dependency graph. Hosted service versions still require deployment checks. Next.js 16.4.6 passed local Chrome and macOS 11 native module checks. The production-mode build generated 62 static outputs, including the 1200 × 630 Open Graph PNG, without the Edge Runtime warning. Azure Functions 4.17.1 removed its old Undici dependency. Azure Monitor uses a scoped HTTP instrumentation update. Expo remains on SDK 54 with targeted dependency overrides. Revisit overrides when the parent packages adopt the fixes. Mobile feature work remains paused.

All four clean installs passed with scripts disabled. Verified TypeScript, 46 web tests, seven local Chrome workflows, eight sidecar tests including quota, seven Functions tests, six mobile tests, offline iOS JavaScript export without bytecode, and disposable database checks. Azure host registration, native device testing and provider activation remain separate. The public homepage showed registration without beta recruitment. Staging checkout was disabled and returned the noindex header.

## Signed-out launch walkthrough

GitHub reported both Vercel deployments successful for a246072. On December 25, live Chrome checks at 390px and 1440px in America/Chicago verified homepage links, signup and login forms, both calculators and no beta invitation. GPA and final-grade examples passed. Staging login and upgrade returned noindex headers. Checkout was disabled and the password request form opened. No account submissions or provider requests were needed. Repeat using the [browser instructions](../web/tests/browser/README.md).

The staging report now distinguishes a configured schedule from the latest completed expiry job and checks academic deletion cascades. Disposable PostgreSQL covered missing history, stale and failed runs, an unrelated job, an in-progress run and a missing foreign key. Hosted results remain pending.

## December 25 billing preparation

The owner reported successful signup, password recovery and the grade walkthrough. The owner deferred further manual checks. The individual SQL values, phone sharing limits and hosted billing results remain unconfirmed.

The homepage and upgrade page use the same plan prices as checkout. The pass flag controls semester and annual visibility. The sandbox catalog command previews definitions offline and can create missing prices in a dedicated test account after approval. Only the preview and simulated provider tests were run. Settings now distinguishes timed, complimentary, Apple and Stripe access without assuming monthly billing. Retrying the same plan while the upgrade page remains open reuses its Stripe idempotency key. Reloading or opening another tab starts a separate attempt.

## Next

Provider setup remains separate. Keep paid scans and publication on hold. The [activation checklist](HUMAN_ACTION_ITEMS.md) covers the unverified database results and dashboard steps.

Follow the [Stripe sandbox rehearsal](STRIPE_STAGING.md) when provider setup is authorized. Recheck owner sign-in before the remaining [hosted checks](HUMAN_ACTION_ITEMS.md). Use a separate fictional course for phone layout, midnight exam dates, retry at the free limit and revocation with an open preview. Preserve both existing courses. Keep paid integrations off during this rehearsal.
