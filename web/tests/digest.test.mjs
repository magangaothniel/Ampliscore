import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
import crypto from "node:crypto";
import ts from "typescript";
import * as gpa from "../src/lib/gpa.ts";
import * as terms from "../src/lib/terms.ts";
import * as template from "../src/lib/emailTemplate.ts";

function fixture({ failFirst = false } = {}) {
  const id = crypto.randomUUID();
  const profile = { id, digest_enabled: false };
  const deliveries = [];
  const tables = { profiles: [profile], courses: [], assignments: [], grade_categories: [] };
  const lookups = [];
  const db = {
    auth: { admin: {
      getUserById: async () => ({ data: { user: { email: "student@example.invalid" } } }),
      listUsers: async () => ({ data: { users: tables.profiles.map(p => ({ id: p.id, email: p.id + "@example.invalid" })) } }),
    } },
    from(table) {
      lookups.push(table);
      return {
        select() { return this; },
        eq(field, value) { assert.equal(value, id); return this; },
        in() { return this; },
        then(resolve) { resolve({ data: tables[table] }); },
      };
    },
  };
  const modules = {
    crypto,
    "next/server": { NextResponse: Response },
    "@supabase/supabase-js": { createClient: () => db },
    "@/lib/gpa": gpa, "@/lib/terms": terms,
    "@/lib/emailTemplate": template,
    resend: { Resend: class {
      emails = { send: async (email, options) => {
        deliveries.push({email, key: options?.idempotencyKey});
        return { error: failFirst && deliveries.length === 1 };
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
  const batch = () => route.POST({ json: async () => ({ secret: "fixture" }) });
  return { id, profile, tables, deliveries, send, batch, env, lookups };
}

test("queued digests recheck opt-outs and retain delivery identity across retries", async () => {
  const { id, profile, deliveries, send, env, lookups } = fixture({ failFirst: true });
  assert.equal((await send()).status, 503);
  env.AZURE_DIGEST_ENABLED = "true";
  assert.equal((await send()).status, 200);
  assert.deepEqual(deliveries, []);
  assert.deepEqual(lookups, ["profiles"]);
  profile.digest_enabled = true;
  assert.equal((await send()).status, 503);
  assert.equal((await send()).status, 200);
  assert.deepEqual(deliveries.map(d => d.key), Array(2).fill("weekly-2027-01-04-" + id));
});

test("weekly email matches the dashboard for past terms, ungraded courses and real zeros", async () => {
  const { id, profile, deliveries, send, env, tables } = fixture();
  env.AZURE_DIGEST_ENABLED = "true";
  profile.digest_enabled = true;
  function course(name, grade, semester = "Spring", year = 2027) {
    tables.courses.push({ id: name, user_id: id, name, credits: 3, semester, year });
    tables.grade_categories.push({ id: name, course_id: name, weight: 100 });
    tables.assignments.push({ user_id: id, course_id: name, category_id: name,
      grade, max_grade: 10, completed: grade !== null });
  }
  course("History", 6, "Fall", 2026);
  course("Physics", null);
  assert.equal((await send()).status, 200);
  const empty = deliveries.at(-1).email;
  assert.doesNotMatch(empty.subject, /GPA/);
  assert.match(empty.html, /No grades yet/);
  assert.doesNotMatch(empty.html, /History|0\.00|at-risk courses/i);

  course("Algebra", 9.5);
  assert.equal((await send()).status, 200);
  const graded = deliveries.at(-1).email;
  assert.match(graded.subject, /GPA: 4\.00/);
  assert.match(graded.html, /95%/);
  assert.doesNotMatch(graded.html, /History/);

  course("Statistics", 0);
  assert.equal((await send()).status, 200);
  const zero = deliveries.at(-1).email;
  assert.match(zero.subject, /GPA: 2\.00/);
  assert.match(zero.html, /At-risk courses[\s\S]*Statistics[\s\S]*>0%<\/span>/);
  assert.match(zero.html, /Physics[\s\S]*No grades yet/);
});

test("scheduled batch separates students and excludes prior terms and opt-outs", async () => {
  const { id, profile, deliveries, tables, batch } = fixture();
  profile.digest_enabled = true;
  const peer = crypto.randomUUID();
  tables.profiles.push({ id: peer, digest_enabled: true }, { id: crypto.randomUUID(), digest_enabled: false });
  const semester = terms.currentTerm();
  const year = terms.defaultYearFor(semester);
  for (const [user, name, termYear, grade] of [[id, "Algebra", year, 95], [id, "History", year - 1, 50], [peer, "Science", year, 85]]) {
    tables.courses.push({ id: name, name, user_id: user, semester, year: termYear, credits: 3 });
    tables.grade_categories.push({ id: name, course_id: name, weight: 100 });
    tables.assignments.push({ user_id: user, course_id: name, category_id: name, grade, max_grade: 100, completed: true });
  }
  assert.equal((await batch()).status, 200);
  assert.equal(deliveries.length, 2);
  const [first, second] = deliveries.map(d => d.email);
  assert.equal(first.to, id + "@example.invalid");
  assert.match(first.subject, /GPA: 4\.00/);
  assert.match(first.html, /Algebra/);
  assert.doesNotMatch(first.html, /Science|History/);
  assert.equal(second.to, peer + "@example.invalid");
  assert.match(second.subject, /GPA: 3\.00/);
  assert.match(second.html, /Science/);
  assert.doesNotMatch(second.html, /Algebra|History/);
});
