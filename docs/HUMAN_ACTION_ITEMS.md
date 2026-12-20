# Activation checklist

- [ ] Verify NEXT_PUBLIC_AZURE_API_URL points to https://ca-ampliscore-api.delightfulmoss-f563e496.centralus.azurecontainerapps.io on Vercel, review blob retention and privacy, then test signup, five sanitized syllabi, refresh persistence and first score with an approved account before recording the demo.

- [ ] Apply web/src/lib/migrations/2026-12-20-setups.sql in staging first. Test two accounts, including a full free account and revoked link. Then apply to production and enable NEXT_PUBLIC_SHARE_SETUPS=true on Vercel.
