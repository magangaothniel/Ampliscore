"use client";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase";
import { billingDetails, type BillingProfile } from "@/lib/billingPlans";
import DeleteAccountModal from "@/components/DeleteAccountModal";

export default function SettingsPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<BillingProfile | null>(null);
  const billing = billingDetails(profile, process.env.ISOLATED_STAGING === "true");
  const [portalLoading, setPortalLoading] = useState(false);
  const [portalError, setPortalError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [successMsg, setSuccessMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [passwordForm, setPasswordForm] = useState({ newPassword: "", confirmPassword: "" });

  useEffect(() => {
    let active = true;
    async function fetchProfile() {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!active) return;
      if (!user) { router.push("/login"); return; }
      const { data, error } = await supabase.from("profiles").select("*").eq("id", user.id).single();
      if (active) {
        setProfile(error ? null : data);
        setLoading(false);
      }
    }
    void fetchProfile();
    return () => { active = false; };
  }, [router]);

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (passwordForm.newPassword !== passwordForm.confirmPassword) { setErrorMsg("Passwords don't match"); return; }
    if (passwordForm.newPassword.length < 8) { setErrorMsg("Password must be at least 8 characters"); return; }
    setSaving(true); setErrorMsg(""); setSuccessMsg("");
    const supabase = createClient();
    const { error } = await supabase.auth.updateUser({ password: passwordForm.newPassword });
    if (error) setErrorMsg(error.message);
    else { setSuccessMsg("Password updated!"); setPasswordForm({ newPassword: "", confirmPassword: "" }); }
    setSaving(false);
  };


  const handleSignOut = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/");
  };

  const handleManageSubscription = async () => {
    setPortalLoading(true);
    setPortalError("");
    try {
      const res = await fetch("/api/stripe/portal", { method: "POST", signal: AbortSignal.timeout(20000) });
      const data = await res.json();
      if (!res.ok || !data.url) throw new Error();
      window.location.assign(data.url);
    } catch {
      setPortalError("Could not open billing. Try again or contact support.");
    } finally {
      setPortalLoading(false);
    }
  };

  if (loading) return (
    <div className="min-h-screen bg-brand-50 flex items-center justify-center">
      <div className="w-6 h-6 border-2 border-purple-600 border-t-transparent rounded-full animate-spin" />
    </div>
  );

  return (
    <main className="max-w-2xl mx-auto px-4 py-8 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-ink-900">Settings</h1>
          <p className="text-sm text-ink-600 mt-1">Manage your account and preferences</p>
        </div>
        <Link href="/profile" className="text-sm text-brand-600 hover:underline">← Profile</Link>
      </div>

      {successMsg && <div className="bg-green-50 border border-green-200 text-green-700 px-4 py-3 rounded-xl text-sm">{successMsg}</div>}
      {errorMsg && <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-sm">{errorMsg}</div>}

      <div className="bg-white rounded-xl border border-ink-200 shadow-card p-6">
        <h2 className="font-medium text-ink-900 mb-4">Change password</h2>
        <form onSubmit={handlePasswordChange} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-ink-900 mb-1.5">New password</label>
            <input type="password" value={passwordForm.newPassword} onChange={e => setPasswordForm(f => ({ ...f, newPassword: e.target.value }))}
              className="w-full px-4 py-2.5 rounded-xl border border-ink-200 text-sm focus:outline-none focus:border-brand-600 focus:ring-3 focus:ring-brand-100" placeholder="Min 8 characters" />
          </div>
          <div>
            <label className="block text-sm font-medium text-ink-900 mb-1.5">Confirm password</label>
            <input type="password" value={passwordForm.confirmPassword} onChange={e => setPasswordForm(f => ({ ...f, confirmPassword: e.target.value }))}
              className="w-full px-4 py-2.5 rounded-xl border border-ink-200 text-sm focus:outline-none focus:border-brand-600 focus:ring-3 focus:ring-brand-100" placeholder="Repeat new password" />
          </div>
          <button type="submit" disabled={saving}
            className="w-full py-2.5 border border-ink-200 text-brand-700 text-sm font-medium rounded-xl hover:bg-brand-50 transition-colors disabled:opacity-50">
            {saving ? "Updating..." : "Update password"}
          </button>
        </form>
      </div>

      <div className="bg-white rounded-xl border border-ink-200 shadow-card p-6">
        <h2 className="font-medium text-ink-900 mb-4">Legal</h2>
        <div className="space-y-3">
          <Link href="/terms" target="_blank" className="flex items-center justify-between py-2 text-sm text-ink-900 hover:text-brand-600 transition-colors">
            <span>Terms of Service</span>
            <span className="text-ink-400">→</span>
          </Link>
          <div className="h-px bg-brand-50" />
          <Link href="/privacy" target="_blank" className="flex items-center justify-between py-2 text-sm text-ink-900 hover:text-brand-600 transition-colors">
            <span>Privacy Policy</span>
            <span className="text-ink-400">→</span>
          </Link>
          <div className="h-px bg-brand-50" />
          <div className="flex items-center justify-between py-2 text-sm text-ink-400">
            <span>Terms accepted</span>
            <span className="text-good font-medium">✓ Yes</span>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-ink-200 shadow-card p-6">
        <h2 className="font-medium text-ink-900 mb-4">Subscription</h2>
        <div className="flex items-center justify-between mb-4">
          <div>
            <div className="text-sm font-medium text-ink-900">{billing.title}</div>
            <div className="text-xs text-ink-400 mt-0.5">{billing.detail}</div>
          </div>
          {profile?.is_pro === false && (
            <Link href="/upgrade" className="bg-brand-600 text-white px-4 h-10 rounded-lg text-sm font-medium hover:bg-brand-700 transition-colors">
              Upgrade →
            </Link>
          )}
        </div>
        {billing.portal && (
          <div className="border-t border-ink-100 pt-4">
            {portalError && <p role="alert" className="text-sm text-bad mb-3">{portalError}</p>}
            <button disabled={portalLoading} onClick={handleManageSubscription}
              className="border border-ink-200 text-brand-700 px-4 py-2 rounded-xl text-sm font-medium hover:bg-brand-50 transition-colors">
              {portalLoading ? "Opening billing…" : "Manage or cancel subscription →"}
            </button>
          </div>
        )}
      </div>

      <div className="bg-white rounded-xl border border-ink-200 shadow-card p-6">
        <h2 className="font-medium text-ink-900 mb-1">Sign out</h2>
        <p className="text-sm text-ink-600 mb-4">Sign out of your Ampliscore account on this device.</p>
        <button onClick={handleSignOut}
          className="border border-ink-200 text-brand-700 px-4 py-2 rounded-xl text-sm font-medium hover:bg-brand-50 transition-colors">
          Sign out
        </button>
      </div>

      <div className="bg-white rounded-xl border border-ink-200 shadow-card p-6">
        <h2 className="font-medium text-ink-900 mb-1">Close account</h2>
        <p className="text-sm text-ink-600 mb-4">Your data belongs to you. Closing your account will permanently delete your courses, grades, and all associated data.</p>
        <button onClick={() => setShowDeleteModal(true)}
          className="border border-ink-200 text-ink-600 px-4 py-2 rounded-xl text-sm font-medium hover:bg-brand-50 transition-colors">
          Close my account
        </button>
      </div>

      <div className="text-center text-xs text-ink-400 pb-8">
        <p>© 2026 Ampliscore · Not affiliated with any university</p>
      </div>

      <DeleteAccountModal
        open={showDeleteModal}
        onClose={() => setShowDeleteModal(false)}
      />
    </main>
  );
}
