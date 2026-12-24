import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";

const staging = process.env.ISOLATED_STAGING === "true";
const key = staging ? process.env.STAGING_STRIPE_SECRET_KEY : process.env.STRIPE_SECRET_KEY;
const stripe = new Stripe(key || "sk_test_build_placeholder");

function getAdminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    staging ? process.env.STAGING_SUPABASE_ADMIN_KEY! : process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );
}

export async function POST(req: NextRequest) {
  if (staging && (process.env.STAGING_BILLING_ENABLED !== "true" || !key?.startsWith("sk_test_"))) {
    return new Response(null, { status: 404 });
  }
  const body = await req.text();
  const sig = req.headers.get("stripe-signature")!;

  let event: Stripe.Event;
  try {
    const secret = staging ? process.env.STAGING_STRIPE_WEBHOOK_SECRET : process.env.STRIPE_WEBHOOK_SECRET;
    event = stripe.webhooks.constructEvent(body, sig, secret!);
    if (staging && event.livemode !== false) {
      return NextResponse.json({ error: "Expected a test event" }, { status: 400 });
    }
  } catch {
    return NextResponse.json({ error: "Invalid webhook" }, { status: 400 });
  }

  const supabase = getAdminClient();

  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    const session = event.data.object as Stripe.Checkout.Session;
    const userId = session.metadata?.userId;
    const customerId = typeof session.customer === "string" ? session.customer : session.customer?.id;

    if (session.payment_status === "unpaid") return NextResponse.json({ received: true });
    if (session.mode === "payment") {
      if (userId && session.metadata?.plan === "semester" && session.payment_status === "paid") {
        const { error } = await supabase.rpc("apply_semester_pass", {
          recipient: userId, checkout_id: session.id, paid_at: new Date(event.created * 1000).toISOString(),
        });
        if (error) return NextResponse.json({ error: "Retry grant" }, {status:500});
      }
      return NextResponse.json({received:true});
    }
    if (session.mode === "subscription" && userId && customerId) {
      // A successful update can match zero rows. Confirm the saved entitlement
      // so a missing profile or failed grant still triggers Stripe redelivery.
      const { error, data: profile } = await supabase.from("profiles").update({
        is_pro: true,
        stripe_customer_id: customerId,
        pro_source: "stripe",
      }).eq("id", userId).select("is_pro,pro_source,stripe_customer_id").single();
      if (error || !profile?.is_pro || profile.pro_source !== "stripe" || profile.stripe_customer_id !== customerId) {
        return NextResponse.json({ error: "Retry grant" }, { status: 500 });
      }
    }
  }

  if (event.type === "customer.subscription.deleted") {
    const subscription = event.data.object as Stripe.Subscription;
    const customerId = typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id;
    // Scoped to Stripe-sourced Pro so a user who cancelled here but now
    // subscribes through the App Store keeps their access.
    const {error} = await supabase
      .from("profiles")
      .update({ is_pro: false, pro_source: null })
      .eq("stripe_customer_id", customerId)
      .eq("pro_source", "stripe");
    if (error) return NextResponse.json({error:"Retry cancellation"}, {status:500});
  }

  return NextResponse.json({ received: true });
}
