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
