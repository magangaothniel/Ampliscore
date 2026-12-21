"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase";

type Status = "checking" | "guest" | "ready" | "adding" | "limit" | "revoked" | "error";

export default function CopySetup({ slug }: { slug: string }) {
  const [status, setStatus] = useState<Status>("checking");

  useEffect(() => {
    const db = createClient();
    // A student can sign in in another tab while keeping the preview open.
    const { data } = db.auth.onAuthStateChange((event, session) => {
      if (event === "INITIAL_SESSION" || event === "SIGNED_IN" || event === "SIGNED_OUT") {
        setStatus(previous => {
          if (previous === "revoked" || previous === "adding") return previous;
          if (!session?.user) return "guest";
          return previous === "checking" || previous === "guest" ? "ready" : previous;
        });
      }
    });
    return () => data.subscription.unsubscribe();
  }, []);

  async function copy() {
    setStatus("adding");
    try {
      const db = createClient();
      const { data: { user }, error: authError } = await db.auth.getUser();
      if (authError && authError.name !== "AuthSessionMissingError") return setStatus("error");
      if (!user) return setStatus("guest");
      const { data, error } = await db.rpc("copy_setup", { link_id: slug });
      if (error?.message === "Link unavailable") return setStatus("revoked");
      if (error?.message === "Course limit") return setStatus("limit");
      if (error || !data) return setStatus("error");
      location.assign("/courses/" + data);
    } catch {
      setStatus("error");
    }
  }

  if (status === "checking") return <p role="status">Checking your account…</p>;
  if (status === "revoked") return (
    <p role="status">This link is no longer available. Ask your classmate for a new link.</p>
  );
  if (status === "guest") return (
    <div className="space-y-3">
      <p>Sign in or create a free account in a new tab. Then return here to add the course.</p>
      <div className="flex flex-wrap items-center gap-5">
        <Link target="_blank" rel="noopener" href="/register" className="rounded-xl bg-purple-600 px-5 py-3 font-bold text-white">Register free</Link>
        <Link target="_blank" rel="noopener" href="/login" className="font-medium text-purple-700">Sign in</Link>
      </div>
    </div>
  );

  return (
    <div className="space-y-3">
      {status === "limit" && (
        <p role="status">All four free course slots are in use.{" "}
          <Link href="/upgrade" className="font-medium text-purple-700 underline">Upgrade for more courses</Link>
        </p>
      )}
      {status === "error" && <p role="alert">Couldn’t add this setup. Check your connection and try again.</p>}
      <button disabled={status === "adding"} onClick={copy}
        className="rounded-xl bg-purple-600 px-5 py-3 font-bold text-white disabled:opacity-60">
        {status === "adding" ? "Adding…" : "Add to my courses"}
      </button>
    </div>
  );
}
