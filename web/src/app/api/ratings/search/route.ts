import { azureFeature } from "@/lib/azureServer";

export async function POST(request: Request) {
  const auth = request.headers.get("authorization");
  if (process.env.NEXT_PUBLIC_AZURE_SEARCH !== "true" || !auth?.startsWith("Bearer ")) return Response.json([]);
  const body = await request.json().catch(() => null);
  const query = typeof body?.query === "string" ? body.query.trim().slice(0,80) : "";
  if (query.length < 2) return Response.json([]);
  const results = await Promise.all(["search","autocomplete"].map(mode => azureFeature("search",auth,{query,mode})));
  return Response.json([...new Set(results.flatMap(r => r?.suggestions ?? []))].slice(0,10));
}
