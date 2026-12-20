# Activation checklist

- [ ] Verify NEXT_PUBLIC_AZURE_API_URL points to https://ca-ampliscore-api.delightfulmoss-f563e496.centralus.azurecontainerapps.io on Vercel, review blob retention and privacy, then test signup, five sanitized syllabi, refresh persistence and first score with an approved account before recording the demo.

- [ ] Apply web/src/lib/migrations/2026-12-20-setups.sql in staging first. Test two accounts, including a full free account and revoked link. Then apply to production and enable NEXT_PUBLIC_SHARE_SETUPS=true on Vercel.

- [ ] Enable Supabase Cron and verify pro_source, existing profile protection, and referral_count triggers in staging. Replace any separate legacy permanent referral grant before enabling web/src/lib/migrations/2026-12-20-access.sql. Verify protected fields, one referral month after three signups, timed expiry every five minutes and Apple/Stripe preservation.
- [ ] Create USD prices for Semester Pass ($12.99 one-time, four months) and Annual Pass ($24.99 yearly). Set STRIPE_SEMESTER_PRICE_ID and STRIPE_ANNUAL_PRICE_ID on Vercel. Keep STRIPE_PRICE_ID monthly. Test checkout.session.completed, checkout.session.async_payment_succeeded, customer.subscription.deleted and replay in Stripe test mode. Review refunds and payment terms before launch.
- [ ] Deploy the new sidecar and web build after migrations. Coordinate NEXT_PUBLIC_PASSES=true on Vercel with SYLLABUS_QUOTA=true on Container Apps. Test free, Pro and expired users. One successful scan consumes the allowance even if review is abandoned. Existing users start with one scan.
