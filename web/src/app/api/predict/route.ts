import { planAccess } from "@/lib/planAccess";
import { azureFeature } from "@/lib/azureServer";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  if (!body) return NextResponse.json({error:"Missing course"}, {status:400});

  // Init Supabase with service role to bypass RLS
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );

  // Get user from auth header
  const authHeader = req.headers.get("authorization");
  if (!authHeader) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: { user }, error: authError } = await supabase.auth.getUser(authHeader.replace("Bearer ", ""));
  if (authError || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // Unverified addresses are what make scripted account creation free, so the
  // endpoints that cost money require a confirmed email.
  if (!user.email_confirmed_at) {
    return NextResponse.json({ error: "Confirm your email address first." }, { status: 403 });
  }

  // Get profile
  const { data: profile } = await supabase.from("profiles").select("is_pro, is_beta, ai_predictions_used, ai_predictions_reset_date").eq("id", user.id).single();
  if (!profile) return NextResponse.json({ error: "Profile not found" }, { status: 404 });

  // Check access
  const access = planAccess(profile);
  if (!access.canPredict) {
    return NextResponse.json({ error: "upgrade_required" }, { status: 403 });
  }

  const now = new Date();
  const currentMonth = now.toISOString().slice(0,7);
  const sameMonth = profile.ai_predictions_reset_date?.slice(0,7) === currentMonth;
  const used = sameMonth ? profile.ai_predictions_used ?? 0 : 0;
  const cap = access.predictionCap;
  if (used >= cap) {
    return NextResponse.json({ error:"limit_reached", used, cap }, {status:429});
  }

  const clean = (v: any, max = 120) =>
    String(v ?? "")
      .replace(/[<>]/g, "")
      .slice(0, max);

  const num = (v: any, lo: number, hi: number, fallback: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
  };

  const cats = Array.isArray(body.categories) ? body.categories.slice(0, 20) : [];
  const catLines = cats
    .map((c: any) => {
      const name = clean(c?.name, 60);
      const weight = num(c?.weight, 0, 100, 0);
      const pct = c?.currentPct === null || c?.currentPct === undefined ? null : num(c.currentPct, 0, 200, 0);
      const done = num(c?.completedCount, 0, 999, 0);
      const left = num(c?.incompleteCount, 0, 999, 0);
      return pct === null
        ? `- ${name} (${weight}% of grade): no grades yet, ${left} assignments remaining`
        : `- ${name} (${weight}% of grade): ${pct.toFixed(1)}% current, ${done} done, ${left} remaining`;
    })
    .join("\n");

  if (!catLines) {
    return NextResponse.json({ error: "No grade categories to analyse." }, { status: 400 });
  }

  const userContent = [
    "<course_data>",
    `Course: ${clean(body.courseName, 80)} ${clean(body.courseCode, 20)}`,
    `Professor: ${clean(body.professor, 80) || "Unknown"}`,
    `Target grade: ${num(body.targetGrade, 0, 100, 90)}%`,
    "Categories:",
    catLines,
    "</course_data>",
  ].join("\n");

  // Keep a local estimate available during rollout and outages, without charging quota.
  function estimate() {
    let points = 0, weight = 0;
    for (const category of cats) {
      if (category?.currentPct == null) continue;
      const w = num(category.weight,0,100,0);
      points += w * num(category.currentPct,0,200,0);
      weight += w;
    }
    const text = weight
      ? "AI is temporarily unavailable. Your weighted average across graded categories is " + (points/weight).toFixed(1) + "%. If your performance stays the same, that is your estimated final grade."
      : "AI is temporarily unavailable. Record a score to see a weighted estimate.";
    return NextResponse.json({ content:[{type:"text",text}], predictions_used:used, cap });
  }
  if (process.env.AZURE_PREDICT_ENABLED !== "true" || !process.env.AMPLISCORE_INTERNAL_KEY) return estimate();

  // Reserve with a compare-and-swap, including the month boundary.
  const reset = sameMonth ? profile.ai_predictions_reset_date : now.toISOString();
  let update = supabase.from("profiles").update({
    ai_predictions_used: used + 1, ai_predictions_reset_date: reset,
  }).eq("id",user.id);
  for (const column of ["ai_predictions_used","ai_predictions_reset_date"] as const) {
    update = profile[column] == null ? update.is(column,null) : update.eq(column,profile[column]);
  }
  const {data: reservation} = await update.select("ai_predictions_reset_date").maybeSingle();
  if (!reservation) return estimate();
  const result = await azureFeature("predict", authHeader, {input:userContent});
  if (!result?.text) {
    await supabase.from("profiles").update({ai_predictions_used:used}).eq("id",user.id)
      .eq("ai_predictions_used",used+1).eq("ai_predictions_reset_date",reservation.ai_predictions_reset_date);
    return estimate();
  }
  return NextResponse.json({ content:[{type:"text",text:result.text}], predictions_used:used+1, cap });
}
