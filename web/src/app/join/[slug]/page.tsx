import Link from "next/link";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import CopySetup from "./CopySetup";

export const metadata = { title: "Shared syllabus setup", robots: { index: false, follow: false } };

export default async function Join({ params }: { params: Promise<{slug:string}> }) {
  const { slug } = await params;
  const unavailable = <main className="p-10">This shared setup is unavailable. <Link href="/">Go home</Link></main>;
  if (process.env.NEXT_PUBLIC_SHARE_SETUPS !== "true" || !/^[a-f0-9-]{36}$/i.test(slug)) return unavailable;
  const db = await createServerSupabaseClient();
  const { data } = await db.rpc("view_setup", { link: slug });
  if (!data) return unavailable;
  return <main className="mx-auto max-w-xl space-y-5 px-5 py-12">
    <Link href="/" className="font-bold text-purple-700">Ampliscore</Link>
    <h1 className="text-3xl font-bold">{data.name}</h1>
    <p>{data.code} · {data.professor} · {data.semester} {data.year} · {data.credits} credits</p>
    {data.categories.map((c: {name:string;weight:number;exams:string[]}, i:number) =>
      <div className="rounded-xl bg-purple-50 p-4" key={i}>{c.name} · {c.weight}%
        {c.exams.map((date,j) => <p key={j}>Exam · {new Date(date).toLocaleDateString("en-US",{timeZone:"America/Chicago"})} CT</p>)}
      </div>)}
    <CopySetup slug={slug} />
  </main>;
}
