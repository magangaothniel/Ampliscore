"use client";
import { planAccess } from "@/lib/planAccess";
import ShareSetup from "@/components/ShareSetup";
import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { invalidate } from "@/lib/cache";
import { getLetterGrade, getGradeColor } from "@/lib/utils";
import AIGradePredictor from "@/components/AIGradePredictor";
import { persistCourseGrade } from "@/lib/achievements";
import { categoryGrade, courseGrade, type GradeAssignment, type GradeCategory } from "@/lib/gpa";
import { formatTerm } from "@/lib/terms";

type Course = {
  id: string;
  name: string;
  color: string;
  code: string | null;
  professor: string | null;
  semester: string | null;
  year: number | null;
};
type Category = GradeCategory & { name: string };
type Assignment = GradeAssignment & { id: string; name: string; due_date: string | null; is_exam: boolean };

export default function CourseDetailPage() {
  // useParams gives string | string[] | undefined. Every use here is a single
  // dynamic segment, so narrow once rather than coercing at each call site.
  const params = useParams();
  const id = Array.isArray(params.id) ? params.id[0] : (params.id ?? "");
  const router = useRouter();
  const [course, setCourse] = useState<Course | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState("");
  const [access, setAccess] = useState(planAccess(null));
  const [scoringId, setScoringId] = useState<string | null>(null);
  const [scoreError, setScoreError] = useState("");
  const [categoryError, setCategoryError] = useState("");
  const [categoryDraftId, setCategoryDraftId] = useState<string | null>(null);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [assignmentError, setAssignmentError] = useState("");
  const [catForm, setCatForm] = useState({ name: "", weight: "" });
  const [assignForm, setAssignForm] = useState({ name: "", grade: "", max_grade: "100", category_id: "", completed: true, due_date: "", is_exam: false });
  const [saving, setSaving] = useState(false);
  const [editingCat, setEditingCat] = useState<Category | null>(null);
  const [editCatForm, setEditCatForm] = useState({ name: "", weight: "" });

  const [optimisticError, setOptimisticError] = useState("");

  const fetchAll = useCallback(async () => {
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { router.push("/login"); return; }
    const { data: profileData } = await supabase.from("profiles").select("is_pro,is_beta").eq("id", user.id).single();
    const { data: courseData } = await supabase.from("courses").select("*").eq("id", id).single();
    const { data: catData } = await supabase.from("grade_categories").select("*").eq("course_id", id);
    const { data: assignData } = await supabase.from("assignments").select("*").eq("course_id", id).order("created_at", { ascending: false });
    return { userId: user.id, profileData, courseData, catData, assignData };
  }, [id, router]);

  const applyCourse = useCallback((result: Awaited<ReturnType<typeof fetchAll>>) => {
    if (!result) return;
    setUserId(result.userId);
    setAccess(planAccess(result.profileData));
    setCourse(result.courseData);
    setCategories(result.catData || []);
    setAssignments(result.assignData || []);
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    void fetchAll().then(result => { if (active) applyCourse(result); });
    return () => { active = false; };
  }, [fetchAll, applyCourse]);

  const [averagePending, setAveragePending] = useState(false);

  // Re-read saved rows so an average retry never replays an assignment write.
  const recalcAndPersist = async () => {
    try {
      const supabase = createClient();
      const [catsRes, rowsRes] = await Promise.all([
        supabase.from("grade_categories").select("*").eq("course_id", id),
        supabase.from("assignments").select("*").eq("course_id", id),
      ]);
      if (!catsRes.data || !rowsRes.data) {
        setAveragePending(true);
        return;
      }
      const synced = await persistCourseGrade(supabase, id, courseGrade(catsRes.data, rowsRes.data));
      setAveragePending(!synced);
    } catch {
      setAveragePending(true);
    } finally {
      invalidate("courses");
      invalidate("categories");
      invalidate("assignments");
    }
  };

  const retryAverage = async () => {
    setSaving(true);
    try {
      await recalcAndPersist();
    } finally {
      setSaving(false);
    }
  };

  const startCategory = () => {
    setCategoryDraftId(crypto.randomUUID());
    setCategoryError("");
    setCatForm({ name: "", weight: "" });
  };

  const saveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || (!editingCat && !categoryDraftId)) return;
    const form = editingCat ? editCatForm : catForm;
    if (!form.name.trim()) return setCategoryError("Enter a category name.");
    setSaving(true);
    setCategoryError("");
    try {
      const table = createClient().from("grade_categories");
      const values = { name: form.name.trim(), weight: Number(form.weight) };
      const query = editingCat
        ? table.update(values).eq("id", editingCat.id).eq("course_id", id)
        : table.upsert({ ...values, id: categoryDraftId, course_id: id }, { onConflict: "id" });
      const { error } = await query.select("id").single();
      if (error) throw error;
    } catch {
      setCategoryError("Couldn’t confirm the category save. Check your connection and retry here.");
      setSaving(false);
      return;
    }
    if (editingCat) setEditingCat(null);
    else setCategoryDraftId(null);
    try {
      await recalcAndPersist();
      applyCourse(await fetchAll());
    } catch {
      setOptimisticError("Category saved. Refresh the course to see the updated average.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCategory = async (catId: string) => {
    if (!confirm("Delete this category? All grades in it will also be deleted.")) return;
    const supabase = createClient();
    await supabase.from("assignments").delete().eq("category_id", catId);
    await supabase.from("grade_categories").delete().eq("id", catId);
    await recalcAndPersist();
    applyCourse(await fetchAll());
  };

  const startAssignment = () => {
    // One ID per draft, even if the server committed a write before we lost the response.
    setDraftId(crypto.randomUUID());
    setAssignForm({ name: "", grade: "", max_grade: "100", category_id: "", completed: true, due_date: "", is_exam: false });
    setAssignmentError("");
  };

  const handleAddAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !draftId) return;
    // A blank score means the work has not been graded yet. Those rows are
    // stored with completed:false, which every grade calculation already skips.
    const isUpcoming = assignForm.grade.trim() === "";
    const gradeVal = isUpcoming ? 0 : parseFloat(assignForm.grade);
    const maxVal = parseFloat(assignForm.max_grade) || 100;

    if (isUpcoming && !assignForm.due_date) {
      setAssignmentError("Add a score, or a due date if it is not graded yet.");
      return;
    }
    if (!isUpcoming && !Number.isFinite(gradeVal)) {
      setAssignmentError("That score does not look like a number.");
      return;
    }

    const dueIso = assignForm.due_date
      ? new Date(`${assignForm.due_date}T23:59:00`).toISOString()
      : null;

    setSaving(true);
    setAssignmentError("");
    setOptimisticError("");
    const supabase = createClient();
    try {
      const { data, error } = await supabase.from("assignments").upsert({
        id: draftId,
        course_id: id,
        user_id: userId,
        category_id: assignForm.category_id,
        name: assignForm.name,
        grade: gradeVal,
        max_grade: maxVal,
        completed: !isUpcoming,
        due_date: dueIso,
        is_exam: assignForm.is_exam,
      }, { onConflict: "id" }).select().single();
      if (error || !data) throw error;
      setAssignments(rows => [data, ...rows.filter(row => row.id !== draftId)]);
      setDraftId(null);
      await recalcAndPersist();
    } catch {
      setAssignmentError("Couldn’t confirm the save. Check your connection and retry here to avoid a duplicate.");
    } finally {
      setSaving(false);
    }
  };

  const recordScore = async (event: React.FormEvent<HTMLFormElement>, assignmentId: string) => {
    event.preventDefault();
    if (saving) return;
    const form = new FormData(event.currentTarget);
    const grade = Number(form.get("score"));
    const max_grade = Number(form.get("points"));
    if (!Number.isFinite(grade) || grade < 0 || !Number.isFinite(max_grade) || max_grade <= 0) {
      setScoreError("Check the score and points possible.");
      return;
    }
    setSaving(true);
    setScoreError("");
    setOptimisticError("");
    const supabase = createClient();
    try {
      const { data } = await supabase.from("assignments")
        .update({ grade, max_grade, completed: true })
        .eq("id", assignmentId).eq("user_id", userId).eq("course_id", id).eq("completed", false)
        .select().single();

      // A lost response can leave a completed row that the guarded update
      // will no longer match. Check that row without replaying the write.
      const saved = data ?? (await supabase.from("assignments").select("*")
        .eq("id", assignmentId).eq("user_id", userId).eq("course_id", id).single()).data;
      if (!saved?.completed) {
        setScoreError("Couldn’t confirm the score. Check your connection and try again.");
        return;
      }
      if (saved.grade !== grade || saved.max_grade !== max_grade) {
        setOptimisticError("This assignment already has a different score. The saved score is shown below.");
      }
      setAssignments(rows => rows.map(row => row.id === assignmentId ? saved : row));
      setScoringId(null);
      invalidate("assignments");
      invalidate("courses");
      await recalcAndPersist();
    } catch {
      setScoreError("Couldn’t confirm the score. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAssignment = async (assignId: string) => {
    const supabase = createClient();
    const previous = assignments;
    setAssignments(assignments.filter((a) => a.id !== assignId));
    setOptimisticError("");

    const { error } = await supabase.from("assignments").delete().eq("id", assignId);
    if (error) {
      setAssignments(previous);
      setOptimisticError("Could not delete that. Please try again.");
      return;
    }
    invalidate("assignments");
    invalidate("courses");

    await recalcAndPersist();
  };

  const currentGrade = courseGrade(categories, assignments);
  const hasAnyGrades = assignments.filter(a => a.completed).length > 0;
  const totalWeight = categories.reduce((sum, c) => sum + c.weight, 0);

  if (loading) return (
    <div className="min-h-screen bg-brand-50 flex items-center justify-center">
      <div className="text-brand-600 font-medium">Loading...</div>
    </div>
  );

  if (!course) return (
    <div className="min-h-screen bg-brand-50 flex items-center justify-center">
      <div className="text-bad">Course not found</div>
    </div>
  );

  return (
    <main className="min-h-screen bg-brand-50">

      <div className="max-w-5xl mx-auto px-6 py-8">
        <Link
          href="/courses"
          className="inline-flex items-center gap-1.5 text-sm text-ink-600 hover:text-ink-900 mb-5 transition-colors"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M10 12L6 8l4-4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Back to courses
        </Link>
        {optimisticError && (
          <div role="alert" className="mb-4 bg-white border border-ink-200 text-bad text-sm px-4 py-3 rounded-lg">
            {optimisticError}
          </div>
        )}
        {averagePending && (
          <div role="alert" className="mb-4 rounded-lg border border-ink-200 bg-white px-4 py-3 text-sm">
            Your changes are saved. We couldn’t confirm the course average.{" "}
            <button disabled={saving} onClick={retryAverage} className="font-medium text-brand-600 underline">
              Retry average
            </button>
          </div>
        )}
        {/* Course Header */}
        <div className="bg-white rounded-xl border border-ink-200 shadow-card p-6 mb-6">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              <div className="w-4 h-4 rounded-full" style={{ background: course.color }} />
              <div>
                <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900">{course.name}</h1>
                <p className="text-sm text-ink-400">
                  {[course.code?.trim(), course.professor?.trim(), formatTerm(course.semester, course.year)].filter(Boolean).join(" · ")}
                </p>
              </div>
            </div>
            <div className="text-right">
              <div className={`text-4xl font-medium ${hasAnyGrades ? getGradeColor(currentGrade) : "text-ink-400"}`}>
                {hasAnyGrades ? `${currentGrade}%` : "N/A"}
              </div>
              <div className="text-sm text-ink-400">{hasAnyGrades ? getLetterGrade(currentGrade) : "No grades yet"}</div>
            </div>
          </div>
          <ShareSetup id={course.id} />
          <div className="mt-4 w-full bg-brand-50 rounded-full h-3">
            <div
              className="h-3 rounded-full transition-all"
              style={{
                width: hasAnyGrades ? `${currentGrade}%` : "0%",
                background: currentGrade >= 70 ? "#10B981" : currentGrade >= 60 ? "#F59E0B" : "#EF4444"
              }}
            />
          </div>
          {totalWeight !== 100 && totalWeight > 0 && (
            <p className="text-xs text-warn mt-2">⚠️ Grade weights add up to {totalWeight}% (should be 100%)</p>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Categories */}
          <div className="bg-white rounded-xl border border-ink-200 shadow-card overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-ink-100">
              <h2 className="font-medium text-ink-900">Grade categories</h2>
              <button disabled={saving} onClick={startCategory} className="text-sm text-brand-600 hover:underline">+ Add</button>
            </div>
            {categories.length === 0 ? (
              <div className="py-10 text-center">
                <p className="text-sm text-ink-400 mb-3">No categories yet</p>
                <button disabled={saving} onClick={startCategory} className="text-sm text-brand-600 hover:underline">Add a category</button>
              </div>
            ) : (
              <div className="divide-y divide-ink-100">
                {categories.map(cat => {
                  const catAssignments = assignments.filter(a => a.category_id === cat.id && a.completed);
                  const avg = categoryGrade(catAssignments);
                  return (
                    <div key={cat.id} className="flex items-center justify-between px-5 py-3">
                      <div>
                        <div className="text-sm font-medium text-ink-900">{cat.name}</div>
                        <div className="text-xs text-ink-400">{cat.weight}% of grade</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="text-right">
                          {avg !== null ? (
                            <div className={`text-sm font-medium ${getGradeColor(avg)}`}>{Math.round(avg * 10) / 10}%</div>
                          ) : (
                            <div className="text-xs text-ink-400">No grades</div>
                          )}
                        </div>
                        <button
                          onClick={() => { setCategoryError(""); setEditingCat(cat); setEditCatForm({ name: cat.name, weight: String(cat.weight) }); }}
                          className="text-xs font-medium text-brand-600 hover:underline px-1.5 py-0.5 rounded"
                        >Edit</button>
                        <button
                          onClick={() => handleDeleteCategory(cat.id)}
                          className="text-ink-400 hover:text-bad transition-colors"
                        >×</button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Card: upcoming work. Its own box, because nothing here has a grade
              yet and filing it under "Grades" reads as a pile of zeros. */}
          {assignments.filter((a) => !a.completed).length > 0 && (
            <div className="bg-white rounded-xl border border-ink-200 shadow-card overflow-hidden mb-5">
              <div className="flex items-center justify-between px-5 py-4 border-b border-ink-100">
                <h2 className="font-medium text-ink-900">Upcoming work</h2>
                <button
                  onClick={startAssignment}
                  disabled={saving || categories.length === 0}
                  className="text-sm text-brand-600 hover:underline disabled:text-ink-400 disabled:cursor-not-allowed"
                >
                  + Add assignment
                </button>
              </div>
              <p className="px-5 pt-3 text-xs text-ink-400">
                Record a score to count it toward your grade. Dated work also appears on your calendar.
              </p>
              <div className="divide-y divide-ink-100 max-h-64 overflow-y-auto">
                {assignments
                  .filter((a) => !a.completed)
                  .sort((x, y) => new Date(x.due_date || 0).getTime() - new Date(y.due_date || 0).getTime())
                  .map((a) => {
                    const cat = categories.find((c) => c.id === a.category_id);
                    const due = a.due_date ? new Date(a.due_date) : null;
                    return (
                      <div key={a.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium text-ink-900">{a.name}{a.is_exam && " · Exam"}</div>
                          <div className="text-xs text-ink-600">
                            {cat?.name || "Uncategorised"}
                            {due && " · due " + due.toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                          </div>
                        </div>
                        {scoringId === a.id ? (
                          <form className="grid w-full grid-cols-2 gap-2 text-sm" onSubmit={e => recordScore(e, a.id)}>
                            <label>Score
                              <input disabled={saving} name="score" type="number" min="0" step="any" required autoFocus className="block w-full rounded-lg border border-ink-200 p-2" />
                            </label>
                            <label>Out of
                              <input disabled={saving} name="points" type="number" min="0.01" step="any" required defaultValue={a.max_grade ?? 100} className="block w-full rounded-lg border border-ink-200 p-2" />
                            </label>
                            {scoreError && <p role="alert" className="col-span-2 text-bad">{scoreError}</p>}
                            <button type="button" disabled={saving} onClick={() => setScoringId(null)}>Cancel</button>
                            <button disabled={saving} className="rounded-lg bg-brand-600 p-2 text-white">{saving ? "Saving…" : "Save score"}</button>
                          </form>
                        ) : (
                          <>
                            <button disabled={saving} onClick={() => { setScoringId(a.id); setScoreError(""); }}
                              className="rounded-lg bg-brand-50 px-3 py-2 text-sm font-medium text-brand-700">Add score</button>
                            <button aria-label={"Delete " + a.name} disabled={saving} onClick={() => handleDeleteAssignment(a.id)}
                              className="p-1 text-ink-400 hover:text-bad">×</button>
                          </>
                        )}
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {/* Grades */}
          <div className="bg-white rounded-xl border border-ink-200 shadow-card overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-ink-100">
              <h2 className="font-medium text-ink-900">Grades</h2>
              <button
                onClick={startAssignment}
                disabled={saving || categories.length === 0}
                className="text-sm text-brand-600 hover:underline disabled:text-ink-400 disabled:cursor-not-allowed"
              >
                + Add
              </button>
            </div>
            {assignments.filter((a) => a.completed).length === 0 ? (
              <div className="py-10 text-center">
                <p className="text-sm text-ink-400 mb-1">No grades yet</p>
                <p className="text-xs text-ink-400">{!categories.length ? "Add a grading category to begin." : assignments.length ? "Choose Add score on an upcoming assignment." : "Add a graded assignment to see your course average."}</p>
              </div>
            ) : (
              <div className="divide-y divide-ink-100 max-h-80 overflow-y-auto">
                {assignments.filter((a) => a.completed).map((a) => {
                  const pct = Math.round(((a.grade ?? 0) / (a.max_grade || 100)) * 100);
                  const cat = categories.find((c) => c.id === a.category_id);
                  return (
                    <div key={a.id} className="flex items-center justify-between px-5 py-3">
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-ink-900 truncate">{a.name}</div>
                        <div className="text-xs text-ink-400">{cat?.name || "Uncategorised"}</div>
                      </div>
                      <div className="flex items-center gap-3 flex-shrink-0">
                        <div className="text-right">
                          <div className={`text-sm font-medium ${getGradeColor(pct)}`}>{a.grade}/{a.max_grade}</div>
                          <div className="text-xs text-ink-400">{pct}%</div>
                        </div>
                        <button
                          onClick={() => handleDeleteAssignment(a.id)}
                          className="text-ink-400 hover:text-bad transition-colors"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* AI Grade Predictor */}
      <div className="mt-6 px-4 md:px-0 max-w-2xl mx-auto">
        <AIGradePredictor course={course} categories={categories} assignments={assignments} access={access} />
      </div>

            {/* Add Category Modal */}
      {categoryDraftId && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 px-4">
          <div className="bg-white rounded-2xl p-6 w-full max-w-sm">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-lg font-medium text-ink-900">Add category</h2>
              <button disabled={saving} onClick={() => setCategoryDraftId(null)} aria-label="Close category dialog" title="Close category dialog" className="text-ink-400 hover:text-purple-900 text-xl">×</button>
            </div>
            <form onSubmit={saveCategory} className="space-y-4">
              {categoryError && <p role="alert" className="text-sm text-bad">{categoryError}</p>}
              <div>
                <label className="block text-sm font-medium text-ink-900 mb-1.5">Category name</label>
                <input
                  type="text"
                  disabled={saving}
                  value={catForm.name}
                  onChange={(e) => setCatForm({ ...catForm, name: e.target.value })}
                  placeholder="e.g. Homework, Midterm, Final"
                  required
                  className="w-full px-4 h-11 rounded-lg border border-ink-200 text-sm bg-white focus:outline-none focus:border-brand-600 focus:ring-3 focus:ring-brand-100 transition-colors"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-ink-900 mb-1.5">Weight (%)</label>
                <input
                  type="number"
                  disabled={saving}
                  value={catForm.weight}
                  onChange={(e) => setCatForm({ ...catForm, weight: e.target.value })}
                  placeholder="e.g. 30"
                  min="0.01" max="100" step="any" required
                  className="w-full px-4 h-11 rounded-lg border border-ink-200 text-sm bg-white focus:outline-none focus:border-brand-600 focus:ring-3 focus:ring-brand-100 transition-colors"
                />
              </div>
              <p className="text-xs text-ink-400">Current total: {totalWeight}% — remaining: {100 - totalWeight}%</p>
              <div className="flex gap-3 pt-1">
                <button type="button" disabled={saving} onClick={() => setCategoryDraftId(null)} className="flex-1 border border-ink-200 text-ink-900 h-11 rounded-lg text-sm font-medium hover:bg-brand-50">Cancel</button>
                <button type="submit" disabled={saving} className="flex-1 bg-brand-600 text-white h-11 rounded-lg text-sm font-medium hover:bg-brand-700 disabled:opacity-50">
                  {saving ? "Adding..." : "Add"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Assignment Modal */}
      {draftId && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 px-4">
          <div className="bg-white rounded-2xl p-6 w-full max-w-sm max-h-[95dvh] overflow-y-auto">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-lg font-medium text-ink-900">Add a grade</h2>
              <button disabled={saving} onClick={() => setDraftId(null)} aria-label="Close assignment dialog" title="Close assignment dialog" className="text-ink-400 hover:text-purple-900 text-xl">×</button>
            </div>
            <form onSubmit={handleAddAssignment}>
              <fieldset disabled={saving} className="space-y-4 min-w-0">
                <div>
                  <label className="block text-sm font-medium text-ink-900 mb-1.5">Assignment name</label>
                  <input
                    type="text"
                    value={assignForm.name}
                    onChange={(e) => setAssignForm({ ...assignForm, name: e.target.value })}
                    placeholder="e.g. Homework 1, Midterm"
                    required
                    className="w-full px-4 h-11 rounded-lg border border-ink-200 text-sm bg-white focus:outline-none focus:border-brand-600 focus:ring-3 focus:ring-brand-100 transition-colors"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-ink-900 mb-1.5">Category</label>
                  <select
                    value={assignForm.category_id}
                    onChange={(e) => setAssignForm({ ...assignForm, category_id: e.target.value })}
                    required
                    className="w-full px-4 h-11 rounded-lg border border-ink-200 text-sm bg-white focus:outline-none focus:border-brand-600 focus:ring-3 focus:ring-brand-100 transition-colors"
                  >
                    <option value="">Select category</option>
                    {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-sm font-medium text-ink-900 mb-1.5">Score <span className="text-ink-400 font-normal">(optional)</span></label>
                    <input
                      type="number"
                      value={assignForm.grade}
                      onChange={(e) => setAssignForm({ ...assignForm, grade: e.target.value })}
                      placeholder="Blank" step="any"
                      min="0"
                      className="w-full px-4 h-11 rounded-lg border border-ink-200 text-sm bg-white focus:outline-none focus:border-brand-600 focus:ring-3 focus:ring-brand-100 transition-colors"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-ink-900 mb-1.5">Out of</label>
                    <input
                      type="number"
                      value={assignForm.max_grade}
                      onChange={(e) => setAssignForm({ ...assignForm, max_grade: e.target.value })}
                      placeholder="100" step="any"
                      required min="0.01"
                      className="w-full px-4 h-11 rounded-lg border border-ink-200 text-sm bg-white focus:outline-none focus:border-brand-600 focus:ring-3 focus:ring-brand-100 transition-colors"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-ink-900 mb-1.5">Due date <span className="text-ink-400 font-normal">(optional)</span></label>
                  <input
                    type="date"
                    value={assignForm.due_date}
                    onChange={(e) => setAssignForm({ ...assignForm, due_date: e.target.value })}
                    className="w-full px-4 h-11 rounded-lg border border-ink-200 text-sm bg-white focus:outline-none focus:border-brand-600 focus:ring-3 focus:ring-brand-100 transition-colors"
                  />
                  <p className="text-xs text-ink-400 mt-1.5">
                    Add a date and this shows on your calendar with a reminder 24 hours before.
                  </p>
                </div>
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={assignForm.is_exam}
                    onChange={(e) => setAssignForm({ ...assignForm, is_exam: e.target.checked })}
                    className="h-4 w-4 rounded border-ink-200 text-brand-600 focus:ring-brand-100"
                  />
                  <span className="text-sm text-ink-900">This is an exam</span>
                </label>
                {assignmentError && <p role="alert" className="text-sm text-red-700">{assignmentError}</p>}
                <div className="flex gap-3 pt-1">
                  <button type="button" disabled={saving} onClick={() => setDraftId(null)} className="flex-1 border border-ink-200 text-ink-900 h-11 rounded-lg text-sm font-medium hover:bg-brand-50">Cancel</button>
                  <button type="submit" disabled={saving} className="flex-1 bg-brand-600 text-white h-11 rounded-lg text-sm font-medium hover:bg-brand-700 disabled:opacity-50">
                    {saving ? "Saving..." : "Add grade"}
                  </button>
                </div>
              </fieldset>
            </form>
          </div>
        </div>
      )}

      {/* Edit Category Modal */}
      {editingCat && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 px-4">
          <div className="bg-white rounded-2xl p-6 w-full max-w-sm">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-lg font-medium text-ink-900">Edit category</h2>
              <button disabled={saving} onClick={() => setEditingCat(null)} aria-label="Close edit dialog" title="Close edit dialog" className="text-ink-400 hover:text-purple-900 text-xl">×</button>
            </div>
            <form onSubmit={saveCategory} className="space-y-4">
              {categoryError && <p role="alert" className="text-sm text-bad">{categoryError}</p>}
              <div>
                <label className="block text-sm font-medium text-ink-900 mb-1.5">Category name</label>
                <input
                  type="text"
                  value={editCatForm.name}
                  onChange={(e) => setEditCatForm({ ...editCatForm, name: e.target.value })}
                  required
                  className="w-full px-4 h-11 rounded-lg border border-ink-200 text-sm bg-white focus:outline-none focus:border-brand-600 focus:ring-3 focus:ring-brand-100 transition-colors"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-ink-900 mb-1.5">Weight (%)</label>
                <input
                  type="number"
                  value={editCatForm.weight}
                  onChange={(e) => setEditCatForm({ ...editCatForm, weight: e.target.value })}
                  min="0.01" max="100" step="any" required
                  className="w-full px-4 h-11 rounded-lg border border-ink-200 text-sm bg-white focus:outline-none focus:border-brand-600 focus:ring-3 focus:ring-brand-100 transition-colors"
                />
              </div>
              <div className="flex gap-3 pt-1">
                <button type="button" disabled={saving} onClick={() => setEditingCat(null)} className="flex-1 border border-ink-200 text-ink-900 h-11 rounded-lg text-sm font-medium hover:bg-brand-50">Cancel</button>
                <button type="submit" disabled={saving} className="flex-1 bg-brand-600 text-white h-11 rounded-lg text-sm font-medium hover:bg-brand-700 disabled:opacity-50">
                  {saving ? "Saving..." : "Save"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
