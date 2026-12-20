import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import { createServerSupabaseClient } from "@/lib/supabase-server";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY || "sk_test_build_placeholder");

export async function POST(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const plan = body?.plan ?? "monthly";
    if (!["monthly", "semester", "annual"].includes(plan) ||
        (plan !== "monthly" && process.env.NEXT_PUBLIC_PASSES !== "true")) {
      return NextResponse.json({ error: "Unknown plan" }, { status: 400 });
    }
    const price = plan === "semester" ? process.env.STRIPE_SEMESTER_PRICE_ID
      : plan === "annual" ? process.env.STRIPE_ANNUAL_PRICE_ID : process.env.STRIPE_PRICE_ID;
    if (!price) return NextResponse.json({error:"Plan unavailable"}, {status:503});
    if (process.env.NEXT_PUBLIC_PASSES === "true") {
      const {data: profile} = await supabase.from("profiles").select("is_pro").eq("id", user.id).single();
      if (!profile || profile.is_pro) return NextResponse.json({error:"Check your existing Pro access before buying."}, {status:409});
    }
    const session = await stripe.checkout.sessions.create({
      customer_email: user.email,
      line_items: [{ price, quantity: 1 }],
      mode: plan === "semester" ? "payment" : "subscription",
      success_url: `${process.env.NEXT_PUBLIC_APP_URL}/upgrade/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${process.env.NEXT_PUBLIC_APP_URL}/upgrade`,
      metadata: { userId: user.id, plan },
    });

    return NextResponse.json({ url: session.url });
  } catch {
    return NextResponse.json({ error: "Checkout unavailable" }, { status: 500 });
  }
}
