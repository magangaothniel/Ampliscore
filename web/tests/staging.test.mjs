import assert from "node:assert/strict";
import test from "node:test";
import { proxy, config } from "../src/proxy.ts";
import { GET } from "../src/app/auth/callback/route.ts";
import { readFileSync } from "node:fs";

const db = "https://fictional.supabase.co";
const live = "https://zykldxurxazvcatvfxkd.supabase.co";
async function buildConfig(extra = {}) {
  const previous = process.env;
  process.env = {
    VERCEL: "1", VERCEL_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: db,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "public-test", ...extra,
  };
  try {
    return (await import("../next.config.ts?" + JSON.stringify(extra))).default;
  } finally {
    process.env = previous;
  }
}

test("separate project on main allows staging HTTPS and realtime only", async () => {
  const settings = await buildConfig();
  assert.equal(settings.env.NEXT_PUBLIC_AZURE_API_URL, "");
  const [{ headers }] = await settings.headers();
  const csp = headers.find(h => h.key === "Content-Security-Policy").value;
  assert.ok(csp.includes(db) && csp.includes("wss://fictional.supabase.co"));
  assert.ok(!csp.includes(live) && !csp.includes("azurecontainerapps.io"));
  assert.ok(headers.some(h => h.key === "X-Robots-Tag" && h.value.includes("noindex")));
  const production = await buildConfig({ NEXT_PUBLIC_SUPABASE_URL: live });
  assert.equal(production.env.ISOLATED_STAGING, "false");
  assert.match(production.env.NEXT_PUBLIC_AZURE_API_URL, /azurecontainerapps/);
});

test("explicit isolation rejects production DB and provider credentials", async () => {
  await assert.rejects(buildConfig({ AMPLISCORE_STAGING: "true", NEXT_PUBLIC_SUPABASE_URL: live }), /separate hosted/);
  for (const key of ["RESEND_API_KEY", "STRIPE_SECRET_KEY", "CRON_SECRET", "NEXT_PUBLIC_AZURE_API_URL", "SUPABASE_SERVICE_ROLE_KEY", "AMPLISCORE_INTERNAL_KEY"]) {
    await assert.rejects(buildConfig({ [key]: "placeholder" }), /Remove/);
  }
});

test("isolated proxy covers all scheduled jobs and static beta signup", async () => {
  const { crons } = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url)));
  assert.ok(crons.every(job => job.path.startsWith("/api/")));
  assert.deepEqual(config.matcher, ["/api/:path*", "/beta.html"]);
  const previous = process.env;
  try {
    process.env = (await buildConfig()).env;
    assert.equal(proxy().status, 404);
    process.env = (await buildConfig({ NEXT_PUBLIC_SUPABASE_URL: live })).env;
    assert.equal(proxy(), undefined);
  } finally {
    process.env = previous;
  }
});

test("auth callback stays on the deployment origin", async () => {
  const origin = "https://staging.example";
  for (const next of ["/courses", "//other.example", "/\\other.example", "https://other.example"]) {
    const res = await GET(new Request(origin + "/auth/callback?next=" + encodeURIComponent(next)));
    assert.equal(res.headers.get("location"), origin + (next === "/courses" ? "/courses" : "/dashboard"));
  }
});

const origin = "https://ampliscore-staging.vercel.app";
const rehearsal = {
  AMPLISCORE_STAGING: "true", STAGING_STRIPE_TEST_MODE: "true", NEXT_PUBLIC_APP_URL: origin,
  NEXT_PUBLIC_PASSES: "true", STAGING_STRIPE_SECRET_KEY: "sk_test_fixture",
  STAGING_STRIPE_WEBHOOK_SECRET: "whsec_fixture", STAGING_SUPABASE_ADMIN_KEY: "fixture-admin",
  STRIPE_PRICE_ID: "price_month", STRIPE_SEMESTER_PRICE_ID: "price_term", STRIPE_ANNUAL_PRICE_ID: "price_year",
};

test("billing requires explicit isolated staging, test credentials and three plans", async () => {
  for (const invalid of [
    { AMPLISCORE_STAGING: "false" }, { NEXT_PUBLIC_SUPABASE_URL: live },
    { NEXT_PUBLIC_APP_URL: "https://ampliscore.app" }, { STAGING_STRIPE_SECRET_KEY: "sk_live_fixture" },
    { STRIPE_WEBHOOK_SECRET: "whsec_fixture" }, { STAGING_STRIPE_WEBHOOK_SECRET: "" },
    { STAGING_SUPABASE_ADMIN_KEY: "" }, { STRIPE_PRICE_ID: "price_year" }, { NEXT_PUBLIC_PASSES: "false" },
  ]) await assert.rejects(buildConfig({ ...rehearsal, ...invalid }), /Stripe rehearsal|separate hosted|Remove/);
  const { env } = await buildConfig(rehearsal);
  assert.equal(env.STAGING_BILLING_ENABLED, "true");
  assert.doesNotMatch(JSON.stringify(env), /fixture/);
});

test("staging only permits checkout and webhook POSTs on the designated domain during rehearsal", async () => {
  const previous = process.env;
  try {
    for (const enabled of [false, true]) {
      process.env = (await buildConfig(enabled ? rehearsal : {})).env;
      for (const route of ["checkout", "webhook"]) {
        const url = origin + "/api/stripe/" + route;
        assert.equal(proxy(new Request(url, { method: "POST" }))?.status, enabled ? undefined : 404);
        assert.equal(proxy(new Request(url)).status, 404);
        assert.equal(proxy(new Request(url.replace(origin, "https://preview.example"), { method: "POST" })).status, 404);
      }
      const { crons } = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url)));
      for (const path of ["/beta.html", "/api/stripe/portal", "/api/stripe/checkout/extra", ...crons.map(job => job.path)]) {
        assert.equal(proxy(new Request(origin + path, { method: "POST" })).status, 404);
      }
    }
  } finally {
    process.env = previous;
  }
});
