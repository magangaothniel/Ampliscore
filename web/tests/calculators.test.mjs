import test from "node:test";
import assert from "node:assert/strict";
import { requiredFinal } from "../src/lib/finalGrade.ts";
import { semesterGpa, cumulativeGpa } from "../src/lib/gpa.ts";

test("exam thresholds round up and preserve impossible scores", () => {
  assert.equal(requiredFinal(85,90,30),101.67);
  assert.equal(requiredFinal(90,80,10),0);
  assert.equal(requiredFinal(60,75,100),75);
  assert.equal(requiredFinal(80,85,0),null);
  assert.equal(requiredFinal(90,90,30),90);
});
test("semester and cumulative credits include zero percentages", () => {
  const semester = semesterGpa([{current_grade:95,credits:3},{current_grade:0,credits:1,hasGrades:true}]);
  assert.equal(semester.gpa,3);
  assert.equal(cumulativeGpa(semester,2,4),2.5);
});

test("the homepage exam example moves three equal-credit classes from 3.00 to 3.23", async () => {
  const {courseGrade,formatGpa} = await import("../src/lib/gpa.ts");
  for (const completed of [false,true]) {
    const chemistry = courseGrade([{id:"work",weight:70},{id:"exam",weight:30}], [
      {category_id:"work",grade:78,max_grade:100,completed:true},
      {category_id:"exam",grade:95,max_grade:100,completed},
    ]);
    assert.equal(chemistry,completed ? 83.1 : 78);
    const sem = semesterGpa([chemistry,91,85].map(current_grade => ({current_grade,credits:3})));
    assert.equal(formatGpa(sem.gpa),completed ? "3.23" : "3.00");
  }
});
