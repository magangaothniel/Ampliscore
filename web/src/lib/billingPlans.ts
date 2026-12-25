import type Stripe from "stripe";

// Public plan terms. Stripe IDs and provider configuration stay on the server.
export const plans = {
  monthly: { cents: 499, interval: "month" },
  semester: { cents: 1299, interval: null },
  annual: { cents: 2499, interval: "year" },
} as const;

export type Plan = keyof typeof plans;

export function isPlan(value: unknown): value is Plan {
  return typeof value === "string" && Object.hasOwn(plans, value);
}

export function matchesPlan(price: Stripe.Price, plan: Plan, sandbox: boolean) {
  const { cents: amount, interval } = plans[plan];
  if ((sandbox && price.livemode !== false) || !price.active || price.currency !== "usd" ||
      price.billing_scheme !== "per_unit" || price.unit_amount !== amount ||
      price.unit_amount_decimal?.toString() !== String(amount) || price.transform_quantity || price.custom_unit_amount) {
    return false;
  }
  if (!interval) return price.type === "one_time" && !price.recurring;
  const recurring = price.recurring;
  return price.type === "recurring" && recurring?.usage_type === "licensed" &&
    recurring.interval_count === 1 && recurring.interval === interval;
}

export function priceLabel(plan: Plan) {
  return "$" + (plans[plan].cents / 100).toFixed(2);
}

export const passLabels = {
  semester: `Semester Pass · ${priceLabel("semester")} once for 4 months`,
  annual: `Annual Pass · ${priceLabel("annual")}/year`,
};

export type BillingProfile = { is_pro: boolean; pro_source?: string | null };

export function billingDetails(profile: BillingProfile | null, staging: boolean) {
  if (!profile || typeof profile.is_pro !== "boolean") {
    return { title: "Plan unavailable", detail: "Refresh to check your access.", portal: false };
  }
  if (!profile.is_pro) {
    return { title: "Free plan", detail: "Up to 4 courses", portal: false };
  }
  switch (profile.pro_source) {
    case "timed":
      return { title: "Limited-time Pro", detail: "This access ends automatically and does not renew.", portal: false };
    case "grant":
      return { title: "Complimentary Pro", detail: "No recurring charge for this access.", portal: false };
    case "apple":
      return { title: "Pro through Apple", detail: "Manage your subscription in the App Store.", portal: false };
    case "stripe":
      return { title: "Pro subscription", detail: staging
        ? "The billing portal is disabled on staging."
        : "View your price, billing period and renewal date in Stripe.", portal: !staging };
    default:
      // Older Pro accounts can predate the provider column. Retain portal access.
      return { title: "Pro plan", detail: "Check your receipt for billing details.", portal: !staging };
  }
}
