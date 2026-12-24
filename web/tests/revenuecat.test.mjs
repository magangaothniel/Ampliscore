import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
import ts from "typescript";

function fixture() {
  const profile = { id: "student", is_pro: false, pro_source: null };
  let failed = false;
  const db = {
    from(table) {
      assert.equal(table, "profiles");
      return {
        update(change) {
          const filters = {};
          return {
            eq(field, value) { filters[field] = value; return this; },
            select() { return this; },
            single() {
              if (failed) return { error: "unavailable" };
              if (!Object.entries(filters).every(([key, value]) => profile[key] === value)) return {data:null};
              Object.assign(profile, change);
              return { data:profile };
            },
            then(resolve) { resolve(this.single()); },
          };
        },
      };
    },
  };
  const modules = {
    "next/server": { NextResponse: Response },
    "@supabase/supabase-js": { createClient: () => db },
  };
  const source = readFileSync(new URL("../src/app/api/revenuecat/webhook/route.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const route = {};
  compileFunction(outputText, ["require", "exports", "process"])(key => {
    assert.ok(Object.hasOwn(modules, key));
    return modules[key];
  }, route, { env:{REVENUECAT_WEBHOOK_SECRET:"fixture"} });
  const deliver = (type, overrides = {}) => route.POST(new Request("https://example.invalid", {
    method:"POST", headers:{authorization:"fixture"},
    body: JSON.stringify({event:{
      type, store:"APP_STORE", app_user_id:"student", entitlement_ids:["pro"],
      expiration_at_ms:Date.now() + 60000, ...overrides,
    }}),
  }));
  return { profile, deliver, fail(value) { failed = value; } };
}

test("Apple access requires an active subscription and confirmed profile update", async () => {
  const {deliver, profile, fail} = fixture();
  await deliver("TEST");
  await deliver("INITIAL_PURCHASE", { entitlement_ids:[] });
  await deliver("RENEWAL", { expiration_at_ms:1 });
  await deliver("RENEWAL", { store:"PLAY_STORE" });
  assert.equal(profile.is_pro,false);
  assert.equal((await deliver("RENEWAL", {app_user_id:"missing"})).status,503);
  fail(true);
  assert.equal((await deliver("INITIAL_PURCHASE")).status,503);
  fail(false);
  assert.equal((await deliver("INITIAL_PURCHASE")).status,200);
  await deliver("CANCELLATION");
  assert.equal(profile.pro_source,"apple");
  assert.equal(profile.is_pro,true);
  fail(true);
  assert.equal((await deliver("EXPIRATION",{expiration_at_ms:1})).status,503);
  fail(false);
  await deliver("EXPIRATION",{expiration_at_ms:1});
  assert.equal(profile.is_pro,false);
  Object.assign(profile, {pro_source:"stripe", is_pro:true});
  await deliver("EXPIRATION",{expiration_at_ms:1});
  assert.equal(profile.is_pro,true);
  assert.equal(profile.pro_source,"stripe");
});
