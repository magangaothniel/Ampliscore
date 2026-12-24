"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase";
import { passesEnabled, referralProgress } from "@/lib/planAccess";
import { invalidate } from "@/lib/cache";
import { TERMS, defaultYearFor, yearsForTerm, type Term } from "@/lib/terms";

type Props = {
  userId: string;
  semester: Term;
  year: number;
  slotsLeft: number;
  freeLimit: number;
  referralCode?: string;
  referralCount?: number;
  isPro: boolean;
  onClose: () => void;
  onImported: () => Promise<void>;
};

type Syllabus = {
  course: { name: string; code: string | null; instructor: string | null; term: string | null; credits: number | null };
  categories: { name: string; weight_percent: number; drop_lowest: number }[];
  assignments: { title: string; category: string; due_date: string | null; points_possible: number | null }[];
  grading_scale: { letter: string; min_percent: number }[];
  notes: string[];
};

const types = ["application/pdf", "image/png", "image/jpeg", "image/webp"];
const steps = ["Reading your syllabus", "Identifying grading categories", "Organizing assignments and deadlines"];
const primary = "inline-flex items-center justify-center gap-2 rounded-xl bg-purple-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-purple-700 disabled:opacity-50";
const field = "block w-full min-w-0 rounded-lg border border-purple-200 bg-white px-3 py-2 text-base text-ink-900 focus:outline-purple-600 sm:text-sm";
const heading = "font-display text-base font-semibold text-ink-900";

export function ImportButton({ onClick }: { onClick: () => void }) {
  return <button type="button" onClick={onClick} className={primary}><span aria-hidden="true">✦</span>Import Syllabus</button>;
}

function normalize(name: string) {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

function matchCategory(label: string, categories: { id: string; name: string }[]) {
  const name = normalize(label);
  if (!name) return "";
  const exact = categories.filter(c => normalize(c.name) === name);
  if (exact.length) return exact.length === 1 ? exact[0].id : "";
  // Only suggest a unique match, leaving ambiguous labels for the student.
  const words = (s: string) => normalize(s).replace(/\bquizzes\b/g, "quiz").replace(/s\b/g, "").split(/[^a-z0-9]+/).filter(w => w.length >= 3);
  const tokens = words(name);
  const matches = categories.filter(c => words(c.name).some(w => tokens.includes(w)));
  return matches.length === 1 ? matches[0].id : "";
}

function makeDraft(data: Syllabus, semester: Term, year: number) {
  const term = data.course.term ?? "";
  const season = TERMS.find(t => term.toLowerCase().includes(t.toLowerCase())) ?? semester;
  const parsedYear = Number(term.match(/\b20\d{2}\b/)?.[0]);
  const years = yearsForTerm(season);
  const categories = data.categories.map(c => ({
    id: crypto.randomUUID(), name: c.name, weight: String(c.weight_percent),
  }));
  return {
    name: data.course.name, code: data.course.code ?? "", professor: data.course.instructor ?? "",
    credits: String(data.course.credits ?? 3), semester: season,
    year: years.includes(parsedYear) ? parsedYear : season === semester ? year : defaultYearFor(season),
    categories,
    assignments: data.assignments.map(a => ({
      include: true, title: a.title, category: matchCategory(a.category, categories),
      original: a.category, date: a.due_date ?? "", points: String(a.points_possible ?? 100),
    })),
    policies: [
      ...data.notes,
      ...data.categories.filter(c => c.drop_lowest > 0).map(c => c.name + " · Drop lowest " + c.drop_lowest),
      data.grading_scale.map(g => g.letter + " ≥ " + g.min_percent + "%").join(" · "),
    ].filter(Boolean),
  };
}

type Draft = ReturnType<typeof makeDraft>;

async function saveCourse(draft: Draft, userId: string, freeLimit: number) {
  const db = createClient();
  const { data: { user } } = await db.auth.getUser();
  if (user?.id !== userId) return { error: "Sign in again to save this course." };
  const [profile, courses] = await Promise.all([
    db.from("profiles").select("is_pro").eq("id", userId).single(),
    db.from("courses").select("id", { count: "exact", head: true }).eq("user_id", userId),
  ]);
  if (profile.error || courses.count === null) return { error: "Couldn’t verify course slots. Try again." };
  if (!profile.data.is_pro && courses.count >= freeLimit) return { full: true };

  // Allocate IDs before writing so edits and database return order cannot change links.
  const id = crypto.randomUUID();
  const categories = draft.categories.map(c => ({
    id: c.id, course_id: id, name: c.name.trim(), weight: Number(c.weight),
  }));
  const assignments = draft.assignments.filter(a => a.include).map(a => ({
    user_id: userId, course_id: id, category_id: a.category, name: a.title.trim(),
    grade: null, completed: false, max_grade: Number(a.points),
    due_date: a.date ? new Date(a.date + "T23:59:00").toISOString() : null,
  }));
  const course = await db.from("courses").insert({
    id, user_id: userId, name: draft.name.trim(), code: draft.code.trim(), professor: draft.professor.trim(),
    semester: draft.semester, year: draft.year, credits: Number(draft.credits), current_grade: 0,
  });
  if (course.error && course.status !== 0) return { error: "Couldn’t save your course. Check your entries and retry." };
  try {
    if (course.error) throw course.error;
    await db.from("grade_categories").insert(categories).throwOnError();
    if (assignments.length) await db.from("assignments").insert(assignments).throwOnError();
    return { id };
  } catch {
    // Deleting this import's parent cascades to any rows already written.
    const cleanup = await db.from("courses").delete().eq("user_id", userId).eq("id", id).select("id");
    if (!cleanup.data?.length) return { uncertain: true };
    return { error: "Import failed. The incomplete course was removed. Your edits are here to retry." };
  }
}

export default function SyllabusImport(props: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [processing, setProcessing] = useState(false);
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [courseId, setCourseId] = useState("");
  const [error, setError] = useState("");
  const [retryFile, setRetryFile] = useState<File | null>(null);
  const [quotaUsed, setQuotaUsed] = useState(false);
  const [full, setFull] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => {
      request.current?.abort();
      modal.close();
    };
  }, []);

  useEffect(() => {
    if (!processing) return;
    const timer = setInterval(() => setStep(s => Math.min(s + 1, steps.length - 1)), 3500);
    return () => clearInterval(timer);
  }, [processing]);

  async function parse(file: File) {
    if (request.current) return;
    setRetryFile(null);
    if (!types.includes(file.type)) return setError("Choose a PDF, PNG, JPEG or WebP file.");
    if (!file.size || file.size > 15 * 1024 * 1024) return setError("Choose a nonempty file up to 15 MB.");
    const url = process.env.NEXT_PUBLIC_AZURE_API_URL?.replace(/\/$/, "");
    if (!url) return setError("Syllabus import isn’t configured yet.");
    const controller = new AbortController();
    request.current = controller;
    setProcessing(true);
    setStep(0);
    setError("");
    const timeout = setTimeout(() => controller.abort(), 120000);
    try {
      const { data: { session } } = await createClient().auth.getSession();
      if (!session || session.user.id !== props.userId) return setError("Sign in again to import a syllabus.");
      const body = new FormData();
      body.append("file", file);
      const response = await fetch(url + "/v1/syllabus/parse", {
        method: "POST", body, signal: controller.signal,
        headers: { Authorization: "Bearer " + session.access_token },
      });
      if (response.status === 401) return setError("Your session expired. Sign in again.");
      if (response.status === 402) return setQuotaUsed(true);
      if (response.status === 409 || response.status >= 500) {
        setRetryFile(file);
        return setError(response.status === 409
          ? "A scan is already underway. Try again in a few minutes."
          : "Couldn’t process this syllabus. Try again or choose another file.");
      }
      if (response.status === 422) return setError("No readable text found. Try a clearer copy.");
      if (!response.ok) return setError("Couldn’t process this syllabus. Try again or choose another file.");
      const result = await response.json();
      if (!result.ok || !result.syllabus) return setError("No syllabus found. Try a different file.");
      setDraft(makeDraft(result.syllabus, props.semester, props.year));
    } catch {
      if (!controller.signal.aborted) setRetryFile(file);
      setError(controller.signal.aborted ? "Parsing timed out. Try a smaller file." : "Couldn’t read the syllabus. Check your connection and retry.");
    } finally {
      clearTimeout(timeout);
      request.current = null;
      setProcessing(false);
    }
  }

  async function save() {
    if (!draft || saving || uncertain) return;
    setFull(false);
    setSaving(true);
    setError("");
    try {
      const result = await saveCourse(draft, props.userId, props.freeLimit);
      if (result.error) return setError(result.error);
      if (result.full) return setFull(true);
      if (result.id) setCourseId(result.id);
      else setUncertain(true);
      for (const key of ["courses", "categories", "assignments"]) invalidate(key);
      void props.onImported().catch(() => setError("Refresh My courses to see the latest changes."));
    } catch {
      setError("Couldn’t complete the import. Check your courses before retrying.");
    } finally {
      setSaving(false);
    }
  }

  const referral = props.referralCode ? (typeof window === "undefined" ? "" : window.location.origin) + "/register?ref=" + encodeURIComponent(props.referralCode) : "";
  const count = draft?.assignments.filter(a => a.include).length ?? 0;
  return (
    <dialog ref={dialog} aria-labelledby="syllabus-heading" onCancel={e => { e.preventDefault(); if (!saving) props.onClose(); }}
      className="m-auto max-h-[90dvh] w-[min(95vw,42rem)] rounded-2xl bg-white text-sm text-ink-700 shadow-xl backdrop:bg-black/50">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-purple-100 bg-white px-5 py-4">
        <h2 id="syllabus-heading" className="font-display text-lg font-bold text-ink-900">
          {courseId ? "Course imported" : draft ? "Review syllabus" : "Import Syllabus"}
        </h2>
        <button type="button" aria-label="Close import" disabled={saving} onClick={props.onClose}><span className="px-2 text-xl">×</span></button>
      </header>
      <div className="p-5">
        {passesEnabled && !props.isPro && props.slotsLeft > 0 && !draft && !quotaUsed && <p className="mb-3">Your free scan is used when processing succeeds, even if you close this window or don’t save the course.</p>}
        {courseId && draft ? (
          <div className="space-y-4 text-center">
            <div className="mx-auto size-11 rounded-full bg-emerald-100 p-2 text-xl text-emerald-700">✓</div>
            <h3 className={heading}>{draft.name} is ready!</h3>
            <p>Grading categories · {draft.categories.length} &nbsp; Assignments · {count}</p>
            <Link className={primary} href={"/courses/" + courseId}>View course</Link>
            <div className="rounded-xl bg-purple-50 p-4">
              <p className="mb-2 font-semibold text-purple-900">{referralProgress(props.referralCount).message}</p>
              {referral ? <button className="font-semibold text-purple-700" onClick={async () => {
                try {
                  await navigator.clipboard.writeText(referral);
                  setCopied(true);
                } catch { setError("Copy your invite link manually — " + referral); }
              }}>{copied ? "Invite link copied!" : "Copy invite link"}</button> : <Link href="/profile">Get your invite link →</Link>}
            </div>
          </div>
        ) : uncertain ? (
          <p role="alert">We couldn’t confirm the save or remove the incomplete course. Check My courses before importing again.</p>
        ) : quotaUsed ? (
          <div className="space-y-3"><p>You’ve used your free syllabus scan. You can still add courses manually.</p>
            <Link href="/upgrade" className={primary}>Upgrade to Pro</Link></div>
        ) : draft ? (
          <>
            {(full || props.slotsLeft <= 0) && (
              <div className="mb-4 space-y-2 rounded-xl bg-purple-50 p-4" role="alert">
                <p>All {props.freeLimit} free course slots are in use. Keep this window open to save your edits. Free a slot or upgrade in another tab, then select Import course again.</p>
                <Link href="/upgrade" target="_blank" rel="noopener noreferrer" className={primary}>Upgrade to Pro (new tab)</Link>
              </div>
            )}
            <Review draft={draft} update={setDraft} saving={saving} save={save} error={error} />
          </>
        ) : props.slotsLeft <= 0 ? (
          <div className="space-y-3 rounded-xl bg-purple-50 p-5">
            <h3 className={heading}>All {props.freeLimit} free course slots are in use</h3>
            <Link href="/upgrade" className={primary}>Upgrade to Pro</Link>
          </div>
        ) : processing ? (
          <div role="status" className="space-y-4 py-6">
            <p className={heading}>Azure AI is reading your file</p>
            {steps.map((label, i) => <div key={label} className={`flex items-center gap-3 transition-opacity duration-500 ${i > step ? "opacity-40" : "text-purple-700"}`}>
              {i === step ? <span className="size-4 rounded-full border-2 border-purple-200 border-t-purple-700 motion-safe:animate-spin" /> : i < step ? <span>✓</span> : <span className="w-[18px]">{i + 1}</span>}
              {label}
            </div>)}
            <button className="text-ink-600 underline" onClick={props.onClose}>Cancel</button>
          </div>
        ) : (
          <>
            <input hidden ref={fileInput} type="file" accept={types.join(",")} onChange={e => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void parse(file);
            }} />
            <button onClick={() => fileInput.current?.click()} onDragOver={e => e.preventDefault()}
              onDrop={e => {
                e.preventDefault();
                setRetryFile(null);
                if (e.dataTransfer.files.length !== 1) return setError("Drop one syllabus at a time.");
                void parse(e.dataTransfer.files[0]);
              }}
              className="flex w-full flex-col items-center gap-3 rounded-xl border-2 border-dashed border-purple-300 bg-purple-50 px-3 py-10 hover:bg-purple-100">
              <svg aria-hidden="true" className="size-9 text-purple-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 16V3m-5 5 5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" />
              </svg>
              <span className={heading}>Drop your syllabus here or choose a file</span>
              <span>PDF, PNG, JPEG or WebP · Up to 15 MB</span>
            </button>
            <p className="mt-3 text-xs text-ink-600">Choosing a file starts the upload. Azure stores it privately and uses AI to read it.
              The file may remain stored even if you cancel or the scan fails.{" "}
              <Link href="/privacy" target="_blank" rel="noopener noreferrer" className="underline">Privacy policy</Link>
            </p>
          </>
        )}
        {error && (!draft || courseId) && <p role="alert" className="mt-3 break-words text-red-700">{error}</p>}
        {retryFile && !processing && (
          <button type="button" className={primary + " mt-3 max-w-full"} onClick={() => void parse(retryFile)}>
            <span className="truncate">Retry upload · {retryFile.name}</span>
          </button>
        )}
      </div>
    </dialog>
  );
}

type ReviewProps = {
  draft: Draft;
  update: (draft: Draft) => void;
  saving: boolean;
  save: () => Promise<void>;
  error: string;
};

function Review({ draft, update, saving, save, error }: ReviewProps) {
  const { categories, assignments } = draft;
  const total = Number(categories.reduce((sum, c) => sum + Number(c.weight), 0).toFixed(6));
  const duplicate = new Set(categories.map(c => normalize(c.name))).size !== categories.length;
  const missing = assignments.some(a => a.include && !categories.some(c => c.id === a.category));
  const warning = total !== 100 ? "Adjust weights to total 100%."
    : duplicate ? "Give each category a unique name."
    : missing ? "Choose a category for each selected assignment." : "";
  const change = (values: Partial<Draft>) => update({ ...draft, ...values });
  function editCategory(index: number, values: Partial<Draft["categories"][number]>) {
    change({ categories: categories.map((c, i) => i === index ? { ...c, ...values } : c) });
  }
  function editAssignment(index: number, values: Partial<Draft["assignments"][number]>) {
    change({ assignments: assignments.map((a, i) => i === index ? { ...a, ...values } : a) });
  }

  return (
    <form onSubmit={e => { e.preventDefault(); if (!warning) void save(); }}>
      <fieldset disabled={saving} className="min-w-0 space-y-6">
        <section>
          <h3 className={heading}>Course details</h3>
          <p className="mb-3 text-xs text-ink-600">Check the extracted details, especially the term, weights and dates.</p>
          <div className="grid grid-cols-2 gap-3">
            <label className="col-span-2">Course name
              <input required pattern=".*\S.*" className={field} value={draft.name} onChange={e => change({ name: e.target.value })} />
            </label>
            <label>Code<input className={field} value={draft.code} onChange={e => change({ code: e.target.value })} /></label>
            <label>Credits<input className={field} type="number" min="0" required value={draft.credits} onChange={e => change({ credits: e.target.value })} /></label>
            <label className="col-span-2">Instructor<input className={field} value={draft.professor} onChange={e => change({ professor: e.target.value })} /></label>
            <label>Semester
              <select className={field} value={draft.semester} onChange={e => {
                const semester = e.target.value as Term;
                change({ semester, year: yearsForTerm(semester).includes(draft.year) ? draft.year : defaultYearFor(semester) });
              }}>{TERMS.map(t => <option key={t}>{t}</option>)}</select>
            </label>
            <label>Year
              <select className={field} value={draft.year} onChange={e => change({ year: Number(e.target.value) })}>
                {yearsForTerm(draft.semester).map(y => <option key={y}>{y}</option>)}
              </select>
            </label>
          </div>
        </section>

        <section className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className={heading}>Grading categories</h3>
            <span aria-live="polite" className={`rounded-full px-3 py-1 font-semibold ${total === 100 ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>{total}% of 100%</span>
          </div>
          {categories.map((c, i) => (
            <div key={c.id} className="flex items-center gap-2">
              <input aria-label={"Category " + (i + 1)} className={field} required pattern=".*\S.*" placeholder="Category name" value={c.name} onChange={e => editCategory(i, { name: e.target.value })} />
              <div className="w-20 shrink-0">
                <input aria-label={"Weight percent for " + c.name} className={field} type="number" required min="0" max="100" step="any" value={c.weight} onChange={e => editCategory(i, { weight: e.target.value })} />
              </div>%
              <button type="button" className="p-2 hover:text-red-700" aria-label={"Remove " + c.name} onClick={() => change({
                categories: categories.filter(row => row.id !== c.id),
                assignments: assignments.map(a => a.category === c.id ? { ...a, category: "" } : a),
              })}><span className="text-xl">×</span></button>
            </div>
          ))}
          <button type="button" className="font-semibold text-purple-700" onClick={() => change({
            categories: [...categories, { id: crypto.randomUUID(), name: "", weight: "" }],
          })}>+ Add category</button>
        </section>

        <section className="space-y-3">
          <h3 className={heading}>Assignments · {assignments.filter(a => a.include).length} of {assignments.length} selected</h3>
          {!assignments.length && <p>No assignments found. You can add them after import.</p>}
          {assignments.map((a, i) => (
            <div key={i} className="space-y-2 rounded-xl bg-purple-50 p-3">
              <div className="flex items-center gap-3">
                <input type="checkbox" className="size-5 accent-purple-600" aria-label={"Include " + a.title} checked={a.include} onChange={e => editAssignment(i, { include: e.target.checked })} />
                <input disabled={!a.include} className={field} required pattern=".*\S.*" aria-label={"Assignment " + (i + 1)} value={a.title} onChange={e => editAssignment(i, { title: e.target.value })} />
              </div>
              {a.include && <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_10rem_6rem]">
                <label className="col-span-2 min-w-0 sm:col-span-1">Category
                  <select required className={field} value={a.category} onChange={e => editAssignment(i, { category: e.target.value })}>
                    <option value="">Choose category {a.original && "· " + a.original}</option>
                    {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </label>
                <label className="min-w-0">Due date<input className={field} type="date" value={a.date} onChange={e => editAssignment(i, { date: e.target.value })} /></label>
                <label>Points<input className={field} required type="number" min="0.01" step="any" value={a.points} onChange={e => editAssignment(i, { points: e.target.value })} /></label>
              </div>}
            </div>
          ))}
        </section>

        {!!draft.policies.length && <details className="rounded-xl border border-purple-100 p-3">
          <summary className="cursor-pointer font-semibold">Syllabus policies · Review only</summary>
          <ul className="mt-2 list-disc space-y-1 pl-4">{draft.policies.map((note, i) => <li key={i}>{note}</li>)}</ul>
        </details>}
        <div className="sticky bottom-0 space-y-2 border-t border-purple-100 bg-white py-3">
          {warning && <p className="text-amber-800">{warning}</p>}
          {error && <p role="alert" className="text-red-700">{error}</p>}
          <button className={primary + " w-full"} disabled={!!warning || saving}>{saving ? "Saving…" : "Import course"}</button>
        </div>
      </fieldset>
    </form>
  );
}
