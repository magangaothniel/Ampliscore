// Run from the repository root with @electric-sql/pglite 0.3.14 on NODE_PATH.
// PGlite uses an empty in-memory database, independent of Supabase.
const { createSharingDatabase } = require("./sharing-db.cjs");
const { readFileSync } = require("node:fs");

const read = file => readFileSync(file, "utf8");

async function main() {
  const db = await createSharingDatabase();
  try {
    await db.exec(read("web/tests/sql/setup-sharing.sql"));
    console.log("Shared setup checks passed");
  } finally {
    await db.close();
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
