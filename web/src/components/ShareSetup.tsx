"use client";
import { useState } from "react";
import { createClient } from "@/lib/supabase";

export default function ShareSetup({ id }: { id: string }) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  if (process.env.NEXT_PUBLIC_SHARE_SETUPS !== "true") return null;
  async function publish(remove: boolean) {
    setBusy(true);
    try {
      const { data, error } = await createClient().rpc("publish_setup", { course: id, remove_link: remove });
      if (error) throw error;
      if (remove) return setMessage("Link revoked.");
      const url = location.origin + "/join/" + data;
      try { await navigator.clipboard.writeText(url); setMessage("Copied " + url); }
      catch { setMessage(url); }
    } catch {
      setMessage(remove ? "Couldn’t revoke the link. Try again before assuming it’s inactive."
        : "Couldn’t publish the link. Check that weights total 100% and try again.");
    }
    finally { setBusy(false); }
  }
  return <details className="mt-4 text-sm">
    <summary className="cursor-pointer font-semibold text-purple-700">Share this syllabus setup</summary>
    <p className="my-2">Anyone with the link can see course details, instructor, category names, weights and exam dates. Check names for private details first. Scores and assignment titles stay private. Publishing updates the existing link. Revoking it stops new copies. Classmates keep courses they already added.</p>
    <button disabled={busy} className="mr-4 font-bold text-purple-700" onClick={() => publish(false)}>Publish and copy link</button>
    <button disabled={busy} onClick={() => publish(true)}>Revoke link</button>
    <p role="status" className="break-all">{message}</p>
  </details>;
}
