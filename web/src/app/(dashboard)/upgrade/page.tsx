"use client";
import { passesEnabled } from "@/lib/planAccess";
import { useRef, useState } from "react";
import { priceLabel, passLabels, type Plan } from "@/lib/billingPlans";
import Link from "next/link";

const FREE_FEATURES = [
  "Track up to 4 courses",
  "Weighted grades and real-time GPA",
  "Professor ratings",
  ...(!passesEnabled ? ["GPA what-if planner"] : ["One syllabus scan"]),
];

const PRO_FEATURES = [
  "Everything in Free",
  "Unlimited courses",
  "Final grade estimates",
  ...(passesEnabled ? ["GPA what-if planner", "Additional syllabus scans"] : []),
];

export default function UpgradePage() {
  const staging = process.env.ISOLATED_STAGING === "true";
  const unavailable = staging && process.env.STAGING_BILLING_ENABLED !== "true";
  const [loading, setLoading] = useState<Plan | null>(null);
  const [error, setError] = useState("");
  const attempts = useRef<Partial<Record<Plan, string>>>({});

  const handleUpgrade = async (plan: Plan) => {
    if (loading || unavailable) return;
    setLoading(plan);
    setError("");
    try {
      const attempt = attempts.current[plan] ??= crypto.randomUUID();
      const res = await fetch("/api/stripe/checkout", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan, attempt }), signal: AbortSignal.timeout(30000),
      });
      const data = await res.json();
      if (res.ok && data.url) {
        window.location.assign(data.url);
        return;
      }
      setError(data.error || "Checkout unavailable. Please try again.");
    } catch {
      setError("Failed to connect to payment system");
    } finally {
      setLoading(null);
    }
  };

  return (
    <main className="min-h-screen bg-brand-50">

      <div className="max-w-5xl mx-auto px-6 py-12">
        {staging && (
          <p role="status" className="mb-6 rounded-xl bg-white p-4 text-center font-medium text-ink-900">
            {unavailable ? "Checkout is disabled on staging." : "Stripe test mode. Use test cards only."}
          </p>
        )}
        <div className="text-center mb-12">
          <div className="inline-flex items-center gap-2 bg-purple-100 text-brand-700 text-xs font-medium px-4 py-2 rounded-full mb-4">
            ⚡ Upgrade to Pro
          </div>
          <h1 className="text-4xl font-medium text-ink-900 mb-4">
            Choose your plan
          </h1>
          <p className="text-lg text-ink-600 max-w-xl mx-auto">
            Track your grades and GPA for free in up to four courses. Choose Pro to add more courses and estimate your final grades.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-16 max-w-3xl mx-auto">
          <div className="bg-white rounded-xl border border-ink-200 shadow-card p-6">
            <h2 className="text-lg font-medium text-ink-900 mb-1">Free</h2>
            <div className="font-display text-3xl font-bold tracking-tight text-ink-900 mb-1">$0<span className="text-sm text-purple-400 font-normal">/month</span></div>
            <p className="text-sm text-ink-400 mb-6">Good for getting started</p>
            <div className="space-y-3 mb-6">
              {FREE_FEATURES.map((f) => (
                <div key={f} className="flex items-center gap-2.5">
                  <span className="text-sm text-emerald-600">✓</span>
                  <span className="text-sm text-ink-900">{f}</span>
                </div>
              ))}
            </div>
            <div className="border border-ink-200 text-brand-600 py-2.5 rounded-xl text-sm font-medium text-center">No credit card required</div>
          </div>

          <div className="bg-brand-600 rounded-2xl p-6 relative">
            <h2 className="text-lg font-medium text-white mb-1">Pro</h2>
            <div className="text-3xl font-medium text-white mb-1">{priceLabel("monthly")}<span className="text-sm text-purple-300 font-normal">/month</span></div>
            <p className="text-sm text-purple-200 mb-6">For students tracking more than four classes</p>
            <div className="space-y-3 mb-6">
              {PRO_FEATURES.map((f) => (
                <div key={f} className="flex items-center gap-2.5">
                  <span className="text-green-300 text-sm flex-shrink-0">✓</span>
                  <span className="text-sm text-white">{f}</span>
                </div>
              ))}
            </div>
            {error && <div role="alert" className="bg-red-100 text-bad text-xs px-3 py-2 rounded-xl mb-3">{error}</div>}
            <button onClick={() => handleUpgrade("monthly")} disabled={!!loading || unavailable}
              className="w-full bg-white text-brand-700 py-3 rounded-xl text-sm font-medium hover:bg-brand-50 transition-colors disabled:opacity-50">
              {loading === "monthly" ? "Opening checkout…" : `Upgrade to Pro — ${priceLabel("monthly")}/mo`}
            </button>
            {passesEnabled && <div className="mt-3 space-y-3 text-sm text-white">
              {(["semester", "annual"] as const).map(plan => (
                <button key={plan} className="w-full rounded-xl border p-3 disabled:opacity-50"
                  disabled={!!loading || unavailable} onClick={() => handleUpgrade(plan)}>
                  {loading === plan ? "Opening checkout…" : passLabels[plan]}
                </button>
              ))}
            </div>}
            <p className="text-xs text-white text-center mt-3">{passesEnabled ? "Monthly and annual plans renew until canceled. The Semester Pass ends after four months." : "Renews monthly until canceled."}</p>
          </div>
        </div>

        <div className="max-w-2xl mx-auto mb-12">
          <h2 className="font-display text-2xl font-bold tracking-tight text-ink-900 text-center mb-8">Common questions</h2>
          <div className="space-y-4">
            {[
              { q: "Can I cancel anytime?", a: "You can cancel a recurring web subscription in Settings and keep access until the end of the paid period." },
              { q: "What happens to my data if I cancel?", a: "You keep your courses and grades. You can add courses again once you’re below the free limit." },
              { q: "Is my payment information secure?", a: "Stripe handles web payments. Ampliscore does not store your full card number." },
              { q: "Can I track my GPA for free?", a: "Yes. Enter scores in up to four courses to see your class grades and GPA update. Professor ratings are free too." },
            ].map((item) => (
              <div key={item.q} className="bg-white rounded-xl border border-ink-200 shadow-card p-5">
                <h3 className="font-medium text-ink-900 mb-2 text-sm">{item.q}</h3>
                <p className="text-sm text-ink-600 leading-relaxed">{item.a}</p>
              </div>
            ))}
          </div>
        </div>

        <p className="text-center">
          <Link href="/dashboard" className="font-medium text-brand-700">Back to my dashboard</Link>
        </p>
      </div>
    </main>
  );
}
