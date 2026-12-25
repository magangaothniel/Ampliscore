// The default invocation prints a local preview and never reads credentials.
import { pathToFileURL } from "node:url";
import { plans, matchesPlan } from "../src/lib/billingPlans.ts";

const labels = {
  monthly: ["Monthly Pro", "STRIPE_PRICE_ID"],
  semester: ["Semester Pass (4 months)", "STRIPE_SEMESTER_PRICE_ID"],
  annual: ["Annual Pro", "STRIPE_ANNUAL_PRICE_ID"],
};

export function catalog() {
  return Object.entries(plans).map(([plan, { cents, interval }]) => ({
    plan,
    setting: labels[plan][1],
    params: {
      lookup_key: `ampliscore_sandbox_${plan}_v1`,
      product_data: { name: "Ampliscore " + labels[plan][0] },
      unit_amount: cents,
      currency: "usd",
      ...(interval ? { recurring: { interval, interval_count: 1, usage_type: "licensed" } } : {}),
    },
  }));
}

function checkPrice(price, entry) {
  if (price.lookup_key !== entry.params.lookup_key || !price.id?.startsWith("price_") ||
      !matchesPlan(price, entry.plan, true)) {
    throw new Error("Unexpected sandbox price for " + entry.plan);
  }
}

export async function prepareSandbox(key, connect) {
  if (!/^sk_test_[A-Za-z0-9]+$/.test(key ?? "")) throw new Error("Dedicated sandbox key required");
  const stripe = connect(key);
  const entries = catalog();
  const existing = await stripe.prices.list({ lookup_keys: entries.map(e => e.params.lookup_key), limit: 10 });
  if (existing.has_more) throw new Error("Unexpected sandbox catalog");
  const prices = new Map();
  // Reject any conflict before the first write. Never transfer a lookup key.
  for (const price of existing.data) {
    const entry = entries.find(e => e.params.lookup_key === price.lookup_key);
    if (!entry || prices.has(entry.setting)) throw new Error("Unexpected sandbox catalog");
    checkPrice(price, entry);
    prices.set(entry.setting, price.id);
  }
  for (const entry of entries) {
    if (prices.has(entry.setting)) continue;
    const price = await stripe.prices.create(entry.params, { idempotencyKey: entry.params.lookup_key });
    checkPrice(price, entry);
    prices.set(entry.setting, price.id);
  }
  return Object.fromEntries(prices);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (!args.length) {
    console.log(JSON.stringify(catalog(), null, 2));
  } else if (args.length === 1 && args[0] === "--apply-sandbox") {
    try {
      const { default: Stripe } = await import("stripe");
      const settings = await prepareSandbox(process.env.STAGING_STRIPE_SECRET_KEY, key => new Stripe(key));
      for (const [name, id] of Object.entries(settings)) console.log(name + "=" + id);
    } catch {
      // Provider errors can contain request details. Keep output safe for logs.
      console.error("Sandbox setup incomplete. Check the sandbox key and existing prices before retrying.");
      process.exitCode = 1;
    }
  } else {
    console.error("Use no arguments for a preview or --apply-sandbox for an approved sandbox.");
    process.exitCode = 1;
  }
}
