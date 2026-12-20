import type { SupabaseClient } from "@supabase/supabase-js";

export type StartingGpa = { prior_gpa: number; prior_credits: number };

type ProfileFields = {
  full_name: string;
  university: string;
  major: string;
  year_of_study: number | null;
};

// A write can succeed with zero matching rows. Only show the GPA returned
// by the saved profile, including any rounding applied by the database.
export async function saveStartingGpa(
  db: SupabaseClient,
  profileId: string,
  prior: StartingGpa | null,
  fields?: ProfileFields,
) {
  const { data: { user }, error: authError } = await db.auth.getUser();
  if (authError || !user || user.id !== profileId) throw new Error("Profile unavailable");

  // Skipping the prompt leaves existing values alone. Clearing both fields
  // on the Profile page explicitly removes the starting GPA.
  const { data, error } = await db.from("profiles").update({
    ...fields,
    ...(prior ?? (fields ? { prior_gpa: null, prior_credits: null } : {})),
    ...(!fields || prior ? { gpa_prompt_seen: true } : {}),
  }).eq("id", profileId).select("id,prior_gpa,prior_credits").single();

  if (error || data?.id !== profileId) throw new Error("Profile update failed");
  if (!prior) return null;
  if (typeof data.prior_gpa !== "number" || typeof data.prior_credits !== "number") {
    throw new Error("Starting GPA unavailable");
  }
  return { prior_gpa: data.prior_gpa, prior_credits: data.prior_credits };
}
