"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase";
import { isValidPriorGpa, isValidPriorCredits } from "@/lib/gpa";
import { invalidate } from "@/lib/cache";
import { saveStartingGpa, type StartingGpa } from "@/lib/startingGpa";

export default function InitialGpaPrompt({
  open,
  profileId,
  onDone,
}: {
  open: boolean;
  profileId: string;
  /** Receives the saved values, or null when skipped. */
  onDone: (saved: StartingGpa | null) => void;
}) {
  const [gpa, setGpa] = useState("");
  const [credits, setCredits] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  if (!open) return null;

  const gpaOk = isValidPriorGpa(gpa);
  const creditsOk = isValidPriorCredits(credits);
  const canSave = gpaOk && creditsOk;

  async function submit(prior: StartingGpa | null) {
    if (saving || (prior && !canSave)) return;
    setSaving(true);
    setError("");
    try {
      const saved = await saveStartingGpa(createClient(), profileId, prior);
      invalidate("profile:" + profileId);
      onDone(saved);
    } catch {
      if (prior) setError("Couldn’t save your starting GPA. Your entries are here to retry.");
      else onDone(null);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl p-6 w-full max-w-md">
        <h2 className="font-display text-xl font-bold text-ink-900 mb-1.5">
          What was your GPA before this semester?
        </h2>
        <p className="text-sm text-ink-600 mb-5 leading-relaxed">
          Enter your cumulative GPA and GPA credits through last semester.
          We’ll combine them with this semester’s grades.
        </p>

        <div className="grid grid-cols-2 gap-3 mb-2">
          <div>
            <label htmlFor="starting-gpa" className="block text-xs font-semibold uppercase tracking-wide text-ink-400 mb-1.5">
              Starting GPA
            </label>
            <input
              type="text"
              id="starting-gpa"
              disabled={saving}
              inputMode="decimal"
              value={gpa}
              onChange={(e) => setGpa(e.target.value)}
              placeholder="3.42"
              className={`w-full px-4 py-2.5 rounded-xl border text-sm focus:outline-none focus:ring-3 focus:ring-brand-100 ${
                gpa !== "" && !gpaOk ? "border-bad" : "border-ink-200 focus:border-brand-600"
              }`}
            />
          </div>
          <div>
            <label htmlFor="prior-credits" className="block text-xs font-semibold uppercase tracking-wide text-ink-400 mb-1.5">
              Prior GPA credits
            </label>
            <input
              type="text"
              id="prior-credits"
              disabled={saving}
              inputMode="numeric"
              value={credits}
              onChange={(e) => setCredits(e.target.value)}
              placeholder="45"
              className={`w-full px-4 py-2.5 rounded-xl border text-sm focus:outline-none focus:ring-3 focus:ring-brand-100 ${
                credits !== "" && !creditsOk ? "border-bad" : "border-ink-200 focus:border-brand-600"
              }`}
            />
          </div>
        </div>

        <p className="text-xs text-ink-400 leading-relaxed mb-5">
          You can find both on your transcript. If this is your first semester, skip this step.
        </p>

        {error && <p role="alert" className="text-sm text-bad mb-3">{error}</p>}

        <button
          onClick={() => submit({ prior_gpa: Number(gpa), prior_credits: Number(credits) })}
          disabled={!canSave || saving}
          className="w-full bg-brand-600 text-white h-11 rounded-lg text-sm font-medium hover:bg-brand-700 disabled:opacity-40 transition-colors"
        >
          {saving ? "Saving..." : "Save"}
        </button>

        <button
          onClick={() => submit(null)}
          disabled={saving}
          className="w-full text-ink-600 text-sm font-medium py-3 hover:text-ink-900 disabled:opacity-40"
        >
          I don&apos;t know it yet
        </button>

        <p className="text-xs text-ink-400 text-center">
          You can add it any time in Profile.
        </p>
      </div>
    </div>
  );
}
