import test from "node:test";
import assert from "node:assert/strict";
import { saveStartingGpa } from "../src/lib/startingGpa.ts";
import { semesterGpa, cumulativeGpa } from "../src/lib/gpa.ts";

const prior = { prior_gpa: 3, prior_credits: 9 };
const fields = { full_name: "Demo", university: "", major: "", year_of_study: null };

function fixture(result, user = { id: "student" }) {
  const writes = [];
  const query = {
    update(values) { writes.push(values); return query; },
    eq(key, id) { assert.equal(key, "id"); assert.equal(id, "student"); return query; },
    select() { return query; },
    async single() { return result; },
  };
  return {
    writes,
    auth: { async getUser() { return { data: { user } }; } },
    from(table) { assert.equal(table, "profiles"); return query; },
  };
}

test("a rejected or empty update cannot confirm a new GPA", async () => {
  for (const result of [{ error: { message: "failed" } }, { data: null }, { data: { id: "student" } }]) {
    await assert.rejects(saveStartingGpa(fixture(result), "student", prior));
  }
});

test("an expired or changed login cannot write another student's starting GPA", async () => {
  for (const user of [null, { id: "different" }]) {
    const db = fixture({}, user);
    await assert.rejects(saveStartingGpa(db, "student", prior));
    assert.equal(db.writes.length, 0);
  }
});

test("the confirmed database value drives cumulative GPA after retry", async () => {
  const result = { error: { message: "temporary" } };
  const db = fixture(result);
  const input = { ...prior, prior_gpa: 3.004 };
  await assert.rejects(saveStartingGpa(db, "student", input));
  Object.assign(result, { error: null, data: { id: "student", ...prior } });
  const saved = await saveStartingGpa(db, "student", input);
  assert.deepEqual(saved, prior);
  assert.deepEqual(db.writes[1], { ...input, gpa_prompt_seen: true });
  const term = semesterGpa([{ credits: 3, current_grade: 95 }]);
  assert.equal(cumulativeGpa(term, saved.prior_gpa, saved.prior_credits), 3.25);
});

test("skipping preserves prior grades while clearing both profile inputs removes them", async () => {
  const db = fixture({ data: { id: "student" } });
  await saveStartingGpa(db, "student", null);
  assert.deepEqual(db.writes[0], { gpa_prompt_seen: true });
  await saveStartingGpa(db, "student", null, fields);
  assert.deepEqual(db.writes[1], { ...fields, prior_gpa: null, prior_credits: null });
});
