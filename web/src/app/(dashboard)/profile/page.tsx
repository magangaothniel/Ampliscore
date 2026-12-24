"use client";
import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase";
import DeleteAccountModal from "@/components/DeleteAccountModal";
import { passesEnabled, referralProgress } from "@/lib/planAccess";
import { invalidate } from "@/lib/cache";
import { saveStartingGpa } from "@/lib/startingGpa";
import Avatar from "@/components/Avatar";
import { AVATAR_COLORS, avatarColor } from "@/lib/avatar";
import { isValidPriorGpa, isValidPriorCredits } from "@/lib/gpa";

export default function ProfilePage() {
  const [referralCopied, setReferralCopied] = useState(false);
  const [manualCopy, setManualCopy] = useState(false);
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [profile, setProfile] = useState<any>(null);
  const referred = profile?.referral_count ?? 0;
  const { remaining, message } = referralProgress(referred);
  const referralUrl = (typeof window === "undefined" ? "" : window.location.origin) + "/register?ref=" + encodeURIComponent(profile?.referral_code ?? "");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [successMsg, setSuccessMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [form, setForm] = useState({ full_name: "", university: "", major: "", year_of_study: "", prior_gpa: "", prior_credits: "" });
  const [passwordForm, setPasswordForm] = useState({ newPassword: "", confirmPassword: "" });

  useEffect(() => { fetchProfile(); }, []);

  const fetchProfile = async () => {
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { router.push("/login"); return; }
    const { data } = await supabase.from("profiles").select("*").eq("id", user.id).single();
    setProfile({ ...data, email: user.email });
    setForm({
      full_name: data?.full_name || "",
      university: data?.university || "",
      major: data?.major || "",
      year_of_study: data?.year_of_study?.toString() || "",
      prior_gpa: data?.prior_gpa != null ? String(data.prior_gpa) : "",
      prior_credits: data?.prior_credits != null ? String(data.prior_credits) : "",
    });
    setLoading(false);
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { setErrorMsg("Image must be under 2MB"); return; }
    setUploadingAvatar(true);
    setErrorMsg(""); setSuccessMsg("");
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const ext = file.name.split(".").pop();
    const path = `${user.id}/avatar.${ext}`;
    const { error: uploadError } = await supabase.storage.from("avatars").upload(path, file, { upsert: true });
    if (uploadError) { setErrorMsg("Upload failed. Please try again."); setUploadingAvatar(false); return; }
    const { data: { publicUrl } } = supabase.storage.from("avatars").getPublicUrl(path);
    const avatarUrl = `${publicUrl}?t=${Date.now()}`;
    await supabase.from("profiles").update({ avatar_url: avatarUrl }).eq("id", user.id);
    setProfile((prev: any) => ({ ...prev, avatar_url: avatarUrl }));
    setSuccessMsg("Profile picture updated!");
    setUploadingAvatar(false);
  };

  const handleColorSelect = async (color: string) => {
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    setProfile((prev: any) => ({ ...prev, avatar_color: color }));
    const { error } = await supabase.from("profiles").update({ avatar_color: color }).eq("id", user.id);
    if (error) setErrorMsg("Could not save that colour. Please try again.");
  };

  const handleRemovePhoto = async () => {
    setUploadingAvatar(true);
    setErrorMsg(""); setSuccessMsg("");
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setUploadingAvatar(false); return; }

    // The stored URL carries a cache-busting query string, so the object key is
    // rebuilt from the path rather than parsed back out of the URL.
    const { data: files } = await supabase.storage.from("avatars").list(user.id);
    if (files?.length) {
      await supabase.storage.from("avatars").remove(files.map(f => `${user.id}/${f.name}`));
    }

    const { error } = await supabase.from("profiles").update({ avatar_url: null }).eq("id", user.id);
    if (error) setErrorMsg("Could not remove the photo. Please try again.");
    else {
      setProfile((prev: any) => ({ ...prev, avatar_url: null }));
      setSuccessMsg("Photo removed.");
    }
    setUploadingAvatar(false);
  };

  // Empty is a valid state: it means "not provided", which clears both.
  const priorBothBlank = form.prior_gpa.trim() === "" && form.prior_credits.trim() === "";
  const priorPairValid = isValidPriorGpa(form.prior_gpa) && isValidPriorCredits(form.prior_credits);
  const priorOk = priorBothBlank || priorPairValid;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!priorOk || saving) return;
    setSaving(true);
    setSuccessMsg(""); setErrorMsg("");
    try {
      const prior = priorPairValid
        ? { prior_gpa: Number(form.prior_gpa), prior_credits: Number(form.prior_credits) }
        : null;
      await saveStartingGpa(createClient(), profile.id, prior, {
        full_name: form.full_name,
        university: form.university,
        major: form.major,
        year_of_study: form.year_of_study ? parseInt(form.year_of_study) : null,
      });
      invalidate("profile:" + profile.id);
      setSuccessMsg("Profile updated successfully!");
    } catch {
      setErrorMsg("Failed to save. Please try again.");
    } finally {
      setSaving(false);
    }
  };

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


  if (loading) return (
    <div className="min-h-screen bg-brand-50 flex items-center justify-center">
      <div className="w-6 h-6 border-2 border-purple-600 border-t-transparent rounded-full animate-spin" />
    </div>
  );

  return (
    <main className="max-w-2xl mx-auto px-4 py-8 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-ink-900">Profile</h1>
        <p className="text-sm text-ink-600 mt-1">Manage your personal information</p>
      </div>

      {successMsg && (
        <div className="bg-green-50 border border-green-200 text-green-700 px-4 py-3 rounded-xl text-sm">{successMsg}</div>
      )}
      {errorMsg && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-sm">{errorMsg}</div>
      )}

      {/* Avatar */}
      <div className="bg-white rounded-xl border border-ink-200 shadow-card p-6">
        <h2 className="font-medium text-ink-900 mb-4">Profile picture</h2>
        <div className="flex items-center gap-5">
          <div className="relative">
            <Avatar profile={profile} size={80} className="border-2 border-purple-100" />
            {uploadingAvatar && (
              <div className="absolute inset-0 rounded-full bg-black/40 flex items-center justify-center">
                <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              </div>
            )}
          </div>
          <div className="space-y-2">
            <button onClick={() => fileInputRef.current?.click()}
              disabled={uploadingAvatar}
              className="px-4 py-2 bg-brand-600 text-white text-sm font-medium rounded-lg hover:bg-brand-700 transition-colors disabled:opacity-50">
              {uploadingAvatar ? "Uploading..." : "Upload photo"}
            </button>
            {profile?.avatar_url && (
              <button onClick={handleRemovePhoto} disabled={uploadingAvatar}
                className="px-4 py-2 border border-ink-200 text-ink-900 text-sm font-medium rounded-lg hover:bg-brand-50 transition-colors disabled:opacity-50 ml-2">
                Remove photo
              </button>
            )}
            <p className="text-xs text-ink-400">JPG, PNG or WebP · Max 2MB</p>
            <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleAvatarUpload} />
          </div>
        </div>

        {!profile?.avatar_url && (
          <div className="mt-5 pt-5 border-t border-ink-100">
            <p className="text-sm font-medium text-ink-900 mb-3">Or pick a colour</p>
            <div className="flex flex-wrap gap-2.5">
              {AVATAR_COLORS.map(color => {
                const active = avatarColor(profile) === color;
                return (
                  <button
                    key={color}
                    onClick={() => handleColorSelect(color)}
                    aria-label={`Use ${color} avatar`}
                    aria-pressed={active}
                    style={{ backgroundColor: color }}
                    className={`w-8 h-8 rounded-full transition-transform hover:scale-110 ${active ? "ring-2 ring-offset-2 ring-ink-900" : ""}`}
                  />
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Profile info */}
      <div className="bg-white rounded-xl border border-ink-200 shadow-card p-6">
        <h2 className="font-medium text-ink-900 mb-4">Personal information</h2>
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-ink-900 mb-1.5">Full name</label>
            <input value={form.full_name} onChange={e => setForm(f => ({ ...f, full_name: e.target.value }))}
              className="w-full px-4 py-2.5 rounded-xl border border-ink-200 text-sm focus:outline-none focus:border-brand-600 focus:ring-3 focus:ring-brand-100" placeholder="Your name" />
          </div>
          <div>
            <label className="block text-sm font-medium text-ink-900 mb-1.5">Email</label>
            <input value={profile?.email || ""} disabled
              className="w-full px-4 py-2.5 rounded-xl border border-ink-200 text-sm bg-brand-50 text-ink-400 cursor-not-allowed" />
          </div>
          <div>
            <label className="block text-sm font-medium text-ink-900 mb-1.5">University</label>
            <input value={form.university} onChange={e => setForm(f => ({ ...f, university: e.target.value }))}
              className="w-full px-4 py-2.5 rounded-xl border border-ink-200 text-sm focus:outline-none focus:border-brand-600 focus:ring-3 focus:ring-brand-100" placeholder="e.g. Kansas State University" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-ink-900 mb-1.5">Major</label>
              <input value={form.major} onChange={e => setForm(f => ({ ...f, major: e.target.value }))}
                className="w-full px-4 py-2.5 rounded-xl border border-ink-200 text-sm focus:outline-none focus:border-brand-600 focus:ring-3 focus:ring-brand-100" placeholder="e.g. Computer Science" />
            </div>
            <div>
              <label className="block text-sm font-medium text-ink-900 mb-1.5">Year</label>
              <select value={form.year_of_study} onChange={e => setForm(f => ({ ...f, year_of_study: e.target.value }))}
                className="w-full px-4 py-2.5 rounded-xl border border-ink-200 text-sm focus:outline-none focus:border-brand-600 focus:ring-3 focus:ring-brand-100 bg-white">
                <option value="">Select year</option>
                <option value="1">Freshman</option>
                <option value="2">Sophomore</option>
                <option value="3">Junior</option>
                <option value="4">Senior</option>
                <option value="5">Graduate</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-ink-900 mb-1.5">Starting GPA</label>
            <p className="text-xs text-ink-400 leading-relaxed mb-2">
              What you were carrying into this semester. Ampliscore blends it with
              your current classes so the GPA on your dashboard is your real one.
              Leave both blank if you&apos;d rather not.
            </p>
            <div className="grid grid-cols-2 gap-4">
              <input
                value={form.prior_gpa}
                onChange={e => setForm(f => ({ ...f, prior_gpa: e.target.value }))}
                inputMode="decimal"
                placeholder="GPA, e.g. 3.42"
                className={`w-full px-4 py-2.5 rounded-xl border text-sm focus:outline-none focus:ring-3 focus:ring-brand-100 ${
                  form.prior_gpa !== "" && !isValidPriorGpa(form.prior_gpa)
                    ? "border-bad" : "border-ink-200 focus:border-brand-600"
                }`}
              />
              <input
                value={form.prior_credits}
                onChange={e => setForm(f => ({ ...f, prior_credits: e.target.value }))}
                inputMode="numeric"
                placeholder="Credits, e.g. 45"
                className={`w-full px-4 py-2.5 rounded-xl border text-sm focus:outline-none focus:ring-3 focus:ring-brand-100 ${
                  form.prior_credits !== "" && !isValidPriorCredits(form.prior_credits)
                    ? "border-bad" : "border-ink-200 focus:border-brand-600"
                }`}
              />
            </div>
            {!priorOk && (
              <p className="text-xs text-bad mt-2">
                GPA and credits are needed together. Credits are what weight the GPA.
              </p>
            )}
          </div>
          <button type="submit" disabled={saving || !priorOk}
            className="w-full py-2.5 bg-brand-600 text-white text-sm font-medium rounded-lg hover:bg-brand-700 transition-colors disabled:opacity-50">
            {saving ? "Saving..." : "Save changes"}
          </button>
        </form>
      </div>



      {/* Referral */}
      <div className="bg-white rounded-xl border border-ink-200 shadow-card p-6">
        <h2 className="font-display text-lg font-bold text-ink-900 mb-1">Refer a friend</h2>
        <p className="text-sm text-ink-600 mb-5">
          {message} {passesEnabled && "Each account can earn this reward once."} Your friends can sign up for free.
        </p>

        <div className="mb-5">
          <div className="text-xs font-semibold uppercase tracking-wide text-ink-600 mb-2">
            Your referral link
          </div>
          <div className="flex items-stretch gap-2">
            <div className="flex-1 min-w-0 bg-brand-50 border border-ink-200 rounded-lg px-3 flex items-center">
              <input aria-label="Your referral link" readOnly value={profile?.referral_code ? referralUrl : ""}
                onFocus={event => event.target.select()}
                className="w-full bg-transparent text-sm text-ink-900 font-mono" />
            </div>
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(referralUrl);
                  setManualCopy(false);
                  setReferralCopied(true);
                  setTimeout(() => setReferralCopied(false), 2000);
                } catch {
                  setReferralCopied(false);
                  setManualCopy(true);
                }
              }}
              disabled={!profile?.referral_code}
              className={`h-10 px-4 rounded-lg text-sm font-medium transition-colors flex-shrink-0 ${
                referralCopied
                  ? "bg-good text-white"
                  : "bg-brand-600 text-white hover:bg-brand-700"
              } disabled:opacity-50`}
            >
              {referralCopied ? "Copied" : "Copy link"}
            </button>
          </div>
        </div>

        {manualCopy && <p role="status" className="mb-3 text-sm text-ink-600">Select the link above and copy it manually.</p>}
        <div>
          <div className="flex items-baseline justify-between mb-2">
            <span className="text-sm text-ink-600">
              {remaining ? `${referred} of 3 friends signed up` : `${referred} friends signed up`}
            </span>
            <span className="text-sm font-medium text-ink-900">
              {remaining === 0 ? "Goal reached" : `${remaining} to go`}
            </span>
          </div>
          <div className="flex gap-1.5">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className={`h-2 flex-1 rounded-full ${
                  i < referred ? "bg-brand-600" : "bg-ink-100"
                }`}
              />
            ))}
          </div>
        </div>

      </div>

      {/* Account deletion */}
      <div className="bg-white rounded-xl border border-ink-200 shadow-card p-6">
        <h2 className="font-medium text-ink-900 mb-1">Close account</h2>
        <p className="text-sm text-ink-600 mb-4">Your data belongs to you. Closing your account will permanently delete your courses, grades, and all associated data.</p>
        <button onClick={() => setShowDeleteModal(true)}
          className="border border-ink-200 text-ink-600 px-4 py-2 rounded-xl text-sm font-medium hover:bg-brand-50 transition-colors">
          Close my account
        </button>
      </div>

      {/* Legal */}
      <div className="text-center text-xs text-ink-400 pb-8">
        <p>© 2026 Ampliscore · Not affiliated with any university</p>
      </div>

      {/* Delete Modal */}
      <DeleteAccountModal
        open={showDeleteModal}
        onClose={() => setShowDeleteModal(false)}
      />
    </main>
  );
}
