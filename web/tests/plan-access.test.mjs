import test from "node:test";
import assert from "node:assert/strict";
import { planAccess, referralProgress } from "../src/lib/planAccess.ts";
import { isCurrentTerm } from "../src/lib/terms.ts";

test("free students keep the planner until passes launch", () => {
  assert.equal(planAccess({},false).canPlan,true);
  assert.equal(planAccess({},true).canPlan,false);
  assert.equal(planAccess({},false).canPredict,false);
  assert.equal(planAccess(null,true).canPredict,false);
});
test("beta prediction and planner access never grant unlimited courses", () => {
  for (const passes of [false,true]) {
    const beta = planAccess({is_beta:true},passes);
    assert.deepEqual(beta,{pro:false,canPredict:true,canPlan:true,predictionCap:10});
    const pro = planAccess({is_pro:true},passes);
    assert.deepEqual(pro,{pro:true,canPredict:true,canPlan:true,predictionCap:50});
  }
});
test("a spring course joins the semester GPA when the new term begins", () => {
  assert.equal(isCurrentTerm("Spring",2027,new Date(2026,11,20)),false);
  assert.equal(isCurrentTerm("Spring",2027,new Date(2027,0,5)),true);
});

test("referral messages show progress and stop promising rewards after three signups", () => {
  assert.match(referralProgress(0, false).message, /3 friends.*Pro for free/);
  assert.match(referralProgress(1, true).message, /2 more friends.*one free month/);
  assert.match(referralProgress(2, true).message, /1 more friend to sign up/);
  for (const count of [3, 6]) {
    const progress = referralProgress(count, true);
    assert.equal(progress.remaining, 0);
    assert.doesNotMatch(progress.message, /Pro|free month/);
  }
});
