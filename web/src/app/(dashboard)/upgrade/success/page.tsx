"use client";
import { useEffect, useState, Suspense } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase";
import { invalidate } from "@/lib/cache";
import { checkProAccess, type Confirmation } from "@/lib/proConfirmation";
import { useSearchParams } from "next/navigation";

const UNLOCKED = [
  {
    title: "Unlimited courses",
    body: "Add every class you are taking, not just four.",
    href: "/courses",
    cta: "Add a course",
  },
  {
    title: "Final grade estimates",
    body: "Estimate your final grade using scores you’ve already recorded.",
    href: "/courses",
    cta: "Open a course",
  },
  {
    title: "GPA planner",
    body: "Model next semester before you register and find out what keeps your target in reach.",
    href: "/gpa",
    cta: "Open the planner",
  },
  {
    title: "At-risk alerts",
    body: "A class sliding toward failing shows up on your dashboard and in your Monday email.",
    href: "/dashboard",
    cta: "See your dashboard",
  },
];

function SuccessContent() {
  const searchParams = useSearchParams();
  const sessionId = searchParams.get("session_id");

  return <AccessStatus key={sessionId} hasCheckout={Boolean(sessionId)} />;
}

function AccessStatus({ hasCheckout }: { hasCheckout: boolean }) {
  const [state, setState] = useState<Confirmation | "checking">("checking");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!hasCheckout) return;
    let stopped = false;
    let retry: ReturnType<typeof setTimeout>;
    const deadline = setTimeout(() => {
      stopped = true;
      clearTimeout(retry);
      setState("pending");
    }, 15000);

    async function check() {
      const result = await checkProAccess(createClient());
      if (stopped) return;
      if (result === "pending") {
        retry = setTimeout(check, 1500);
        return;
      }
      clearTimeout(deadline);
      if (result === "active") invalidate("profile");
      setState(result);
    }

    void check();
    return () => {
      stopped = true;
      clearTimeout(retry);
      clearTimeout(deadline);
    };
  }, [attempt, hasCheckout]);

  if (!hasCheckout || state === "pending" || state === "signed-out") {
    const signedOut = state === "signed-out";
    return (
      <main className="min-h-screen bg-brand-50 flex items-center justify-center px-4">
        <div className="max-w-md rounded-2xl border border-ink-200 bg-white p-6 space-y-4">
          <h1 role="status" className="font-display text-2xl font-bold text-ink-900">
            {!hasCheckout ? "No checkout details" : signedOut ? "Sign in to check Pro access" : "Pro access is still unconfirmed"}
          </h1>
          <p className="text-sm text-ink-600">
            {signedOut ? "Sign in with the account you used at checkout."
              : "If you just paid, check your receipt and give the payment a few minutes. Avoid paying again while you wait."}
          </p>
          {hasCheckout && !signedOut && (
            <button className="block rounded-xl bg-brand-600 px-5 py-3 font-medium text-white"
              onClick={() => { setState("checking"); setAttempt(value => value + 1); }}>
              Check again
            </button>
          )}
          <div className="flex flex-wrap gap-4 text-sm font-medium text-brand-700">
            <Link href={signedOut ? "/login" : "/dashboard"}>{signedOut ? "Sign in" : "Go to dashboard"}</Link>
            <a href="mailto:magangaothniel@gmail.com">Contact support</a>
          </div>
        </div>
      </main>
    );
  }

  if (state === "checking") {
    return (
      <main className="min-h-screen bg-brand-50 flex items-center justify-center px-4">
        <div className="text-center max-w-sm">
          <div className="w-10 h-10 mx-auto mb-6 rounded-full border-3 border-brand-200 border-t-brand-600 animate-spin" />
          <h1 className="font-display text-xl font-bold text-ink-900 mb-2">
            Checking Pro access
          </h1>
          <p className="text-ink-600 text-sm leading-relaxed">
            We’re checking your account. This usually takes a few seconds.
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-brand-50 px-4 py-12 md:py-16">
      <div className="max-w-2xl mx-auto">

        <div className="text-center mb-10">
          <div className="inline-flex items-center gap-2 bg-brand-100 text-brand-700 text-xs font-semibold uppercase tracking-wide px-3 py-1.5 rounded-full mb-5">
            Pro active
          </div>
          <h1 className="font-display text-3xl md:text-4xl font-bold text-ink-900 tracking-tight mb-3">
            You are on Pro
          </h1>
          <p className="text-ink-600 leading-relaxed max-w-md mx-auto">
            Here’s what you can do with your Pro account.
          </p>
        </div>

        <div className="space-y-3 mb-10">
          {UNLOCKED.map((f) => (
            <div
              key={f.title}
              className="bg-white border border-ink-200 shadow-card rounded-xl p-5 flex items-start justify-between gap-4"
            >
              <div className="min-w-0">
                <h2 className="font-medium text-ink-900 mb-1">{f.title}</h2>
                <p className="text-sm text-ink-600 leading-relaxed">{f.body}</p>
              </div>
              <Link
                href={f.href}
                className="flex-shrink-0 text-sm font-medium text-brand-600 hover:text-brand-700 whitespace-nowrap pt-0.5"
              >
                {f.cta}
              </Link>
            </div>
          ))}
        </div>

        <div className="text-center mb-10">
          <Link
            href="/dashboard"
            className="inline-block bg-brand-600 text-white px-8 h-12 leading-[3rem] rounded-lg font-medium hover:bg-brand-700 transition-colors"
          >
            Go to my dashboard
          </Link>
        </div>

        <div className="bg-white border border-ink-200 rounded-xl p-5">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-600 mb-3">
            Your Pro access
          </h3>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-ink-600">Plan</span>
              <span className="text-ink-900 font-medium">Ampliscore Pro</span>
            </div>
          </div>
          <p className="text-sm text-ink-600 leading-relaxed mt-4 pt-4 border-t border-ink-100">
            Check your receipt for pricing and renewal details. Manage recurring subscriptions in{" "}
            <Link href="/settings" className="text-brand-600 font-medium hover:text-brand-700">
              Settings
            </Link>
            . Questions go to{" "}
            <a href="mailto:magangaothniel@gmail.com" className="text-brand-600 font-medium hover:text-brand-700">
              magangaothniel@gmail.com
            </a>
            .
          </p>
        </div>
      </div>
    </main>
  );
}

export default function SuccessPage() {
  return <Suspense><SuccessContent /></Suspense>;
}
