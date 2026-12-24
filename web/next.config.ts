import type { NextConfig } from "next";

const productionDb = "https://zykldxurxazvcatvfxkd.supabase.co";
const db = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const SUPABASE = db ? new URL(db).origin : productionDb;
// A separate Vercel project's main branch is also labeled "production".
const staging = process.env.AMPLISCORE_STAGING === "true" ||
  Boolean(process.env.VERCEL && db && SUPABASE !== productionDb);
if (staging) {
  if (!db || SUPABASE === productionDb || !/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(SUPABASE) ||
      !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()) {
    throw new Error("Staging requires a separate hosted Supabase project and public key.");
  }
  for (const name of ["CRON_SECRET", "SUPABASE_SERVICE_ROLE_KEY", "RESEND_API_KEY",
    "STRIPE_SECRET_KEY", "AMPLISCORE_INTERNAL_KEY", "NEXT_PUBLIC_AZURE_API_URL"]) {
    if (process.env[name]) throw new Error(`Remove ${name} for isolated staging.`);
  }
}
const realtime = SUPABASE.replace(/^http/, "ws");
const azureApi = staging ? "" : process.env.NEXT_PUBLIC_AZURE_API_URL?.trim() ||
  (process.env.VERCEL_ENV === "production"
    ? "https://ca-ampliscore-api.delightfulmoss-f563e496.centralus.azurecontainerapps.io"
    : "");
const azureOrigin = azureApi ? new URL(azureApi).origin : "";

// Scripts stay 'unsafe-inline' because Next injects inline hydration scripts.
// Locking that down needs nonces and middleware, which is a bigger change than
// it is worth right now. The directives that actually stop clickjacking, plugin
// injection and base-tag hijacking are all strict.
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: https://lh3.googleusercontent.com ${SUPABASE}`,
  "font-src 'self' data:",
  `connect-src 'self' ${SUPABASE} ${azureOrigin} ${realtime} ${staging ? "" : "https://api.anthropic.com https://api.stripe.com"}`,
  "frame-src https://js.stripe.com https://hooks.stripe.com",
  "form-action 'self' https://checkout.stripe.com https://accounts.google.com",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "upgrade-insecure-requests",
].join("; ");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  env: { ISOLATED_STAGING: String(staging), NEXT_PUBLIC_AZURE_API_URL: azureApi },

  async redirects() {
    return [
      { source: "/wishlist", destination: "/waitlist", permanent: false },
      { source: "/join", destination: "/waitlist", permanent: false },
    ];
  },

  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          ...(staging ? [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] : []),
          { key: "Content-Security-Policy", value: csp },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
          },
          { key: "X-DNS-Prefetch-Control", value: "on" },
        ],
      },
    ];
  },
};

export default nextConfig;
