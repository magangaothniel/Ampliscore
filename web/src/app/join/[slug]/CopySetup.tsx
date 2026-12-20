"use client";
import Link from "next/link";
import { useState } from "react";
import { createClient } from "@/lib/supabase";

export default function CopySetup({ slug }: { slug: string }) {
  const [status,setStatus] = useState("");
  async function copy() {
    setStatus("Adding…");
    const db = createClient();
    const { data: { user } } = await db.auth.getUser();
    if (!user) return setStatus("Sign in or register, then return to this link.");
    const { data, error } = await db.rpc("copy_setup",{link_id:slug});
    if (error) return setStatus(error.message === "Course limit" ? "Course limit" : "Couldn’t add this setup. Try again.");
    location.assign("/courses/" + data);
  }
  return <>
    <button disabled={status==="Adding…"} onClick={() => copy().catch(() => setStatus("Check your connection and retry."))}
      className="rounded-xl bg-purple-600 px-5 py-3 font-bold text-white">Add to my courses</button>
    <p role="status">{status}</p>
    {status.startsWith("Sign") && <p className="text-purple-700"><Link target="_blank" href="/login">Sign in</Link> · <Link target="_blank" href="/register">Register free</Link></p>}
    {status==="Course limit" && <Link href="/upgrade">Upgrade for more courses</Link>}
  </>;
}
