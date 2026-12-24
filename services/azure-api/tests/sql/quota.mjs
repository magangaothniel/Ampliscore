import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { withAccessDb } from "../../../../web/tests/sql/check-access.cjs";
import quota from "../../dist/quota.js";

test("the quota client reserves, releases and spends only the caller's scan", t => withAccessDb(async db => {
  // Run in an isolated node --test process. Intercept the SDK's HTTP requests
  // before creating any client and map fictional identities to local SQL roles.
  process.env.SUPABASE_URL = "https://example.invalid";
  process.env.SUPABASE_ANON_KEY = "fixture";
  const student = randomUUID();
  const peer = randomUUID();
  const pro = randomUUID();
  await db.query("insert into profiles(id,is_pro) values ($1,false),($2,false),($3,true)", [student, peer, pro]);
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(String(url), "https://example.invalid/rest/v1/rpc/syllabus_slot");
    assert.equal(init.method, "POST");
    const authorization = new Headers(init.headers).get("authorization");
    const id = [student, peer, pro].find(value => authorization === "Bearer " + value);
    assert.ok(id);
    const { action, ticket } = JSON.parse(init.body);
    return db.transaction(async tx => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [id]);
      const { rows } = await tx.query("select syllabus_slot(action => $1, ticket => $2) as status", [action, ticket]);
      return Response.json(rows[0].status);
    });
  });
  const slot = id => quota.syllabusSlot("Bearer " + id);
  const first = slot(student);
  const retry = slot(student);
  const other = slot(peer);
  assert.equal(await first("reserve"), "ok");
  assert.equal(await retry("reserve"), "busy");
  assert.equal(await other("reserve"), "ok");
  assert.equal(await first("release"), "ok");
  assert.equal(await retry("reserve"), "ok");
  assert.equal(await first("commit"), "busy");
  await db.query("update syllabus_usage set reserved_until=now() where owner_id=$1", [student]);
  assert.equal(await retry("commit"), "busy");
  const final = slot(student);
  assert.equal(await final("reserve"), "ok");
  assert.equal(await retry("release"), "busy");
  assert.equal(await final("commit"), "ok");
  assert.equal(await slot(student)("reserve"), "upgrade");
  assert.equal(await other("commit"), "ok");
  assert.equal(await slot(pro)("reserve"), "pro");
  assert.equal(await slot(pro)("reserve"), "pro");
}));
