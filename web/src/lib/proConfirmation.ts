import type { SupabaseClient } from "@supabase/supabase-js";

export type Confirmation = "active" | "signed-out" | "pending";

// Read only the current account's entitlement. A checkout redirect alone
// cannot confirm payment or change the account's access.
export async function checkProAccess(db: SupabaseClient): Promise<Confirmation> {
  try {
    const { data: { user }, error } = await db.auth.getUser();
    if (!user) return error && error.name !== "AuthSessionMissingError" ? "pending" : "signed-out";
    if (error) return "pending";
    const profile = await db.from("profiles").select("is_pro").eq("id", user.id).single();
    return !profile.error && profile.data?.is_pro === true ? "active" : "pending";
  } catch {
    return "pending";
  }
}
