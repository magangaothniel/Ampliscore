import { courseGrade, semesterGpa, type GradeAssignment, type GradeCategory } from "@/lib/gpa";
import { isCurrentTerm } from "@/lib/terms";
import { NextRequest, NextResponse } from "next/server";
import { Resend } from "resend";
import { createHmac } from "crypto";
import { createClient } from "@supabase/supabase-js";
import { weeklyDigestEmail } from "@/lib/emailTemplate";

const resend = new Resend(process.env.RESEND_API_KEY || "re_build_placeholder");

function getAdminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );
}

type Course = {
  id: string;
  name: string;
  credits: number | null;
  semester: string | null;
  year: number | null;
};
type Assignment = GradeAssignment & { course_id: string };
type Category = GradeCategory & { course_id: string };

export async function POST(req: NextRequest) {
  try {
    const { secret, userId, action, cursor, day } = await req.json();
    if (!process.env.DIGEST_SECRET || secret !== process.env.DIGEST_SECRET) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const queued = action === "deliver";
    if (action && process.env.AZURE_DIGEST_ENABLED !== "true") {
      return NextResponse.json({error:"Queue disabled"},{status:503});
    }
    const supabase = getAdminClient();
    if (action === "page") {
      let query = supabase.from("profiles").select("id").or("digest_enabled.is.null,digest_enabled.eq.true")
        .order("id").limit(100);
      if (cursor) query = query.gt("id",cursor);
      const {data,error} = await query;
      if (error) return NextResponse.json({error:"Paging failed"},{status:503});
      const ids = data.map(row=>row.id);
      return NextResponse.json({ids,next:ids.length===100 ? ids.at(-1) : null});
    }
    if ((action && !queued) || (queued && (!userId || !/^\d{4}-\d{2}-\d{2}$/.test(day)))) {
      return NextResponse.json({error:"Invalid job"},{status:400});
    }

    let profilesQuery = supabase.from("profiles").select("*");
    if (userId) profilesQuery = profilesQuery.eq("id",userId);
    const {data:profiles,error:profileError} = await profilesQuery;
    if (profileError) throw profileError;
    if (queued && profiles[0]?.digest_enabled === false) return NextResponse.json({success:true});
    if (!profiles.length) return NextResponse.json({success:true,results:[]});
    const emails = new Map<string,string>();
    if (userId) {
      const {data,error} = await supabase.auth.admin.getUserById(userId);
      if (error) throw error;
      if (data.user.email) emails.set(userId,data.user.email);
    } else {
      for (let page=1;;page++) {
        const {data,error} = await supabase.auth.admin.listUsers({page,perPage:200});
        if (error) throw error;
        for (const u of data.users) if (u.email) emails.set(u.id,u.email);
        if (data.users.length < 200) break;
      }
    }
    const mergedProfiles = profiles.map(p=>({...p,email:emails.get(p.id)}));
    const results = [];
    let coursesQuery = supabase.from("courses").select("id,name,user_id,credits,semester,year");
    let assignmentsQuery = supabase.from("assignments").select("user_id,course_id,category_id,grade,max_grade,completed");
    if (userId) {
      coursesQuery = coursesQuery.eq("user_id",userId);
      assignmentsQuery = assignmentsQuery.eq("user_id",userId);
    }
    const {data:allCourses,error:coursesError} = await coursesQuery;
    if (coursesError) throw coursesError;
    let catsQuery = supabase.from("grade_categories").select("id,course_id,weight");
    if (userId) catsQuery = catsQuery.in("course_id",allCourses.map(c=>c.id));
    const {data:allCats,error:catsError} = await catsQuery;
    const {data:allAssigns,error:assignError} = await assignmentsQuery;
    if (catsError || assignError) throw new Error("Incomplete digest data");

    const termDate = queued ? new Date(day + "T12:00:00") : new Date();
    const coursesByUser = new Map<string, Course[]>();
    for (const c of allCourses || []) {
      if (!isCurrentTerm(c.semester, c.year, termDate)) continue;
      const list = coursesByUser.get(c.user_id) || [];
      list.push(c);
      coursesByUser.set(c.user_id, list);
    }
    const assignsByUser = new Map<string, Assignment[]>();
    for (const a of allAssigns || []) {
      const list = assignsByUser.get(a.user_id) || [];
      list.push(a);
      assignsByUser.set(a.user_id, list);
    }

    for (const profile of mergedProfiles) {
      try {
        const courses = coursesByUser.get(profile.id) || [];
        const assigns = assignsByUser.get(profile.id) || [];
        const liveCourses = courses.map(course => {
          const cats = (allCats || []).filter((c: Category) => c.course_id === course.id);
          const completed = assigns.filter(a => a.course_id === course.id && a.completed);
          const grade = completed.length ? courseGrade(cats, completed) : null;
          return { name: course.name, grade, credits: course.credits };
        });
        const { gpa } = semesterGpa(liveCourses.map(c => ({
          current_grade: c.grade, hasGrades: c.grade !== null, credits: c.credits,
        })));
        const atRisk = liveCourses.flatMap(c =>
          c.grade !== null && c.grade < 70 ? [{ name: c.name, grade: c.grade }] : []
        );
        const firstName = profile.full_name?.split(" ")[0] || "there";
        const email = profile.email;

        if (!email) { results.push({ id: profile.id, status: "skipped - no email" }); continue; }

        if (profile.digest_enabled === false) {
          results.push({ id: profile.id, status: "skipped - unsubscribed" });
          continue;
        }

        const sig = createHmac("sha256", process.env.DIGEST_SECRET || "")
          .update(profile.id)
          .digest("hex")
          .slice(0, 32);
        const unsubscribeUrl = `https://ampliscore.app/api/digest/unsubscribe?u=${profile.id}&t=${sig}`;

        const html = weeklyDigestEmail({ firstName, gpa, atRiskCourses: atRisk, courses: liveCourses, unsubscribeUrl });

        const { error } = await resend.emails.send({
          from: "Ampliscore <digest@ampliscore.app>",
          to: email,
          subject: gpa === null ? "Your weekly grade summary" : `Your weekly grade summary — GPA: ${gpa.toFixed(2)}`,
          html,
        }, queued ? {idempotencyKey: `weekly-${day}-${profile.id}`} : undefined);

        if (error) {
          results.push({ id: profile.id, status: "failed", error });
        } else {
          results.push({ id: profile.id, status: "sent", email });
        }
      } catch (err) {
        results.push({ id: profile.id, status: "error", error: String(err) });
      }
    }

    if (queued) {
      const failed = results.some(r=>r.status==="failed" || r.status==="error");
      return NextResponse.json({success:!failed},{status:failed ? 503 : 200});
    }
    return NextResponse.json({ success: true, results });
  } catch {
    return NextResponse.json({ error: "Digest unavailable" }, { status: 500 });
  }
}
