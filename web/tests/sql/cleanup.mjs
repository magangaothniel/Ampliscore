// Disposable Auth and Azure fixtures only. Run from the repo root with PGlite on NODE_PATH.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { cleanupSyllabi } from "../../../services/functions/src/cleanup.js";

const {PGlite} = createRequire(import.meta.url)("@electric-sql/pglite");

test("only committed account closures schedule a scoped, retried and rechecked cleanup", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`create schema auth; create table auth.users(id uuid primary key);
    create role anon; create role authenticated; create role service_role;`);
  await db.exec(readFileSync("web/src/lib/migrations/2026-12-23-syllabus-cleanup.sql","utf8"));
  const owner = randomUUID(), peer = randomUUID();
  await db.query("insert into auth.users values ($1),($2)", [owner, peer]);
  await db.exec("begin; delete from auth.users; rollback;");
  const pending = async () => (await db.query("select * from syllabus_cleanup")).rows;
  assert.deepEqual(await pending(), []);
  await db.exec("set role authenticated");
  await assert.rejects(db.query("select * from claim_syllabus_cleanup()"), /permission denied/);
  await assert.rejects(db.query("select * from syllabus_cleanup"), /permission denied/);
  await db.exec("reset role");
  await db.query("delete from auth.users where id=$1", [owner]);
  // Use the installed Azure SDK for URL construction only. All I/O is simulated.
  const {BlobServiceClient} = createRequire(new URL("../../../services/functions/package.json", import.meta.url))("@azure/storage-blob");
  const sdk = BlobServiceClient.fromConnectionString(
    "BlobEndpoint=https://fixture.blob.core.windows.net;SharedAccessSignature=sv=fixture&sig=fixture"
  ).getContainerClient("syllabi");
  assert.ok(new URL(sdk.url).search);
  const paths = new Set([owner+"/"+randomUUID(),owner+"/1700000000000-1234abcd-sample.pdf",peer+"/"+randomUUID()]);
  let blocked = true;
  const container = {
    url:sdk.url,
    async *listBlobsFlat({prefix,includeDeleted,includeVersions,includeSnapshots}) {
      assert.equal(prefix, owner+"/");
      assert.ok(includeDeleted && includeVersions && includeSnapshots);
      for (const name of paths) if (name.startsWith(prefix)) {
        yield {name,properties:{etag:"fixture",blobType:"BlockBlob"},deleted:blocked};
      }
    },
    getBlobClient(name) {
      return {url:sdk.getBlobClient(name).url, async deleteIfExists(options) {
        assert.equal(options.conditions.ifMatch,"fixture");
        paths.delete(name);
      }};
    },
  };
  const env = {SUPABASE_URL:"https://example.invalid",SUPABASE_SERVICE_ROLE_KEY:"fixture",
    SyllabusStorage:"fixture",SYLLABUS_CLEANUP_ACCOUNT:"fixture"};
  const run = () => cleanupSyllabi({
    env, BlobServiceClient:{fromConnectionString:()=>({
      accountName:"fixture", getContainerClient(name){assert.equal(name,"syllabi");return container;},
    })},
    fetch:async (endpoint, init) => db.transaction(async tx => {
      await tx.exec("set local role service_role");
      if (endpoint.endsWith("/claim_syllabus_cleanup")) {
        return Response.json((await tx.query("select * from claim_syllabus_cleanup()")).rows);
      }
      assert.ok(endpoint.endsWith("/confirm_syllabus_cleanup"));
      const {ticket} = JSON.parse(init.body);
      const result = await tx.query("select confirm_syllabus_cleanup($1) as ok", [ticket]);
      return Response.json(result.rows[0].ok);
    }),
  });
  await run();
  assert.equal((await pending())[0].lease,null);
  env.SYLLABUS_CLEANUP_ENABLED="true";
  env.SUPABASE_URL="https://zykldxurxazvcatvfxkd.supabase.co";
  await assert.rejects(run(), /cleanup incomplete/);
  assert.equal((await pending())[0].lease,null);
  env.SUPABASE_URL="https://example.invalid";
  await assert.rejects(run(), /cleanup incomplete/);
  const oldLease=(await pending())[0].lease;
  assert.ok(oldLease);
  blocked=false;
  await run();
  assert.equal(paths.size,3);
  await db.exec("update syllabus_cleanup set next_check=now()");
  await run();
  assert.equal(paths.size,1);
  assert.ok((await pending())[0].first_clear);
  assert.equal((await db.query("select confirm_syllabus_cleanup($1) as ok",[oldLease])).rows[0].ok,false);
  paths.add(owner+"/"+randomUUID());
  await db.exec("update syllabus_cleanup set next_check=now(),first_clear=now()-interval '25 hours'");
  await run();
  assert.deepEqual(await pending(),[]);
  assert.equal(paths.size,1);
  assert.ok([...paths][0].startsWith(peer+"/"));
});
