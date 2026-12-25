import { Resend } from "resend";
import { createClient } from "@supabase/supabase-js";
import { createHmac } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { sendPushNotifications, dueSoonMessage } from "@/lib/expoPush";

const resend = new Resend(process.env.RESEND_API_KEY || "re_build_placeholder");

function esc(s: unknown) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function reminderHtml(
  firstName: string,
  items: { name: string; course: string; color: string; isExam: boolean }[],
  unsubscribeUrl: string
) {
  const rows = items
    .map(
      (i) => `
      <tr>
        <td style="padding:12px 0;border-bottom:1px solid #F1EFF7;">
          <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
            <tr>
              <td width="10" valign="top" style="padding-top:6px;">
                <div style="width:8px;height:8px;border-radius:4px;background:${esc(i.color)};"></div>
              </td>
              <td style="padding-left:10px;">
                <div style="color:#241A3E;font-size:15px;font-weight:600;">
                  ${i.isExam ? "Exam: " : ""}${esc(i.name)}
                </div>
                <div style="color:#6B6480;font-size:13px;margin-top:2px;">${esc(i.course)}</div>
              </td>
            </tr>
          </table>
        </td>
      </tr>`
    )
    .join("");

  const heading =
    items.length === 1
      ? "One item is due soon"
      : `${items.length} items are due soon`;

  return `
  <div style="background:#F5F3FF;padding:40px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #E5E2EF;border-radius:12px;padding:32px;">

      <p style="font-size:22px;font-weight:600;margin:0 0 4px 0;"><span style="color:#241A3E;">ampli</span><span style="color:#7C3AED;">score</span></p>
      <p style="color:#6B6480;font-size:13px;margin:0 0 26px 0;">Know where you stand.</p>

      <h1 style="color:#241A3E;font-size:20px;margin:0 0 6px 0;">${esc(heading)}, ${esc(firstName)}</h1>
      <p style="color:#5B5470;font-size:14px;line-height:1.6;margin:0 0 18px 0;">
        A heads up so nothing sneaks past you.
      </p>

      <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom:24px;">
        ${rows}
      </table>

      <a href="https://ampliscore.app/calendar" style="display:block;background:#7C3AED;color:#fff;text-decoration:none;font-size:15px;font-weight:600;padding:14px;border-radius:8px;text-align:center;">
        Open your calendar
      </a>

      <p style="color:#5B5470;font-size:13px;line-height:1.6;margin:22px 0 0 0;">
        Once you get a score back, enter it and your GPA updates straight away.
      </p>

      <p style="color:#8E88A3;font-size:11px;line-height:1.6;margin:26px 0 0 0;border-top:1px solid #F1EFF7;padding-top:16px;">
        You are getting this because you set a due date in Ampliscore.
        <a href="${unsubscribeUrl}" style="color:#7C3AED;">Turn off emails</a>
      </p>
    </div>
  </div>`;
}

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  const querySecret = req.nextUrl.searchParams.get("secret");
  const authorised =
    authHeader === `Bearer ${process.env.CRON_SECRET}` ||
    (querySecret && querySecret === process.env.CRON_SECRET);

  if (!process.env.CRON_SECRET || !authorised) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const dryRun = req.nextUrl.searchParams.get("dry") === "1";

  const digestSecret = process.env.DIGEST_SECRET;
  if (!dryRun && !digestSecret) {
    return NextResponse.json({ error: "Reminder configuration incomplete" }, { status: 503 });
  }

  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );

  // Everything ungraded falling inside the next 48 hours. The window is wide
  // on purpose: users are spread across timezones and the job runs once a day,
  // so a tight 24 hour band would silently miss people at the edges.
  // A confirmed timestamp excludes an assignment from future runs.
  const now = new Date();
  const horizon = new Date(now.getTime() + 48 * 60 * 60 * 1000);

  const { data: due, error } = await admin
    .from("assignments")
    .select("id, user_id, course_id, name, due_date, is_exam")
    .eq("completed", false)
    .is("reminder_sent_at", null)
    .gte("due_date", now.toISOString())
    .lte("due_date", horizon.toISOString());

  if (error) {
    return NextResponse.json({ error: "Reminder query failed" }, { status: 500 });
  }

  if (!due || due.length === 0) {
    return NextResponse.json({ sent: 0, message: "Nothing due" });
  }

  // Group by user so somebody with four things due gets one email, not four.
  const byUser = new Map<string, typeof due>();
  for (const row of due) {
    const list = byUser.get(row.user_id) || [];
    list.push(row);
    byUser.set(row.user_id, list);
  }

  const userIds = [...byUser.keys()];
  const courseIds = [...new Set(due.map(d => d.course_id).filter(Boolean))];

  const [{ data: profiles }, { data: courses }, { data: tokens }] = await Promise.all([
    admin.from("profiles").select("id, email, full_name, digest_enabled").in("id", userIds),
    admin.from("courses").select("id, name, color").in("id", courseIds),
    admin.from("push_tokens").select("token, user_id").in("user_id", userIds),
  ]);

  if (!profiles || !courses) {
    return NextResponse.json({ error: "Reminder data unavailable" }, { status: 503 });
  }

  // A student can have more than one device registered.
  const tokensByUser = new Map<string, string[]>();
  for (const row of tokens || []) {
    const list = tokensByUser.get(row.user_id) || [];
    list.push(row.token);
    tokensByUser.set(row.user_id, list);
  }

  const courseById = new Map(courses.map(c => [c.id, c]));
  const results: { user: string; status: string; count: number; pushed?: number }[] = [];

  if (dryRun) {
    return NextResponse.json({
      dryRun: true,
      users: userIds.length,
      assignments: due.length,
      preview: profiles.map(p => ({
        emailEnabled: !!p.email && p.digest_enabled !== false,
        devices: (tokensByUser.get(p.id) || []).length,
        items: (byUser.get(p.id) || []).length,
      })),
    });
  }

  const deadTokens: string[] = [];

  let unconfirmed = 0;
  for (const profile of profiles || []) {
    const rows = byUser.get(profile.id) || [];

    if (!rows.length) continue;
    // Keep the email body and retry key stable across database result ordering.
    rows.sort((a, b) => String(a.id).localeCompare(String(b.id)));
    const ids = rows.map(row => row.id);
    const recordDelivery = async () => {
      const timestamp = new Date().toISOString();
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const saved = await admin.from("assignments")
            .update({ reminder_sent_at: timestamp })
            .eq("user_id", profile.id).in("id", ids).select("id");
          if (!saved.error && saved.data?.length === ids.length) return;
        } catch {
          // Retry only the timestamp write after a lost response.
        }
      }
      unconfirmed += ids.length;
    };

    const items = rows.map(a => {
      const c = courseById.get(a.course_id);
      return {
        name: a.name,
        course: c?.name || "Your course",
        color: c?.color || "#7C3AED",
        isExam: !!a.is_exam,
      };
    });

    // Push is opted into separately: having a token means notifications are on
    // in the app. digest_enabled only governs email, so an unsubscribed student
    // still gets the phone reminder they explicitly turned on.
    let pushed = 0;
    const deviceTokens = tokensByUser.get(profile.id) || [];
    if (deviceTokens.length > 0) {
      const { title, body } = dueSoonMessage(items);
      const outcome = await sendPushNotifications(
        deviceTokens.map((t) => ({ to: t, title, body, data: { screen: "Calendar" } }))
      );
      pushed = outcome.sent;
      deadTokens.push(...outcome.deadTokens);
    }

    // Email is skipped when there's no address or they've unsubscribed, but a
    // successful push still counts as having warned them.
    const emailAllowed = !!profile.email && profile.digest_enabled !== false;

    if (!emailAllowed) {
      if (pushed > 0) {
        await recordDelivery();
        results.push({ user: profile.id, status: "pushed only", count: items.length, pushed });
      } else {
        results.push({
          user: profile.id,
          status: profile.email ? "unsubscribed, no device" : "no email, no device",
          count: rows.length,
        });
      }
      continue;
    }

    const sig = createHmac("sha256", digestSecret!)
      .update(profile.id)
      .digest("hex")
      .slice(0, 32);
    const unsubscribeUrl = `https://ampliscore.app/api/digest/unsubscribe?u=${profile.id}&t=${sig}`;

    const firstName = profile.full_name?.split(" ")[0] || "there";
    const subject =
      items.length === 1
        ? `Due soon: ${items[0].name}`
        : `${items.length} items due soon`;

    const message = {
      from: "Ampliscore <reminders@ampliscore.app>",
      to: profile.email,
      subject,
      html: reminderHtml(firstName, items, unsubscribeUrl),
    };
    const key = createHmac("sha256", digestSecret!)
      .update(JSON.stringify([profile.id, ids, message])).digest("hex");
    let accepted = false;
    try {
      const delivery = await resend.emails.send(message, { idempotencyKey: "reminder-" + key });
      accepted = !delivery.error && !!delivery.data?.id;
    } catch {
      // An identical retry can reuse the provider receipt within its retention window.
    }
    if (accepted || pushed > 0) await recordDelivery();
    results.push({ user: profile.id, status: accepted ? "sent" : "email failed", count: items.length, pushed });

    await new Promise((r) => setTimeout(r, 600));
  }

  // Tokens Apple rejected as dead. Removing them keeps future runs from
  // wasting calls on phones that uninstalled the app.
  if (deadTokens.length > 0) {
    await admin.from("push_tokens").delete().in("token", deadTokens);
  }

  return NextResponse.json({
    sent: results.filter((r) => r.status === "sent").length,
    pushed: results.reduce((n, r) => n + (r.pushed || 0), 0),
    prunedTokens: deadTokens.length,
    assignments: due.length,
    unconfirmed,
    results,
  }, { status: unconfirmed ? 503 : 200 });
}
