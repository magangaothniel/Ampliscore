import test from "node:test";
import assert from "node:assert/strict";
import { checkProAccess } from "../src/lib/proConfirmation.ts";

function client(profile, user = { id: "student" }, error = null) {
  const query = {
    select(columns) { assert.equal(columns, "is_pro"); return query; },
    eq(column, id) { assert.equal(column, "id"); assert.equal(id, user.id); return query; },
    async single() { return profile; },
  };
  return {
    auth: { async getUser() { return { data: { user }, error }; } },
    from(table) { assert.equal(table, "profiles"); return query; },
  };
}

test("repeated Free responses never turn into Pro, a confirmed grant does", async () => {
  const profile = { data: { is_pro: false } };
  const db = client(profile);
  for (let i = 0; i < 12; i++) assert.equal(await checkProAccess(db), "pending");
  profile.data.is_pro = true;
  assert.equal(await checkProAccess(db), "active");
});

test("a missing login differs from a temporary account lookup failure", async () => {
  assert.equal(await checkProAccess(client(null, null, { name: "AuthSessionMissingError" })), "signed-out");
  assert.equal(await checkProAccess(client(null, null, { name: "NetworkError" })), "pending");
  assert.equal(await checkProAccess(client({ error: {}, data: { is_pro: true } })), "pending");
  assert.equal(await checkProAccess(client({ data: null })), "pending");
  assert.equal(await checkProAccess({ auth: { async getUser() { throw new Error("offline"); } } }), "pending");
});
