import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";

export function syllabusSlot(authorization: string) {
  const ticket = randomUUID();
  const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return async (action: "reserve" | "commit" | "release") => {
    const { data, error } = await db.rpc("syllabus_slot", { action, ticket });
    if (error || !["ok", "pro", "upgrade", "busy"].includes(data)) throw new Error("Quota unavailable");
    return data as string;
  };
}
