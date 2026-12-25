import { createClient } from "./supabase";
import { invalidate } from "./cache";
import { courseGrade } from "./gpa";
import { persistCourseGrade } from "./achievements";

// A retry only recomputes the average. It never repeats the assignment write.
export async function syncAverage(id: string): Promise<boolean> {
  try {
    const db = createClient();
    const [categories, assignments] = await Promise.all([
      db.from("grade_categories").select("*").eq("course_id", id),
      db.from("assignments").select("*").eq("course_id", id),
    ]);
    if (!categories.data || !assignments.data) return false;
    return await persistCourseGrade(db, id, courseGrade(categories.data, assignments.data));
  } catch {
    return false;
  } finally {
    invalidate("courses");
    invalidate("categories");
    invalidate("assignments");
  }
}
