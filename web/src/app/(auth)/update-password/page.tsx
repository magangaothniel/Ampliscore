"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase";

export default function UpdatePasswordPage() {
  const [state, setState] = useState<"checking" | "invalid" | "ready" | "done">("checking");
  const [account, setAccount] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    // Supabase exchanges the email code automatically. An existing login alone
    // must never show the form when a recovery link fails.
    const hasCode = !!new URL(window.location.href).searchParams.get("code");
    const timeout = window.setTimeout(() => setState("invalid"), hasCode ? 20000 : 0);
    const { data } = createClient().auth.onAuthStateChange((event, session) => {
      if (hasCode && event === "PASSWORD_RECOVERY" && session) {
        window.clearTimeout(timeout);
        setAccount(session.user.id);
        setState("ready");
      } else if (event === "SIGNED_OUT") {
        setState("invalid");
      } else if (event === "INITIAL_SESSION") {
        window.clearTimeout(timeout);
        setState(current => current === "checking" ? "invalid" : current);
      }
    });
    return () => {
      window.clearTimeout(timeout);
      data.subscription.unsubscribe();
    };
  }, []);

  async function update(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") ?? "");
    if (password.length < 8) return setError("Use at least 8 characters.");
    if (password !== form.get("confirm")) return setError("The passwords don’t match.");
    setError("");
    setSaving(true);
    try {
      const { auth } = createClient();
      const { data } = await auth.getUser();
      if (!account || data.user?.id !== account) return setState("invalid");
      const result = await auth.updateUser({ password });
      if (result.error) setError(result.error.message);
      else setState("done");
    } catch {
      setError("Couldn’t update your password. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="min-h-screen bg-brand-50 flex items-center justify-center px-4">
      <div className="w-full max-w-md rounded-xl border border-ink-200 bg-white p-8 shadow-card">
        <Link href="/" className="font-medium text-brand-600">Ampliscore</Link>
        <h1 className="mt-3 mb-5 font-display text-2xl font-bold text-ink-900">
          {state === "done" ? "Password updated" : "Choose a new password"}
        </h1>
        {state === "checking" && <p role="status">Checking your reset link…</p>}
        {state === "invalid" && (
          <div className="space-y-4">
            <p role="alert">This link is invalid or expired. Request a new link and open it in the same browser.</p>
            <Link href="/reset-password" className="inline-block text-brand-600 underline">Request another link</Link>
          </div>
        )}
        {state === "ready" && (
          <form onSubmit={update} className="space-y-4">
            {["password", "confirm"].map(name => (
              <label key={name} className="block text-sm font-medium text-ink-900">
                {name === "password" ? "New password (at least 8 characters)" : "Confirm new password"}
                <input type="password" name={name} required disabled={saving} minLength={8} autoComplete="new-password"
                  className="mt-2 w-full h-11 rounded-lg border border-ink-200 px-4 focus:ring-3 focus:ring-brand-100" />
              </label>
            ))}
            {error && <p role="alert" className="text-sm text-bad">{error}</p>}
            <button disabled={saving} className="w-full h-11 rounded-lg bg-brand-600 text-white disabled:opacity-50">
              {saving ? "Updating…" : "Update password"}
            </button>
          </form>
        )}
        {state === "done" && <Link href="/dashboard" className="text-brand-600 underline">Continue to dashboard</Link>}
      </div>
    </main>
  );
}
