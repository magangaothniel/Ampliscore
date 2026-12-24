// Keep jobs and unrelated providers off even during the Stripe rehearsal.
export function proxy(request: Request) {
  if (process.env.ISOLATED_STAGING !== "true") return;
  if (process.env.STAGING_BILLING_ENABLED === "true" && request.method === "POST") {
    const { origin, pathname } = new URL(request.url);
    if (origin === "https://ampliscore-staging.vercel.app" &&
        (pathname === "/api/stripe/checkout" || pathname === "/api/stripe/webhook")) return;
  }
  return new Response(null, { status: 404 });
}

export const config = { matcher: ["/api/:path*", "/beta.html"] };
