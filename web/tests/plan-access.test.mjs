import test from "node:test";
import assert from "node:assert/strict";
import { planAccess } from "../src/lib/planAccess.ts";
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
