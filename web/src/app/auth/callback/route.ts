export async function GET(request: Request) {
  const url = new URL(request.url);
  const target = new URL("/dashboard", url);
  const next = url.searchParams.get("next");
  if (next?.startsWith("/") && !next.startsWith("//")) {
    const candidate = new URL(next, url);
    if (candidate.origin === url.origin) return Response.redirect(candidate, 307);
  }
  return Response.redirect(target, 307);
}
