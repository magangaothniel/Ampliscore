import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import {
  cancelSubscription,
  findBillingSubscriptions,
  getBillingDisclosure,
} from "@/lib/stripeRevenue";

async function authenticate(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) return null;

  const anonClient = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
  const { data, error } = await anonClient.auth.getUser(authHeader.slice(7));
  if (error || !data.user) return null;
  return data.user;
}

/**
 * Tells the confirmation screen whether deleting will cancel a paid
 * subscription, so the user is told before they commit rather than after.
 * Deletion is never blocked on this — see the note in POST.
 */
export async function GET(req: NextRequest) {
  const user = await authenticate(req);
  if (!user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }
  return NextResponse.json(await getBillingDisclosure(user.email));
}

export async function POST(req: NextRequest) {
  const user = await authenticate(req);
  if (!user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );

  const uid = user.id;

  // Cancel any active Stripe subscription first. If this fails outright
  // (Stripe API/network error), abort before touching any data — better to
  // leave the account intact than delete it while still billing the person.
  // No customer or no active subscription is a normal no-op, not a failure.
  //
  // Deliberately NOT blocking deletion when a subscription exists. Forcing the
  // user out to the billing portal first splits one atomic action across two
  // systems, and anyone who abandons halfway is left with a live account they
  // asked to have deleted. Cancelling here is the safer order.
  try {
    for (const sub of await findBillingSubscriptions(user.email)) {
      await cancelSubscription(sub.id);
    }
  } catch {
    return NextResponse.json({ error: "Could not confirm subscription cancellation. Please retry." }, { status: 500 });
  }

  // Supabase Auth cannot delete an owner with remaining storage objects.
  // Always re-list from the beginning after removing a batch.
  try {
    const avatars = admin.storage.from("avatars");
    for (let batch = 0; ; batch++) {
      const { data: files, error } = await avatars.list(uid, { limit: 100 });
      if (error || !files) throw new Error();
      if (!files.length) break;
      if (batch >= 10 || files.some(file => !file.id || file.name.includes("/"))) throw new Error();
      const removed = await avatars.remove(files.map(file => uid + "/" + file.name));
      if (removed.error) throw new Error();
    }
  } catch {
    return NextResponse.json({ error: "Could not clear profile pictures. Please retry." }, { status: 503 });
  }

  // Keep this explicit unlink until every deployment has the SET NULL migration.
  // On legacy schemas a cascading delete could otherwise remove published ratings.
  const { error: ratingsError } = await admin.from("professor_ratings")
    .update({ user_id: null }).eq("user_id", uid);
  if (ratingsError) {
    return NextResponse.json({ error: "Could not unlink ratings. Please contact support." }, { status: 500 });
  }

  // The profile, courses, categories and assignments cascade from auth.users.
  // A failed cleanup trigger must roll back all academic deletes together.
  const { error: authError } = await admin.auth.admin.deleteUser(uid);
  if (authError) {
    return NextResponse.json({ error: "Account closure failed. Please retry or contact support." }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
