import assert from "node:assert/strict";
import test from "node:test";
import { categoryGrade, courseGrade, projectedCourse, requiredPlannedGpa, semesterGpa } from "../src/lib/gpa.ts";

const categories = [{ id: "quiz", weight: 30 }, { id: "final", weight: 70 }];
const upcoming = { category_id: "final", grade: null, max_grade: 100, completed: false };
const quiz = { category_id: "quiz", grade: 9, max_grade: 10, completed: true };

test("ungraded imports do not dilute the first score", () => {
  assert.equal(categoryGrade([upcoming]), null);
  assert.equal(courseGrade(categories, [quiz, upcoming]), 90);
});

test("category and course percentages both use earned points over available points", () => {
  const quizzes = [quiz, { ...quiz, grade: 15, max_grade: 30 }];
  assert.equal(categoryGrade(quizzes), 60);
  assert.equal(courseGrade(categories, quizzes), 60);
  const final = { ...upcoming, completed: true, grade: 80 };
  assert.equal(courseGrade(categories, [...quizzes, final]), 74);
});

test("a real zero counts toward GPA while a course awaiting its first grade does not", () => {
  const pending = { current_grade: 0, credits: 3, hasGrades: false };
  const zero = { ...pending, hasGrades: true };
  assert.equal(semesterGpa([pending]).gpa, null);
  assert.equal(semesterGpa([zero]).gpa, 0);
  assert.equal(semesterGpa([zero, pending, { current_grade: 95, credits: 3 }]).gpa, 2);
});

test("a slider override of zero counts until reset, without changing the current GPA", () => {
  const pending = { current_grade: 0, credits: 3, hasGrades: false };
  const earned = { current_grade: 95, credits: 3, hasGrades: true };
  assert.equal(semesterGpa([earned, projectedCourse(pending, 0)]).gpa, 2);
  assert.equal(semesterGpa([earned, projectedCourse(pending)]).gpa, 4);
  assert.equal(semesterGpa([projectedCourse(earned, 0)]).gpa, 0);
});

test("targets use projected credits and points, skipping untouched courses", () => {
  const pending = { current_grade: 0, credits: 3, hasGrades: false };
  const prior = { gpa: null, credits: null };
  const semester = semesterGpa([pending, projectedCourse(pending, 95)]);
  assert.equal(requiredPlannedGpa(3.5, semester, 3, prior), 3);
  assert.equal(requiredPlannedGpa(3.5, semester, 0, prior), null);
  assert.equal(requiredPlannedGpa(3, semesterGpa([projectedCourse(pending, 0)]), 3, prior), 6);
});

test("prior credits can make a target unreachable even with straight As", () => {
  const prior = { gpa: 2, credits: 45 };
  assert.equal(requiredPlannedGpa(3.5, semesterGpa([]), 15, prior), 8);
  assert.equal(requiredPlannedGpa(2.5, semesterGpa([]), 15, prior), 4);
  assert.equal(requiredPlannedGpa(1, semesterGpa([]), 15, prior), 0);
});
