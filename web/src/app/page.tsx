import { passesEnabled } from "@/lib/planAccess";
import GpaExample from "@/components/GpaExample";
import Link from "next/link";

function Logo() {
  return (
    <div className="flex items-center gap-1.5 sm:gap-3">
      <svg aria-hidden="true" width="36" height="36" viewBox="0 0 64 64" fill="none">
      <defs>
        <linearGradient id="capG_app" gradientUnits="userSpaceOnUse" x1="0" y1="64" x2="64" y2="0">
          <stop offset="0" stopColor="#5B21B6" />
          <stop offset="1" stopColor="#7C3AED" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="#EDE9FE" />
      <g transform="translate(32,34) scale(0.78) translate(-32,-29)">
        <path d="M32 11 L59 23.5 L32 36 L5 23.5 Z" stroke="url(#capG_app)" strokeWidth="4.6" strokeLinejoin="round" />
        <path d="M16.5 29 L16.5 41.5 C16.5 46.8 47.5 46.8 47.5 41.5 L47.5 29" stroke="url(#capG_app)" strokeWidth="4.6" strokeLinecap="round" />
        <path d="M59 23.5 L59 43" stroke="url(#capG_app)" strokeWidth="5.5" strokeLinecap="round" />
        <circle cx="59" cy="45.6" r="4.9" fill="#7C3AED" />
      </g>
    </svg>
      <span className="text-base sm:text-xl font-medium text-ink-900">
        ampli<span className="text-purple-600">score</span>
      </span>
    </div>
  );
}

export default function LandingPage() {
  return (
    <main className="min-h-screen bg-brand-50">
      <nav className="flex items-center justify-between px-3 sm:px-6 md:px-8 py-5 bg-white border-b border-ink-200">
        <Logo />
        <div className="flex items-center gap-2">
          <Link href="/login" className="text-sm text-ink-600 hover:text-ink-900 font-medium px-1 sm:px-4 py-2">
            Log in
          </Link>
          <Link href="/register" className="text-sm bg-brand-600 text-white px-2 sm:px-4 py-2 rounded-lg font-medium hover:bg-brand-700 transition-colors">
            Sign up free
          </Link>
        </div>
      </nav>

      {/* Hero: headline + the actual product, not an illustration */}
      <section className="max-w-6xl mx-auto px-6 pt-16 md:pt-24 pb-20 grid md:grid-cols-2 gap-12 md:gap-16 items-center">
        <div>
          <h1 className="font-display text-4xl md:text-5xl font-bold text-ink-900 leading-[1.1] tracking-tight mb-5">
            Track your college GPA
            <br />
            <span className="text-brand-600">in real time.</span>
          </h1>
          <p className="text-lg text-ink-600 leading-relaxed mb-8 max-w-md">
            Enter a quiz, assignment, or exam score and see your class grade and GPA update instantly. Ampliscore does the math so you can see which classes need your attention.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/register" className="bg-brand-600 text-white px-6 py-3 rounded-lg font-medium text-sm hover:bg-brand-700 transition-colors">
              Track my GPA for free
            </Link>
            <Link href="/gpa-calculator" className="text-ink-900 bg-white border border-ink-200 px-6 py-3 rounded-lg font-medium text-sm hover:bg-brand-50 transition-colors">
              Try the GPA calculator
            </Link>
          </div>
          <p className="text-sm text-ink-400 mt-4">Track up to 4 courses free. No credit card required.</p>
        </div>

        <GpaExample />
      </section>

      {/* What it does — plain statements, no icons, no filler */}
      <section className="max-w-5xl mx-auto px-6 pb-20">
        <h2 className="font-display text-2xl font-bold text-ink-900 mb-8">What you get</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-px bg-ink-200 rounded-xl overflow-hidden border border-ink-200">
          {[
            {
              title: "See your grade in each class",
              desc: "An exam can count more than a quiz. Ampliscore uses your instructor’s grading weights to calculate your current grade.",
            },
            {
              title: "Track your semester GPA",
              desc: "See how each class affects your GPA based on its credit hours. Add your previous GPA and credits to track your cumulative GPA too.",
            },
            {
              title: "Plan for finals",
              desc: "Choose the course grade you want and calculate the score you need on your final exam.",
              link: "/final-grade-calculator",
            },
            {
              title: "Set up classes faster",
              desc: "Add a class by hand or upload your syllabus to fill in grading weights and deadlines. Review the details before saving.",
            },
            {
              title: "Check your GPA goal",
              desc: "Try different grades in the GPA planner to see what it would take to keep your scholarship or reach your target.",
            },
            {
              title: "Choose your next professor",
              desc: "Read reviews from students who took the class at your school.",
            },
          ].map((f) => (
            <div key={f.title} className="bg-white p-6">
              <h3 className="font-medium text-ink-900 mb-2">{f.title}</h3>
              <p className="text-sm text-ink-600 leading-relaxed">{f.desc}</p>
              {f.link && <Link href={f.link} className="mt-2 block text-sm font-medium text-brand-700">Try the final grade calculator →</Link>}
            </div>
          ))}
        </div>
      </section>

      {/* Pricing */}
      <section className="max-w-3xl mx-auto px-6 pb-24">
        <h2 className="font-display text-2xl font-bold text-center text-ink-900 mb-8">Pricing</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="bg-white rounded-xl p-6 border border-ink-200 shadow-card">
            <h3 className="font-medium text-ink-900 text-lg mb-1">Free</h3>
            <div className="font-display text-3xl font-bold text-ink-900 tnum mb-5">
              $0<span className="text-sm text-ink-400 font-normal font-sans">/mo</span>
            </div>
            {["Real-time GPA tracking", "Up to 4 courses", "Weighted class grades", "Professor ratings", ...(!passesEnabled ? ["GPA planner"] : ["One syllabus scan"])].map((f) => (
              <div key={f} className="flex items-start gap-2 text-sm text-ink-600 mb-2.5">
                <span className="text-good mt-0.5">✓</span> {f}
              </div>
            ))}
            <Link href="/register" className="block text-center mt-6 border border-ink-200 text-ink-900 py-2.5 rounded-lg text-sm font-medium hover:bg-brand-50 transition-colors">
              Get started
            </Link>
          </div>

          <div className="bg-brand-800 rounded-xl p-6">
            <h3 className="font-medium text-white text-lg mb-1">Pro</h3>
            <div className="font-display text-3xl font-bold text-white tnum mb-5">
              $4.99<span className="text-sm text-brand-300 font-normal font-sans">/mo</span>
            </div>
            {["Everything in Free", "Unlimited courses", "Final grade estimates", ...(passesEnabled ? ["GPA planner", "Additional syllabus scans"] : [])].map((f) => (
              <div key={f} className="flex items-start gap-2 text-sm text-brand-100 mb-2.5">
                <span className="text-white mt-0.5">✓</span> {f}
              </div>
            ))}
            <Link href="/register" className="block text-center mt-6 bg-white text-brand-800 py-2.5 rounded-lg text-sm font-medium hover:bg-brand-50 transition-colors">
              Get Pro
            </Link>
            <p className="text-xs text-brand-300 text-center mt-3">Cancel anytime.</p>
          </div>
        </div>
      </section>

      {/* Beta — flat, no gradient */}
      {process.env.ISOLATED_STAGING !== "true" && <section className="max-w-3xl mx-auto px-6 pb-20">
        <div className="bg-white border border-ink-200 rounded-xl p-8 md:p-10 text-center shadow-card">
          <h2 className="font-display text-2xl font-bold text-ink-900 mb-3">Join the beta</h2>
          <p className="text-ink-600 mb-7 max-w-md mx-auto leading-relaxed">
            Try new web features and tell us what would make tracking your grades easier.
          </p>
          <a
            href="/beta.html"
            className="inline-block bg-brand-600 text-white font-medium px-7 py-3 rounded-lg text-sm hover:bg-brand-700 transition-colors"
          >
            Apply for beta access
          </a>
        </div>
      </section>}

      <footer className="border-t border-ink-200 bg-white py-8">
        <div className="max-w-5xl mx-auto px-6 flex flex-wrap items-center justify-between gap-4 text-sm">
          <p className="text-ink-400">© 2026 Ampliscore · Know where you stand</p>
          <div className="flex items-center gap-5">
            <Link href="/terms" className="text-ink-600 hover:text-ink-900">Terms</Link>
            <Link href="/privacy" className="text-ink-600 hover:text-ink-900">Privacy</Link>
            <Link href="/contact" className="text-ink-600 hover:text-ink-900">Contact</Link>
          </div>
        </div>
      </footer>
    </main>
  );
}
