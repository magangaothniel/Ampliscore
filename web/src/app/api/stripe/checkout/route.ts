import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import { isPlan, matchesPlan, plans } from "@/lib/billingPlans";
import { createServerSupabaseClient } from "@/lib/supabase-server";

const staging = process.env.ISOLATED_STAGING === "true";
const key = staging ? process.env.STAGING_STRIPE_SECRET_KEY : process.env.STRIPE_SECRET_KEY;
const stripe = new Stripe(key || "sk_test_build_placeholder");

export async function POST(req: NextRequest) {
  if (staging && (process.env.STAGING_BILLING_ENABLED !== "true" || !key?.startsWith("sk_test_"))) {
    return new Response(null, { status: 404 });
  }
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await req.json().catch(() => null);
    const plan: unknown = body?.plan;
    const passes = process.env.NEXT_PUBLIC_PASSES === "true";
    if (!isPlan(plan) || (plan !== "monthly" && !passes)) {
      return NextResponse.json({ error: "Unknown plan" }, { status: 400 });
    }
    // Old clients supplied just the plan. New clients reuse a UUID on a lost response.
    const attempt = body.attempt;
    if (attempt !== undefined && (typeof attempt !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(attempt))) {
      return NextResponse.json({ error: "Invalid checkout attempt" }, { status: 400 });
    }
    const price = plan === "semester" ? process.env.STRIPE_SEMESTER_PRICE_ID
      : plan === "annual" ? process.env.STRIPE_ANNUAL_PRICE_ID : process.env.STRIPE_PRICE_ID;
    if (!price) return NextResponse.json({ error: "Plan unavailable" }, { status: 503 });
    const { data: profile, error } = await supabase.from("profiles").select("is_pro").eq("id", user.id).single();
    if (error || profile?.is_pro !== false) {
      return NextResponse.json({ error: "Check your existing Pro access before buying." }, { status: 409 });
    }
    if ((staging || passes) && !matchesPlan(await stripe.prices.retrieve(price), plan, staging)) {
      return NextResponse.json({
        error: staging ? "Check the sandbox price settings for this plan." : "This plan is temporarily unavailable.",
      }, { status: 503 });
    }
    const session = await stripe.checkout.sessions.create({
      customer_email: user.email,
      line_items: [{ price, quantity: 1 }],
      mode: plans[plan].interval ? "subscription" : "payment",
      success_url: `${process.env.NEXT_PUBLIC_APP_URL}/upgrade/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${process.env.NEXT_PUBLIC_APP_URL}/upgrade`,
      metadata: { userId: user.id, plan },
    }, attempt ? { idempotencyKey: `checkout-${user.id}-${plan}-${attempt}` } : undefined);

    if (!session.url) return NextResponse.json({ error: "Checkout unavailable" }, { status: 503 });
    return NextResponse.json({ url: session.url });
  } catch {
    return NextResponse.json({ error: "Checkout unavailable" }, { status: 500 });
  }
}
