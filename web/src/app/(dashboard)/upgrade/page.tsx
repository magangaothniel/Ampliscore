"use client";
import { passesEnabled } from "@/lib/planAccess";
import { useState } from "react";
import Link from "next/link";

function Logo() {
  return (
    <svg aria-hidden="true" width="32" height="32" viewBox="0 0 64 64" fill="none">
      <defs>
        <linearGradient id="capG_upgrade" gradientUnits="userSpaceOnUse" x1="0" y1="64" x2="64" y2="0">
          <stop offset="0" stopColor="#5B21B6" />
          <stop offset="1" stopColor="#7C3AED" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="#EDE9FE" />
      <g transform="translate(32,34) scale(0.78) translate(-32,-29)">
        <path d="M32 11 L59 23.5 L32 36 L5 23.5 Z" stroke="url(#capG_upgrade)" strokeWidth="4.6" strokeLinejoin="round" />
        <path d="M16.5 29 L16.5 41.5 C16.5 46.8 47.5 46.8 47.5 41.5 L47.5 29" stroke="url(#capG_upgrade)" strokeWidth="4.6" strokeLinecap="round" />
        <path d="M59 23.5 L59 43" stroke="url(#capG_upgrade)" strokeWidth="5.5" strokeLinecap="round" />
        <circle cx="59" cy="45.6" r="4.9" fill="#7C3AED" />
      </g>
    </svg>
  );
}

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
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleUpgrade = async (plan: "monthly" | "semester" | "annual") => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/stripe/checkout", { method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify({plan}) });
      const data = await res.json();
      if (data.url) window.location.href = data.url;
      else setError(data.error || "Something went wrong");
    } catch {
      setError("Failed to connect to payment system");
    }
    setLoading(false);
  };

  return (
    <main className="min-h-screen bg-brand-50">

      <div className="max-w-5xl mx-auto px-6 py-12">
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
            <div className="text-3xl font-medium text-white mb-1">$4.99<span className="text-sm text-purple-300 font-normal">/month</span></div>
            <p className="text-sm text-purple-200 mb-6">For students tracking more than four classes</p>
            <div className="space-y-3 mb-6">
              {PRO_FEATURES.map((f) => (
                <div key={f} className="flex items-center gap-2.5">
                  <span className="text-green-300 text-sm flex-shrink-0">✓</span>
                  <span className="text-sm text-white">{f}</span>
                </div>
              ))}
            </div>
            {error && <div className="bg-red-100 text-bad text-xs px-3 py-2 rounded-xl mb-3">{error}</div>}
            <button onClick={() => handleUpgrade("monthly")} disabled={loading}
              className="w-full bg-white text-brand-700 py-3 rounded-xl text-sm font-medium hover:bg-brand-50 transition-colors disabled:opacity-50">
              {loading ? "Redirecting to checkout..." : "Upgrade to Pro — $4.99/mo"}
            </button>
            {passesEnabled && <div className="mt-3 space-y-3 text-sm text-white">
              <button className="w-full rounded-xl border p-3" disabled={loading} onClick={() => handleUpgrade("semester")}>Semester Pass · $12.99 once for 4 months</button>
              <button className="w-full rounded-xl border p-3" disabled={loading} onClick={() => handleUpgrade("annual")}>Annual Pass · $24.99/year</button>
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
