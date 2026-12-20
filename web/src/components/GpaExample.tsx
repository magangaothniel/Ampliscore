"use client";

import { useState } from "react";
import { courseGrade, formatGpa, semesterGpa } from "@/lib/gpa";
import { getLetterGrade } from "@/lib/utils";

export default function GpaExample() {
  const [scored, setScored] = useState(false);
  const chemistry = courseGrade([{id:"work",weight:70},{id:"exam",weight:30}], [
    {category_id:"work",grade:78,max_grade:100,completed:true},
    {category_id:"exam",grade:95,max_grade:100,completed:scored},
  ]);
  const courses = [
    { name: "Organic Chemistry", code: "CHM 350", pct: chemistry, tone: chemistry < 80 ? "warn" : "good" },
    { name: "Linear Algebra", code: "MATH 220", pct: 91, tone: "good" },
    { name: "Microeconomics", code: "ECON 120", pct: 85, tone: "good" },
  ];
  const { gpa } = semesterGpa(courses.map(c => ({current_grade:c.pct,credits:3})));
  return (
    <div className="bg-white rounded-xl border border-ink-200 shadow-card p-6">
      <p className="text-xs font-semibold uppercase tracking-wide text-ink-400 mb-1">Sample semester GPA</p>
      <div className="font-display text-6xl font-bold text-brand-600 tnum leading-none mb-6" aria-live="polite">{formatGpa(gpa)}</div>
      <div className="space-y-4">
        {courses.map((c) => (
          <div key={c.code}>
            <div className="flex items-baseline justify-between mb-1.5">
              <div>
                <p className="text-sm font-medium text-ink-900">{c.name}</p>
                <p className="text-xs text-ink-400">{c.code} · 3 credits</p>
              </div>
              <div className="text-right">
                <p className={`font-display text-lg font-bold tnum ${c.tone === "warn" ? "text-warn" : "text-good"}`}>
                  {c.pct}%
                </p>
                <p className="text-xs text-ink-400 tnum">{getLetterGrade(c.pct)}</p>
              </div>
            </div>
            <div className="h-1.5 bg-ink-100 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full ${c.tone === "warn" ? "bg-warn" : "bg-good"}`}
                style={{ width: `${c.pct}%` }}
              />
            </div>
          </div>
        ))}
      </div>
      <div className="mt-5 border-t border-ink-100 pt-4 text-sm">
        <p className="mb-2 text-ink-600">{scored
          ? "That exam raised your chemistry grade from 78% to 83.1% and your GPA from 3.00 to 3.23."
          : "Try it. Your chemistry exam is worth 30% of your course grade."}</p>
        <button className="font-semibold text-brand-700 hover:underline" onClick={() => setScored(!scored)}>
          {scored ? "Reset example" : "Add a 95% exam score →"}
        </button>
      </div>
    </div>
  );
}
