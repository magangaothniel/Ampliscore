// Disposable PostgreSQL only. No network, account data or payment provider.
const { PGlite } = require("@electric-sql/pglite");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const read = file => readFileSync(join(__dirname, file), "utf8");

async function withAccessDb(run) {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create schema auth;
      create function auth.uid() returns uuid language sql as $$
        select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid
      $$;
      create table profiles (
        id uuid primary key, is_pro boolean default false,
        stripe_customer_id text, referral_count int default 0
      );
      create schema cron;
      create table cron.jobs(job text, schedule text, command text);
      create function cron.schedule(text,text,text) returns void language sql as $$
        insert into cron.jobs values ($1,$2,$3)
      $$;
    `);
    await db.exec(read("../../src/lib/migrations/2026-09-04-pro-source.sql"));
    await db.exec(read("../../src/lib/migrations/2026-12-20-access.sql"));
    await run(db);
  } finally {
    await db.close();
  }
}
module.exports = { withAccessDb };

if (require.main === module) {
  withAccessDb(async db => {
    await db.exec(read("access.sql"));
    console.log("Pass, referral, expiry and free scan checks passed");
  }).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
