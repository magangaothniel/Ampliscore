# Stripe sandbox rehearsal

This is an optional hosted test. The default staging build keeps checkout disabled. Use fictional students and a dedicated Stripe sandbox. Leave the public site, mobile subscriptions and other providers unchanged.

## Prepare the separate staging project

1. Confirm the Vercel project is **ampliscore-staging** and its Supabase URL and browser key belong to the separate staging database. Keep the existing staging bootstrap. Do not rerun it.
2. In a dedicated Stripe sandbox, create USD prices for monthly ($4.99 recurring), semester ($12.99 one time) and annual ($24.99 recurring yearly). Check the amounts, currency and intervals in Stripe. The build checks for distinct price IDs. Before each staging checkout the server retrieves the selected price and requires an active sandbox USD price at the exact amount, with per-unit pricing and no quantity transformation. Recurring plans must be licensed with a single month or year per interval. A mismatch returns 503 before session creation. Check the selected price in the sandbox and correct its staging mapping before retrying.
3. Register the sandbox endpoint `https://ampliscore-staging.vercel.app/api/stripe/webhook` for `checkout.session.completed`, `checkout.session.async_payment_succeeded` and `customer.subscription.deleted`. Use its own signing secret.
4. Scope the following variables to the **Production** environment of **ampliscore-staging** only. That label refers to the staging project's main deployment. Keep all secret values in Vercel. Never put them in chat, source files or screenshots.

| Setting | Value or source |
| --- | --- |
| `AMPLISCORE_STAGING` | `true` |
| `NEXT_PUBLIC_APP_URL` | `https://ampliscore-staging.vercel.app` |
| `NEXT_PUBLIC_PASSES` | `true` for the rehearsal |
| `STRIPE_PRICE_ID`, `STRIPE_SEMESTER_PRICE_ID`, `STRIPE_ANNUAL_PRICE_ID` | Three sandbox price IDs in monthly, semester and annual order |
| `STAGING_STRIPE_SECRET_KEY` | Server secret from the sandbox, beginning with `sk_test_` |
| `STAGING_STRIPE_WEBHOOK_SECRET` | Server secret for the sandbox endpoint |
| `STAGING_SUPABASE_ADMIN_KEY` | Server-only secret or service role key for the staging database |
| `STAGING_STRIPE_TEST_MODE` | Set to `true` last, then redeploy |

Keep ordinary production credential variables absent. The build rejects the standard Stripe secret and webhook secret, Supabase service role, email, scheduled job and Azure integration settings on staging. The staging admin key must belong to the selected database. The build cannot verify the issuing project.

## Verify

- Open the canonical staging domain. Check for the test-mode banner before clicking a plan. Stop if the Stripe page does not indicate test mode. Use only Stripe's documented test payment methods.
- Use separate free test students for each purchase. Confirm prices, subscription intervals, return to staging on cancel and success, and Pro status after reload. The semester pass should last four months and have no recurring subscription.
- Replay the semester delivery from the sandbox. Confirm the original expiry stays unchanged. For delayed payment, verify access stays Free until the paid event arrives. After a delay longer than 15 seconds, use **Check again** to confirm access without a second purchase.
- Cancel the sandbox subscription from Stripe. Check that a user with no other entitlement loses Pro and a remaining timed pass is preserved. The billing portal and all scheduled web API jobs remain disabled on staging. Verify the separate database expiry job independently.
- Confirm the sandbox destination shows successful deliveries. If checkout or webhook returns 404, check the exact deployment domain, environment scope and deployed revision. Keep the allowlist narrow.

## Finish

Resolve pending sandbox deliveries and cancel remaining sandbox subscriptions. Disable the sandbox event destination. Remove the rehearsal flag and sandbox credentials, restore the prior price, passes and app URL settings, and redeploy the isolated staging project. Verify checkout is disabled and the two billing routes return 404. Revoke dedicated test credentials when retired. Keep the staging isolation flag enabled.
