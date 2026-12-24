// Initial staging exercises browser Supabase access only. Cron requests
// still arrive on Vercel, but must never start jobs or contact providers.
export function proxy() {
  if (process.env.ISOLATED_STAGING === "true") {
    return new Response(null, { status: 404 });
  }
}

export const config = { matcher: ["/api/:path*", "/beta.html"] };
