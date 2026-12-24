import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
import crypto from "node:crypto";
import ts from "typescript";

test("queued digests recheck opt-outs and retain delivery identity across retries", async () => {
  const id = crypto.randomUUID();
  const profile = { id, digest_enabled: false };
  const deliveries = [];
  const db = {
    auth: { admin: { getUserById: async () => ({ data: { user: { email: "student@example.invalid" } } }) } },
    from(table) {
      return {
        select() { return this; },
        eq(field, value) { assert.equal(value, id); return this; },
        in() { return this; },
        then(resolve) { resolve({ data: table === "profiles" ? [profile] : [] }); },
      };
    },
  };
  const modules = {
    crypto,
    "next/server": { NextResponse: Response },
    "@supabase/supabase-js": { createClient: () => db },
    "@/lib/gpa": {}, "@/lib/utils": { calculateGPA: () => 0 },
    "@/lib/emailTemplate": { weeklyDigestEmail: () => "fictional" },
    resend: { Resend: class {
      emails = { send: async (_, options) => {
        deliveries.push(options.idempotencyKey);
        return { error: deliveries.length === 1 };
      } };
    } },
  };
  const source = readFileSync(new URL("../src/app/api/digest/route.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const env = { DIGEST_SECRET: "fixture" };
  const route = {};
  compileFunction(outputText, ["require", "exports", "process"])(key => {
    assert.ok(Object.hasOwn(modules, key));
    return modules[key];
  }, route, { env });
  const send = () => route.POST({ json: async () => ({
    action: "deliver", secret: "fixture", day: "2027-01-04", userId: id,
  }) });
  assert.equal((await send()).status, 503);
  env.AZURE_DIGEST_ENABLED = "true";
  assert.equal((await send()).status, 200);
  assert.deepEqual(deliveries, []);
  profile.digest_enabled = true;
  assert.equal((await send()).status, 503);
  assert.equal((await send()).status, 200);
  assert.deepEqual(deliveries, Array(2).fill("weekly-2027-01-04-" + id));
});
