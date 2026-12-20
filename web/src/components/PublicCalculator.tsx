"use client";

import Link from "next/link";
import { useState } from "react";
import { cumulativeGpa, formatGpa, semesterGpa } from "@/lib/gpa";
import { requiredFinal } from "@/lib/finalGrade";

function field(label: string, value: string, update: (s: string) => void, max = 100, min = 0) {
  return <label className="block flex-1 text-sm font-medium">{label}
    <input className="mt-1 block w-full rounded-xl border border-purple-200 bg-white p-3 text-base"
      type="number" min={min} max={max} step="any" value={value} onChange={e => update(e.target.value)} />
  </label>;
}

function Result({ children }: { children: React.ReactNode }) {
  return <div className="rounded-2xl bg-purple-50 p-5">
    <p aria-live="polite" className="mb-4 text-xl font-bold text-purple-900">{children}</p>
    <Link href="/register" className="block rounded-xl bg-purple-600 p-3 text-center font-semibold text-white">
      Upload your syllabus to track this automatically all semester (Free) →
    </Link>
  </div>;
}

function Final() {
  const [current, setCurrent] = useState("85");
  const [target, setTarget] = useState("90");
  const [weight, setWeight] = useState("30");
  const score = current && target && weight ? requiredFinal(+current, +target, +weight) : null;
  return <>
    {field("Current grade before the final (%)", current, setCurrent)}
    {field("Target course grade (%)", target, setTarget)}
    {field("Final exam weight (%)", weight, setWeight)}
    <Result>{score === null ? "Enter percentages from 0 to 100 and a positive exam weight."
      : score > 100 ? "You need " + score + "% on the final. This requires extra credit."
      : score === 0 ? "You’ll reach your target even with a zero on the final."
      : "You need at least " + score + "% on the final."}</Result>
    <p>Your current grade counts for the portion of the course left after subtracting the exam weight. The minimum exam score rounds up to the next hundredth.</p>
  </>;
}

function Gpa() {
  const [rows, setRows] = useState([{ grade: "95", credits: "3" }, { grade: "85", credits: "3" }]);
  const [prior, setPrior] = useState("");
  const [credits, setCredits] = useState("");
  const valid = rows.every(r => r.grade && +r.grade >= 0 && +r.grade <= 100 && +r.credits > 0 && +r.credits <= 30);
  const sem = semesterGpa(rows.map(r => ({ current_grade: +r.grade, credits: +r.credits, hasGrades: true })));
  const cum = prior && +prior >= 0 && +prior <= 4 && +credits > 0 && +credits <= 400
    ? cumulativeGpa(sem, +prior, +credits) : null;
  return <>
    {rows.map((r, i) => {
      const update = (changes: Partial<typeof r>) => setRows(rows.map((v,j) => i === j ? {...v,...changes} : v));
      return <div key={i} className="flex items-end gap-3">
        {field("Course " + (i+1) + " (%)", r.grade, grade => update({ grade }))}
        {field("Credits", r.credits, credits => update({ credits }), 30)}
        <button className="pb-3 text-purple-700 disabled:opacity-30" disabled={rows.length === 1}
          aria-label={"Remove course " + (i+1)} onClick={() => setRows(rows.filter((_,j) => i !== j))}>Remove</button>
      </div>;
    })}
    <button className="font-semibold text-purple-700" onClick={() => setRows([...rows,{grade:"",credits:"3"}])}>+ Add course</button>
    <div className="flex gap-3">
      {field("Prior GPA (optional)", prior, setPrior, 4)}
      {field("Prior credits", credits, setCredits, 400)}
    </div>
    <Result>{valid ? <>Semester GPA {formatGpa(sem.gpa)}
      {cum !== null ? " · Cumulative GPA " + formatGpa(cum) : prior || credits ? " · Enter both prior GPA (0–4) and prior credits (1–400)." : null}</>
      : "Enter a percentage from 0 to 100 and positive credits up to 30 per course."}</Result>
    <p>We weight each grade by course credits on a 4.0 scale with plus and minus grades. A starts at 93%, A− at 90% and B+ at 87%. Your school’s scale may differ.</p>
  </>;
}

export default function PublicCalculator({ final = false }: { final?: boolean }) {
  return <main className="mx-auto max-w-xl space-y-6 px-5 py-12 text-ink-900">
    <Link className="font-display text-xl font-bold text-purple-700" href="/">Ampliscore</Link>
    <h1 className="font-display text-3xl font-bold">{final ? "Final grade calculator" : "College GPA calculator"}</h1>
    <p>No login needed. Edit the examples below. Calculations stay on this device.</p>
    {final ? <Final /> : <Gpa />}
    <Link className="block text-purple-700 underline" href={final ? "/gpa-calculator" : "/final-grade-calculator"}>
      {final ? "Calculate your semester GPA" : "Plan your final exam score"}
    </Link>
  </main>;
}
