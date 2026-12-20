"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase";

function Logo() {
  return (
    <svg aria-hidden="true" width="32" height="32" viewBox="0 0 64 64" fill="none">
      <defs>
        <linearGradient id="capG_professors" gradientUnits="userSpaceOnUse" x1="0" y1="64" x2="64" y2="0">
          <stop offset="0" stopColor="#5B21B6" />
          <stop offset="1" stopColor="#7C3AED" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="#EDE9FE" />
      <g transform="translate(32,34) scale(0.78) translate(-32,-29)">
        <path d="M32 11 L59 23.5 L32 36 L5 23.5 Z" stroke="url(#capG_professors)" strokeWidth="4.6" strokeLinejoin="round" />
        <path d="M16.5 29 L16.5 41.5 C16.5 46.8 47.5 46.8 47.5 41.5 L47.5 29" stroke="url(#capG_professors)" strokeWidth="4.6" strokeLinecap="round" />
        <path d="M59 23.5 L59 43" stroke="url(#capG_professors)" strokeWidth="5.5" strokeLinecap="round" />
        <circle cx="59" cy="45.6" r="4.9" fill="#7C3AED" />
      </g>
    </svg>
  );
}

function StarRating({ value, onChange }: { value: number; onChange?: (v: number) => void }) {
  return (
    <div className="flex gap-1">
      {[1,2,3,4,5].map(star => (
        <button
          key={star}
          type={onChange ? "button" : "button"}
          onClick={() => onChange?.(star)}
          className={`text-xl ${star <= value ? "text-amber-400" : "text-purple-200"} ${onChange ? "cursor-pointer hover:scale-110 transition-transform" : "cursor-default"}`}
        >
          ★
        </button>
      ))}
    </div>
  );
}

export default function ProfessorsPage() {
  const router = useRouter();
  const [ratings, setRatings] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState("");
  const [university, setUniversity] = useState("");
  const [showModal, setShowModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [reportTarget, setReportTarget] = useState<any>(null);
  const [reportReason, setReportReason] = useState("");
  const [reportDetails, setReportDetails] = useState("");
  const [reportSending, setReportSending] = useState(false);
  const [reportDone, setReportDone] = useState(false);
  const [reportError, setReportError] = useState("");

  const submitReport = async () => {
    if (!reportReason) { setReportError("Pick a reason."); return; }
    setReportSending(true); setReportError("");
    const supabase = createClient();
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) { setReportError("Please sign in again."); setReportSending(false); return; }
    const res = await fetch("/api/ratings/report", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ rating_id: reportTarget.id, reason: reportReason, details: reportDetails }),
    });
    setReportSending(false);
    if (res.ok) { setReportDone(true); }
    else {
      const j = await res.json().catch(() => ({}));
      setReportError(j.error || "Could not submit report.");
    }
  };

  const closeReport = () => {
    setReportTarget(null); setReportReason(""); setReportDetails("");
    setReportDone(false); setReportError("");
  };
  const [form, setForm] = useState({
    professor_name: "",
    course_code: "",
    rating: 0,
    difficulty: 0,
    review: "",
    success_tips: "",
    would_take_again: true,
  });

  useEffect(() => { fetchData(); }, []);

  useEffect(() => {
    if (process.env.NEXT_PUBLIC_AZURE_SEARCH !== "true" || search.trim().length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const {data:{session}} = await createClient().auth.getSession();
        if (!session) return;
        const response = await fetch("/api/ratings/search", {
          method:"POST", headers:{Authorization:"Bearer " + session.access_token,"Content-Type":"application/json"},
          body:JSON.stringify({query:search}), signal:controller.signal,
        });
        if (response.ok) setSuggestions(await response.json());
      } catch { /* Local filtering remains available. */ }
    },300);
    return () => { clearTimeout(timer); controller.abort(); };
  },[search]);

  const fetchData = async () => {
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { router.push("/login"); return; }
    setUserId(user.id);
    const { data: profile } = await supabase.from("profiles").select("university").eq("id", user.id).single();
    setUniversity(profile?.university || "");
    const { data } = await supabase
      .from("professor_ratings")
      .select("*")
      .order("created_at", { ascending: false });
    setRatings(data || []);
    setLoading(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.rating === 0) { alert("Please select a rating"); return; }
    setSaving(true);
    const supabase = createClient();
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) { setSubmitError("Please sign in again."); setSaving(false); return; }

    const res = await fetch("/api/ratings/submit", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        professor_name: form.professor_name,
        university,
        course_code: form.course_code,
        rating: form.rating,
        difficulty: form.difficulty,
        review: form.review,
        success_tips: form.success_tips,
        would_take_again: form.would_take_again,
      }),
    });

    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      setSubmitError(j.error || "Could not post that review.");
      setSaving(false);
      return;
    }

    setForm({ professor_name: "", course_code: "", rating: 0, difficulty: 0, review: "", success_tips: "", would_take_again: true });
    setSubmitError("");
    setShowModal(false);
    fetchData();
    setSaving(false);
  };

  // Two professors can share a name at different schools. Grouping on the name
  // alone merged them into one profile, which is wrong and gets worse as more
  // schools join.
  const grouped = ratings.filter((r: any) => !r.hidden).reduce((acc: any, r) => {
    const key = `${r.professor_name}|||${r.university || "Unknown school"}`;
    if (!acc[key]) acc[key] = [];
    acc[key].push(r);
    return acc;
  }, {});

  const professors = Object.entries(grouped).map(([key, reviews]: any) => ({
    name: key.split("|||")[0],
    school: key.split("|||")[1],
    avgRating: reviews.reduce((s: number, r: any) => s + r.rating, 0) / reviews.length,
    avgDifficulty: reviews.reduce((s: number, r: any) => s + (r.difficulty || 0), 0) / reviews.length,
    wouldTakeAgain: Math.round((reviews.filter((r: any) => r.would_take_again).length / reviews.length) * 100),
    reviews,
  })).filter(p =>
    p.name.toLowerCase().includes(search.toLowerCase()) ||
    p.school.toLowerCase().includes(search.toLowerCase())
  );

  if (loading) return (
    <div className="min-h-screen bg-[#F5F3FF] flex items-center justify-center">
      <div className="text-purple-600 font-medium">Loading...</div>
    </div>
  );

  return (
    <main className="min-h-screen bg-[#F5F3FF]">

      <div className="max-w-5xl mx-auto px-6 py-8">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="font-display text-2xl md:text-3xl font-bold text-ink-900 tracking-tight">Professor ratings</h1>
            <p className="text-sm text-ink-600 mt-1">All universities · {ratings.length} review{ratings.length !== 1 ? "s" : ""}</p>
          </div>
          <input
            type="text"
            placeholder="Search professors..."
            value={search}
            list="directory-names"
            onChange={(e) => {setSuggestions([]); setSearch(e.target.value);}}
            className="px-4 py-2 rounded-xl border border-purple-200 text-sm focus:outline-none focus:ring-2 focus:ring-purple-500 bg-white w-56"
          />
        <datalist id="directory-names">{suggestions.map(name => <option key={name} value={name} />)}</datalist>
        <button onClick={() => setShowModal(true)} className="bg-purple-600 text-white px-4 py-2 rounded-xl text-sm font-medium hover:bg-purple-700 transition-colors">+ Rate a professor</button>
        </div>

        {professors.length === 0 ? (
          <div className="bg-white rounded-xl border border-ink-200 shadow-card py-20 text-center">
            <div className="text-5xl mb-4">⭐</div>
            <h2 className="text-lg font-medium text-ink-900 mb-2">No ratings yet</h2>
            <p className="text-sm text-ink-600 mb-6">Be the first to rate a professor on Ampliscore</p>
            <button
              onClick={() => setShowModal(true)}
              className="bg-purple-600 text-white px-6 py-2.5 rounded-xl text-sm font-medium hover:bg-purple-700 transition-colors"
            >
              Rate a professor
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {professors.map((prof) => (
              <div key={`${prof.name}|${prof.school}`} className="bg-white rounded-xl border border-ink-200 shadow-card overflow-hidden">
                <div className="flex items-start justify-between p-5 border-b border-purple-50">
                  <div>
                    <h3 className="font-medium text-ink-900 text-lg">{prof.name}</h3>
                    <p className="text-xs text-ink-600">{prof.school}</p>
                    <p className="text-xs text-ink-400 mt-0.5">{prof.reviews.length} review{prof.reviews.length !== 1 ? "s" : ""}</p>
                  </div>
                  <div className="flex items-center gap-6 text-right">
                    <div>
                      <div className="text-xs font-semibold uppercase tracking-wide text-ink-400 mb-1.5">Rating</div>
                      <div className="flex items-center gap-1">
                        <StarRating value={Math.round(prof.avgRating)} />
                        <span className="text-sm font-medium text-ink-900 ml-1">{prof.avgRating.toFixed(1)}</span>
                      </div>
                    </div>
                    <div>
                      <div className="text-xs font-semibold uppercase tracking-wide text-ink-400 mb-1.5">Difficulty</div>
                      <div className="text-lg font-medium text-ink-900">{prof.avgDifficulty.toFixed(1)}/5</div>
                    </div>
                    <div>
                      <div className="text-xs font-semibold uppercase tracking-wide text-ink-400 mb-1.5">Take again</div>
                      <div className={`font-display text-lg font-bold tnum ${prof.wouldTakeAgain >= 70 ? "text-good" : prof.wouldTakeAgain >= 50 ? "text-warn" : "text-bad"}`}>
                        {prof.wouldTakeAgain}%
                      </div>
                    </div>
                  </div>
                </div>
                <div className="divide-y divide-purple-50">
                  {prof.reviews.map((review: any) => (
                    <div key={review.id} className="px-5 py-3">
                      <div className="flex items-center gap-3 mb-1">
                        <StarRating value={review.rating} />
                        {review.course_code && (
                          <span className="text-xs bg-purple-50 text-purple-600 px-2 py-0.5 rounded-full">{review.course_code}</span>
                        )}
                        <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${review.would_take_again ? "bg-brand-50 text-good" : "bg-brand-50 text-bad"}`}>
                          {review.would_take_again ? "Would take again" : "Would not take again"}
                        </span>
                      </div>
                      {review.review && <p className="text-sm text-ink-600 leading-relaxed">{review.review}</p>}
                      {review.success_tips && (
                        <div className="mt-3 bg-brand-50 border border-ink-200 rounded-lg p-3">
                          <p className="text-xs font-semibold uppercase tracking-wide text-brand-700 mb-1">
                            Tips for success
                          </p>
                          <p className="text-sm text-ink-600 leading-relaxed">{review.success_tips}</p>
                        </div>
                      )}
                      <button
                        onClick={() => setReportTarget(review)}
                        className="mt-2 text-xs text-ink-400 hover:text-purple-600 transition-colors"
                      >
                        Report
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Rate Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 px-4">
          <div className="bg-white rounded-2xl p-6 w-full max-w-md max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-lg font-medium text-ink-900">Rate a professor</h2>
              <button onClick={() => setShowModal(false)} aria-label="Close dialog" title="Close dialog" className="text-ink-400 hover:text-purple-900 text-xl">×</button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-ink-900 mb-1.5">Professor name *</label>
                <input
                  type="text"
                  value={form.professor_name}
                  onChange={(e) => setForm({ ...form, professor_name: e.target.value })}
                  placeholder="e.g. Dr. Smith"
                  required
                  className="w-full px-4 py-2.5 rounded-xl border border-purple-200 text-sm focus:outline-none focus:ring-2 focus:ring-purple-500 bg-purple-50/30"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-ink-900 mb-1.5">Course code</label>
                <input
                  type="text"
                  value={form.course_code}
                  onChange={(e) => setForm({ ...form, course_code: e.target.value })}
                  placeholder="e.g. MATH 201"
                  className="w-full px-4 py-2.5 rounded-xl border border-purple-200 text-sm focus:outline-none focus:ring-2 focus:ring-purple-500 bg-purple-50/30"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-ink-900 mb-2">Overall rating *</label>
                <StarRating value={form.rating} onChange={(v) => setForm({ ...form, rating: v })} />
              </div>
              <div>
                <label className="block text-sm font-medium text-ink-900 mb-2">Difficulty</label>
                <StarRating value={form.difficulty} onChange={(v) => setForm({ ...form, difficulty: v })} />
                <p className="text-xs text-ink-400 mt-1">1 = very easy, 5 = very hard</p>
              </div>
              <div>
                <label className="block text-sm font-medium text-ink-900 mb-1.5">Review</label>
                <textarea
                  value={form.review}
                  onChange={(e) => setForm({ ...form, review: e.target.value })}
                  placeholder="Share your experience with this professor..."
                  rows={3}
                  className="w-full px-4 py-2.5 rounded-xl border border-purple-200 text-sm focus:outline-none focus:ring-2 focus:ring-purple-500 bg-purple-50/30 resize-none"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-ink-900 mb-2">Would you take this professor again?</label>
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, would_take_again: true })}
                    className={`flex-1 py-2 rounded-xl text-sm font-medium border transition-colors ${form.would_take_again ? "bg-emerald-50 text-good border-emerald-200" : "border-purple-200 text-ink-600"}`}
                  >
                    Yes ✓
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, would_take_again: false })}
                    className={`flex-1 py-2 rounded-xl text-sm font-medium border transition-colors ${!form.would_take_again ? "bg-red-50 text-bad border-red-200" : "border-purple-200 text-ink-600"}`}
                  >
                    No ✗
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-ink-600 mb-1.5">
                  Tips for success <span className="normal-case font-normal text-ink-400">(optional)</span>
                </label>
                <textarea
                  value={form.success_tips}
                  onChange={(e) => setForm({ ...form, success_tips: e.target.value })}
                  rows={3}
                  maxLength={800}
                  placeholder="What actually worked in this class? Go to office hours, do the practice exams, skip the textbook..."
                  className="w-full px-4 py-2.5 rounded-lg border border-ink-200 text-sm bg-white focus:outline-none focus:border-brand-600 focus:ring-3 focus:ring-brand-100 transition-colors"
                />
                <p className="text-xs text-ink-600 mt-1.5">
                  This is shown separately from your review so advice does not get lost in an opinion.
                </p>
              </div>

              {submitError && (
                <div className="bg-white border border-ink-200 text-bad text-sm px-4 py-3 rounded-lg">
                  {submitError}
                </div>
              )}

              <div className="flex gap-3 pt-1">
                <button type="button" onClick={() => setShowModal(false)} className="flex-1 border border-purple-200 text-purple-700 py-2.5 rounded-xl text-sm font-medium hover:bg-purple-50">Cancel</button>
                <button type="submit" disabled={saving} className="flex-1 bg-purple-600 text-white py-2.5 rounded-xl text-sm font-medium hover:bg-purple-700 disabled:opacity-50">
                  {saving ? "Submitting..." : "Submit rating"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {reportTarget && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 px-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6">
            {reportDone ? (
              <>
                <h2 className="text-lg font-medium text-ink-900 mb-2">Report received</h2>
                <p className="text-sm text-ink-600 mb-5">
                  Thanks — we review every report and remove reviews that break our rules.
                </p>
                <button
                  onClick={closeReport}
                  className="w-full bg-purple-600 text-white py-2.5 rounded-xl text-sm font-medium hover:bg-purple-700 transition-colors"
                >
                  Done
                </button>
              </>
            ) : (
              <>
                <h2 className="text-lg font-medium text-ink-900 mb-1">Report this review</h2>
                <p className="text-sm text-ink-600 mb-4">Tell us what&apos;s wrong with it.</p>
                <div className="space-y-2 mb-4">
                  {[
                    ["inaccurate", "Inaccurate or misleading"],
                    ["offensive", "Offensive language"],
                    ["harassment", "Targets or harasses someone"],
                    ["spam", "Spam or advertising"],
                    ["not_a_review", "Not about the professor"],
                    ["other", "Something else"],
                  ].map(([value, label]) => (
                    <button
                      key={value}
                      onClick={() => setReportReason(value)}
                      className={`w-full text-left px-3 py-2 rounded-xl text-sm border transition-colors ${
                        reportReason === value
                          ? "bg-purple-50 border-purple-300 text-purple-700"
                          : "border-purple-100 text-ink-600 hover:border-purple-200"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <textarea
                  value={reportDetails}
                  onChange={(e) => setReportDetails(e.target.value)}
                  placeholder="Anything else we should know? (optional)"
                  rows={3}
                  maxLength={1000}
                  className="w-full border border-purple-200 rounded-xl px-3 py-2 text-sm mb-3 focus:outline-none focus:border-purple-500"
                />
                {reportError && <p className="text-sm text-bad mb-3">{reportError}</p>}
                <div className="flex gap-2">
                  <button
                    onClick={closeReport}
                    className="flex-1 border border-purple-200 text-purple-700 py-2.5 rounded-xl text-sm font-medium hover:bg-purple-50 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={submitReport}
                    disabled={reportSending}
                    className="flex-1 bg-purple-600 text-white py-2.5 rounded-xl text-sm font-medium hover:bg-purple-700 transition-colors disabled:opacity-50"
                  >
                    {reportSending ? "Sending..." : "Submit report"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

    </main>
  );
}
