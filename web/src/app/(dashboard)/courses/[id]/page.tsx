"use client";
import { planAccess } from "@/lib/planAccess";
import ShareSetup from "@/components/ShareSetup";
import { useState, useEffect } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { invalidate } from "@/lib/cache";
import { getLetterGrade, getGradeColor } from "@/lib/utils";
import AIGradePredictor from "@/components/AIGradePredictor";
import { persistCourseGrade } from "@/lib/achievements";
import { categoryGrade, courseGrade } from "@/lib/gpa";
import { formatTerm } from "@/lib/terms";

export default function CourseDetailPage() {
  // useParams gives string | string[] | undefined. Every use here is a single
  // dynamic segment, so narrow once rather than coercing at each call site.
  const params = useParams();
  const id = Array.isArray(params.id) ? params.id[0] : (params.id ?? "");
  const router = useRouter();
  const [course, setCourse] = useState<any>(null);
  const [categories, setCategories] = useState<any[]>([]);
  const [assignments, setAssignments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState("");
  const [access, setAccess] = useState(planAccess(null));
  const [scoringId, setScoringId] = useState<string | null>(null);
  const [scoreError, setScoreError] = useState("");
  const [categoryError, setCategoryError] = useState("");
  const [showCatModal, setShowCatModal] = useState(false);
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [catForm, setCatForm] = useState({ name: "", weight: "" });
  const [assignForm, setAssignForm] = useState({ name: "", grade: "", max_grade: "100", category_id: "", completed: true, due_date: "", is_exam: false });
  const [saving, setSaving] = useState(false);
  const [editingCat, setEditingCat] = useState<any>(null);
  const [editCatForm, setEditCatForm] = useState({ name: "", weight: "" });

  useEffect(() => { fetchAll(); }, [id]);

  const [optimisticError, setOptimisticError] = useState("");

  const fetchAll = async () => {
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { router.push("/login"); return; }
    setUserId(user.id);
    const { data: profileData } = await supabase.from("profiles").select("is_pro,is_beta").eq("id", user.id).single();
    setAccess(planAccess(profileData));
    const { data: courseData } = await supabase.from("courses").select("*").eq("id", id).single();
    const { data: catData } = await supabase.from("grade_categories").select("*").eq("course_id", id);
    const { data: assignData } = await supabase.from("assignments").select("*").eq("course_id", id).order("created_at", { ascending: false });
    setCourse(courseData);
    setCategories(catData || []);
    setAssignments(assignData || []);
    setLoading(false);
  };

  // Same maths as calculateCourseGrade, but takes the rows explicitly so it
  // can run against a list that has not been committed to state yet.
  const calculateCourseGradeFrom = (rows: any[]) => courseGrade(categories, rows);

  const calculateCourseGrade = () => courseGrade(categories, assignments);

  // Category weights change the course grade, so the stored value has to be
  // rewritten. Reading back from the database rather than using state, which
  // React has not applied yet at this point.
  const recalcAndPersist = async () => {
    const supabase = createClient();
    const [catsRes, rowsRes] = await Promise.all([
      supabase.from("grade_categories").select("*").eq("course_id", id),
      supabase.from("assignments").select("*").eq("course_id", id),
    ]);
    if (catsRes.error || rowsRes.error) {
      setOptimisticError("Your change was saved. Refresh the course to check the updated average.");
    } else {
      await persistCourseGrade(supabase, id, courseGrade(catsRes.data, rowsRes.data));
    }
    invalidate("courses");
    invalidate("categories");
    invalidate("assignments");
  };

  const saveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const form = editingCat ? editCatForm : catForm;
    if (!form.name.trim()) return setCategoryError("Enter a category name.");
    setSaving(true);
    setCategoryError("");
    try {
      const table = createClient().from("grade_categories");
      const values = { name: form.name.trim(), weight: Number(form.weight) };
      const query = editingCat
        ? table.update(values).eq("id", editingCat.id).eq("course_id", id)
        : table.insert({ ...values, course_id: id });
      const { error } = await query.select("id").single();
      if (error) throw error;
    } catch {
      setCategoryError("Couldn’t save the category. Check your connection and try again.");
      setSaving(false);
      return;
    }
    if (editingCat) setEditingCat(null);
    else {
      setCatForm({ name: "", weight: "" });
      setShowCatModal(false);
    }
    try {
      await recalcAndPersist();
      await fetchAll();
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
    fetchAll();
  };

  const handleAddAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = createClient();
    // A blank score means the work has not been graded yet. Those rows are
    // stored with completed:false, which every grade calculation already skips.
    const isUpcoming = assignForm.grade.trim() === "";
    const gradeVal = isUpcoming ? 0 : parseFloat(assignForm.grade);
    const maxVal = parseFloat(assignForm.max_grade) || 100;

    if (isUpcoming && !assignForm.due_date) {
      setOptimisticError("Add a score, or a due date if it is not graded yet.");
      return;
    }
    if (!isUpcoming && Number.isNaN(gradeVal)) {
      setOptimisticError("That score does not look like a number.");
      return;
    }

    const dueIso = assignForm.due_date
      ? new Date(`${assignForm.due_date}T23:59:00`).toISOString()
      : null;

    // Show it straight away. The write is almost always going to succeed, and
    // waiting on the round trip is what makes the app feel slow.
    const tempId = `temp-${Date.now()}`;
    const optimisticRow = {
      id: tempId,
      course_id: id,
      user_id: userId,
      category_id: assignForm.category_id,
      name: assignForm.name,
      grade: gradeVal,
      max_grade: maxVal,
      completed: !isUpcoming,
      due_date: dueIso,
      is_exam: assignForm.is_exam,
      created_at: new Date().toISOString(),
    };
    const previous = assignments;
    setAssignments([optimisticRow, ...assignments]);
    setAssignForm({ name: "", grade: "", max_grade: "100", category_id: "", completed: true, due_date: "", is_exam: false });
    setShowAssignModal(false);
    setOptimisticError("");

    const { data: inserted, error } = await supabase
      .from("assignments")
      .insert({
        course_id: id,
        user_id: userId,
        category_id: optimisticRow.category_id,
        name: optimisticRow.name,
        grade: gradeVal,
        max_grade: maxVal,
        completed: optimisticRow.completed,
        due_date: dueIso,
        is_exam: assignForm.is_exam,
      })
      .select()
      .single();

    if (error) {
      setAssignments(previous);
      setOptimisticError("That grade did not save. Please try again.");
      return;
    }

    // Swap the temporary row for the real one so later edits and deletes
    // target a real database id.
    setAssignments((rows) => rows.map((r) => (r.id === tempId ? inserted : r)));
    invalidate("assignments");
    invalidate("courses");

    const updatedGrade = calculateCourseGradeFrom([inserted, ...previous]);
    await persistCourseGrade(supabase, id, updatedGrade);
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
      const { data, error } = await supabase.from("assignments")
        .update({ grade, max_grade, completed: true })
        .eq("id", assignmentId).eq("user_id", userId).eq("course_id", id).eq("completed", false)
        .select().single();
      if (error || !data) {
        setScoreError("Couldn’t save this score. Check your connection or refresh the course.");
        return;
      }
      setAssignments(rows => rows.map(row => row.id === assignmentId ? data : row));
      setScoringId(null);
      invalidate("assignments");
      invalidate("courses");
      await recalcAndPersist();
    } catch {
      setOptimisticError("Couldn’t confirm the updated grade. Refresh the course to check before retrying.");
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

    const updatedGrade = calculateCourseGradeFrom(previous.filter((a) => a.id !== assignId));
    await persistCourseGrade(supabase, id, updatedGrade);
  };

  const currentGrade = calculateCourseGrade();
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
          <div className="mb-4 bg-white border border-ink-200 text-bad text-sm px-4 py-3 rounded-lg">
            {optimisticError}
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
              <button onClick={() => { setCategoryError(""); setShowCatModal(true); }} className="text-sm text-brand-600 hover:underline">+ Add</button>
            </div>
            {categories.length === 0 ? (
              <div className="py-10 text-center">
                <p className="text-sm text-ink-400 mb-3">No categories yet</p>
                <button onClick={() => { setCategoryError(""); setShowCatModal(true); }} className="text-sm text-brand-600 hover:underline">Add a category</button>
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
          {assignments.filter((a: any) => !a.completed).length > 0 && (
            <div className="bg-white rounded-xl border border-ink-200 shadow-card overflow-hidden mb-5">
              <div className="flex items-center justify-between px-5 py-4 border-b border-ink-100">
                <h2 className="font-medium text-ink-900">Upcoming work</h2>
                <button
                  onClick={() => setShowAssignModal(true)}
                  disabled={categories.length === 0}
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
                  .filter((a: any) => !a.completed)
                  .sort((x: any, y: any) => new Date(x.due_date || 0).getTime() - new Date(y.due_date || 0).getTime())
                  .map((a: any) => {
                    const cat = categories.find((c: any) => c.id === a.category_id);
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
                              <input name="score" type="number" min="0" step="any" required autoFocus className="block w-full rounded-lg border border-ink-200 p-2" />
                            </label>
                            <label>Out of
                              <input name="points" type="number" min="0.01" step="any" required defaultValue={a.max_grade ?? 100} className="block w-full rounded-lg border border-ink-200 p-2" />
                            </label>
                            {scoreError && <p role="alert" className="col-span-2 text-bad">{scoreError}</p>}
                            <button type="button" disabled={saving} onClick={() => setScoringId(null)}>Cancel</button>
                            <button disabled={saving} className="rounded-lg bg-brand-600 p-2 text-white">{saving ? "Saving…" : "Save score"}</button>
                          </form>
                        ) : (
                          <>
                            <button disabled={saving || a.id.startsWith("temp-")} onClick={() => { setScoringId(a.id); setScoreError(""); }}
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
                onClick={() => setShowAssignModal(true)}
                disabled={categories.length === 0}
                className="text-sm text-brand-600 hover:underline disabled:text-ink-400 disabled:cursor-not-allowed"
              >
                + Add
              </button>
            </div>
            {assignments.filter((a: any) => a.completed).length === 0 ? (
              <div className="py-10 text-center">
                <p className="text-sm text-ink-400 mb-1">No grades yet</p>
                <p className="text-xs text-ink-400">{!categories.length ? "Add a grading category to begin." : assignments.length ? "Choose Add score on an upcoming assignment." : "Add a graded assignment to see your course average."}</p>
              </div>
            ) : (
              <div className="divide-y divide-ink-100 max-h-80 overflow-y-auto">
                {assignments.filter((a: any) => a.completed).map((a: any) => {
                  const pct = Math.round((a.grade / a.max_grade) * 100);
                  const cat = categories.find((c: any) => c.id === a.category_id);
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
      {showCatModal && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 px-4">
          <div className="bg-white rounded-2xl p-6 w-full max-w-sm">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-lg font-medium text-ink-900">Add category</h2>
              <button disabled={saving} onClick={() => setShowCatModal(false)} aria-label="Close category dialog" title="Close category dialog" className="text-ink-400 hover:text-purple-900 text-xl">×</button>
            </div>
            <form onSubmit={saveCategory} className="space-y-4">
              {categoryError && <p role="alert" className="text-sm text-bad">{categoryError}</p>}
              <div>
                <label className="block text-sm font-medium text-ink-900 mb-1.5">Category name</label>
                <input
                  type="text"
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
                  value={catForm.weight}
                  onChange={(e) => setCatForm({ ...catForm, weight: e.target.value })}
                  placeholder="e.g. 30"
                  min="0.01" max="100" step="any" required
                  className="w-full px-4 h-11 rounded-lg border border-ink-200 text-sm bg-white focus:outline-none focus:border-brand-600 focus:ring-3 focus:ring-brand-100 transition-colors"
                />
              </div>
              <p className="text-xs text-ink-400">Current total: {totalWeight}% — remaining: {100 - totalWeight}%</p>
              <div className="flex gap-3 pt-1">
                <button type="button" disabled={saving} onClick={() => setShowCatModal(false)} className="flex-1 border border-ink-200 text-ink-900 h-11 rounded-lg text-sm font-medium hover:bg-brand-50">Cancel</button>
                <button type="submit" disabled={saving} className="flex-1 bg-brand-600 text-white h-11 rounded-lg text-sm font-medium hover:bg-brand-700 disabled:opacity-50">
                  {saving ? "Adding..." : "Add"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Assignment Modal */}
      {showAssignModal && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 px-4">
          <div className="bg-white rounded-2xl p-6 w-full max-w-sm">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-lg font-medium text-ink-900">Add a grade</h2>
              <button onClick={() => setShowAssignModal(false)} aria-label="Close assignment dialog" title="Close assignment dialog" className="text-ink-400 hover:text-purple-900 text-xl">×</button>
            </div>
            <form onSubmit={handleAddAssignment} className="space-y-4">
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
              <div className="flex gap-3 pt-1">
                <button type="button" onClick={() => setShowAssignModal(false)} className="flex-1 border border-ink-200 text-ink-900 h-11 rounded-lg text-sm font-medium hover:bg-brand-50">Cancel</button>
                <button type="submit" disabled={saving} className="flex-1 bg-brand-600 text-white h-11 rounded-lg text-sm font-medium hover:bg-brand-700 disabled:opacity-50">
                  {saving ? "Saving..." : "Add grade"}
                </button>
              </div>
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
