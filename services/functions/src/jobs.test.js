import test from "node:test";
import assert from "node:assert/strict";
import {digestDay,digestMessage,kStateRows} from "./jobs.js";
test("one Monday 8am run in Central time in both seasons",()=>{
  assert.equal(digestDay(new Date("2027-01-04T14:00Z")),"2027-01-04");
  assert.equal(digestDay(new Date("2027-01-04T13:00Z")),null);
  assert.equal(digestDay(new Date("2027-07-05T13:00Z")),"2027-07-05");
  assert.equal(digestDay(new Date("2027-07-05T14:00Z")),null);
  const job=digestMessage("00000000-0000-4000-8000-000000000001","2027-07-05");
  assert.deepEqual(job,digestMessage(job.body.userId,job.body.day));
});
test("catalog keeps public aggregates and rejects personal columns or small cells",()=>{
  const course={code:"CIS 100",title:"Example",term:"Fall 2026"};
  assert.equal(kStateRows([course])[0].counts,null);
  assert.equal(kStateRows([{...course,counts:{A:12,B:8,C:5,D:0,F:0}}])[0].counts.B,8);
  assert.throws(()=>kStateRows([{...course,email:"sample"}]));
  assert.throws(()=>kStateRows([{...course,counts:{A:12,B:1,C:5,D:0,F:0}}]));
});
