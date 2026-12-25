import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
import crypto from "node:crypto";
import ts from "typescript";
import { dueSoonMessage } from "../src/lib/expoPush.ts";

const source = readFileSync(new URL("../src/app/api/reminders/route.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});

function fixture(options = {}) {
  const keys = [];
  const email = [], push = [], stamped = [];
  const env = { CRON_SECRET: "fixture", DIGEST_SECRET: "fixture" };
  const item = (id, user_id, hours) => ({
    id, user_id, course_id: "c", completed: false, reminder_sent_at: null,
    name: "Private " + id, is_exam: true, due_date: new Date(Date.now() + hours * 3600000).toISOString(),
  });
  const tables = {
    courses: [{ id: "c", name: "Math" }],
    profiles: ["a", "b"].map(id => ({ id, email: id + "@example.invalid", digest_enabled: id === "a" })),
    push_tokens: [],
    assignments: [item(1,"a",4),item(2,"b",47),item(3,"a",49),item(4,"a",-1),
      {...item(5,"a",2),completed:true},{...item(6,"a",3),reminder_sent_at:"earlier"}],
  };
  const db = { from(table) {
    let rows = tables[table], patch;
    return {
      select() { return this; },
      update(values) { patch = values; return this; },
      eq(k,v) { rows = rows.filter(r => r[k] === v); return this; },
      is(k,v) { return this.eq(k,v); },
      in(k,v) { rows = rows.filter(r => v.includes(r[k])); return this; },
      gte(k,v) { rows = rows.filter(r => r[k] >= v); return this; },
      lte(k,v) { rows = rows.filter(r => r[k] <= v); return this; },
      then(resolve) {
        if (patch && options.writeFailures > 0) {
          options.writeFailures--;
          return resolve({ data: null, error: { message: "offline" } });
        }
        if (patch) for (const r of rows) { stamped.push(r.id); Object.assign(r,patch); }
        resolve({ data:rows });
      },
    };
  }};
  const modules = {
    crypto, "next/server": { NextResponse: Response },
    "@supabase/supabase-js": { createClient: () => db },
    "@/lib/expoPush": { dueSoonMessage, sendPushNotifications: async messages => {
      push.push(...messages);
      return { sent:messages.length, deadTokens:[] };
    }},
    resend: { Resend: class {
      emails = { send:async (msg, {idempotencyKey}) => {
        keys.push(idempotencyKey);
        email.push(msg);
        return !options.accept && email.length === 1 ? {error:{message:"temporarily unavailable"}} : {data:{id:"accepted"}};
      }};
    }},
  };
  const route = {};
  compileFunction(outputText, ["require","exports","process","setTimeout"])(key => {
    assert.ok(Object.hasOwn(modules,key));
    return modules[key];
  }, route, { env }, callback => callback());
  const run = (dry = false) => route.GET({headers:new Headers({authorization:"Bearer fixture"}),
    nextUrl:new URL("https://example.invalid/?dry="+Number(dry))});
  return {env,run,email,push,stamped,tables,keys};
}

test("reminder dry runs only count outstanding work in the next 48 hours and omit student details", async () => {
  const f=fixture();
  const preview=await (await f.run(true)).json();
  assert.equal(preview.assignments,2);
  assert.doesNotMatch(JSON.stringify(preview), /Private|example.invalid/);
  assert.deepEqual([f.email,f.push,f.stamped],[[],[],[]]);
});

test("rejected email remains eligible, successful delivery is excluded, and opt-outs stay respected", async () => {
  const f=fixture();
  assert.equal((await (await f.run()).json()).sent,0);
  assert.deepEqual(f.stamped,[]);
  assert.equal((await (await f.run()).json()).sent,1);
  assert.equal((await (await f.run()).json()).sent,0);
  assert.deepEqual(f.stamped,[1]);
  assert.equal(f.email.length,2);
  assert.ok(f.email.every(m => m.to==="a@example.invalid"));
  assert.match(f.email[0].subject,/Due soon/);
  assert.doesNotMatch(f.email[0].html,/tomorrow|Private [2-6]/);
});

test("a push-only exam reminder counts the accepted device and avoids promising a specific day", async () => {
  const f=fixture();
  f.tables.push_tokens.push({token:"fictional-device",user_id:"b"});
  const result=await (await f.run()).json();
  assert.equal(result.pushed,1);
  assert.equal(f.push[0].title,"Exam due soon");
  assert.deepEqual(f.stamped,[2]);
});

test("missing reminder configuration blocks delivery", async () => {
  const f=fixture();
  delete f.env.DIGEST_SECRET;
  assert.equal((await f.run()).status,503);
  delete f.env.CRON_SECRET;
  assert.equal((await f.run(true)).status,401);
  assert.equal(f.email.length,0);
});

test("a temporary timestamp failure retries only the write for both channels", async () => {
  const f = fixture({accept:true, writeFailures:1});
  f.tables.push_tokens.push({token:"fictional-device",user_id:"a"});
  assert.equal((await f.run()).status,200);
  await f.run();
  assert.deepEqual(f.stamped,[1]);
  assert.equal(f.email.length,1);
  assert.equal(f.push.length,1);
});

test("unrecorded email raises a retry signal and keeps the same key across row ordering", async () => {
  const f = fixture({accept:true, writeFailures:2});
  f.tables.assignments[2].due_date = f.tables.assignments[0].due_date;
  const first = await f.run();
  assert.equal(first.status,503);
  assert.equal((await first.json()).unconfirmed,2);
  assert.deepEqual(f.stamped,[]);
  f.tables.assignments.reverse();
  assert.equal((await f.run()).status,200);
  assert.deepEqual(f.stamped,[3,1]);
  assert.match(f.keys[0],/^reminder-[a-f0-9]{64}$/);
  assert.equal(f.keys[0],f.keys[1]);
  assert.deepEqual(f.email[0],f.email[1]);
  f.tables.assignments.find(row => row.id === 1).reminder_sent_at = null;
  await f.run();
  assert.notEqual(f.keys[1],f.keys[2]);
});
