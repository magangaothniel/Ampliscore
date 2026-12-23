// Run from the repository root with @electric-sql/pglite 0.3.14 on NODE_PATH.
// PGlite uses an empty in-memory database, independent of Supabase.
const { PGlite } = require("@electric-sql/pglite");
const { readFileSync } = require("node:fs");

const read = file => readFileSync(file, "utf8");

async function createSharingDatabase() {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
      $$;
    `);
    // Simulate the auth identities locally and include the columns used by
    // the current calendar and course UI beyond the original schema.
    const tables = read("web/src/lib/schema.sql").split("-- Professor ratings")[0];
    await db.exec(tables.replace("references auth.users on delete cascade", ""));
    await db.exec(`
      alter table courses add column if not exists current_grade numeric;
      alter table assignments add column if not exists is_exam boolean default false;
    `);
    await db.exec(read("web/src/lib/migrations/2026-12-20-setups.sql"));
    return db;
  } catch (error) {
    await db.close();
    throw error;
  }
}

module.exports = { createSharingDatabase };
