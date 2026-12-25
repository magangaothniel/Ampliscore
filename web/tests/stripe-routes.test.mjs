import test from "node:test";
import assert from "node:assert/strict";
import * as billingPlans from "../src/lib/billingPlans.ts";
import { loadStripeHandler } from "./stripe-handler.mjs";

// Load the real route handlers without importing a provider SDK or reading
// environment settings. All checkout, webhook and profile data is fictional.
function fixture(route, options = {}) {
  const env = {
    NEXT_PUBLIC_APP_URL: "https://example.invalid",
    NEXT_PUBLIC_PASSES: "true",
    STRIPE_PRICE_ID: "monthly-fixture",
    STRIPE_SEMESTER_PRICE_ID: "semester-fixture",
    STRIPE_ANNUAL_PRICE_ID: "annual-fixture",
    ...options.env,
  };
  const calls = [];
  const requestOptions = [];
  const user = options.signedOut ? null : { id: "student", email: "student@example.invalid" };
  const profile = { id: "student", is_pro: false, ...options.profile };
  const db = {
    auth: { getUser: async () => ({ data: { user } }) },
    from(table) {
      assert.equal(table, "profiles");
      const filters = {};
      let changes;
      return {
        update(values) { changes = values; return this; },
        eq(field, value) { filters[field] = value; return this; },
        select() { return this; },
        single() {
          const matches = Object.entries(filters).every(([field, value]) => profile[field] === value);
          if (changes) {
            calls.push({ changes, filters });
            if (matches && !options.writeError && !options.ignoreChange) Object.assign(profile, changes);
          }
          return { data: matches ? profile : null, error: options.writeError };
        },
        then(resolve) { resolve(this.single()); },
      };
    },
    async rpc(name, args) {
      calls.push({ name, args });
      return { error: options.writeError };
    },
  };
  class StripeFixture {
    prices = { retrieve: async id => {
      if (options.lookupFailed) throw new Error("fixture outage");
      const plan = id.split("-")[0];
      const amount = { monthly: 499, semester: 1299, annual: 2499 }[plan];
      return {
        id, active: true, currency: "usd", livemode: false, billing_scheme: "per_unit",
        unit_amount: amount, unit_amount_decimal: String(amount),
        type: plan === "semester" ? "one_time" : "recurring",
        recurring: plan === "semester" ? null : {
          interval: plan === "monthly" ? "month" : "year", interval_count: 1, usage_type: "licensed",
        },
        ...options.price,
      };
    } };
    checkout = { sessions: { create: async (params, settings) => {
      requestOptions.push(settings);
      calls.push(params);
      return { url: "https://checkout.example.invalid" };
    } } };
    webhooks = { constructEvent: body => JSON.parse(body) };
  }
  const modules = {
    "next/server": { NextResponse: Response },
    stripe: StripeFixture,
    "@/lib/billingPlans": billingPlans,
    "@/lib/supabase-server": { createServerSupabaseClient: async () => db },
    "@supabase/supabase-js": { createClient: () => db },
  };
  const handler = loadStripeHandler(route, modules, env);
  const post = body => handler(new Request("https://example.invalid", {
    method: "POST", body: JSON.stringify(body),
  }));
  return { post, calls, profile, requestOptions };
}

test("monthly and annual renew while a semester uses a one-time payment", async () => {
  for (const plan of ["monthly", "semester", "annual"]) {
    const { post, calls } = fixture("checkout");
    assert.equal((await post({ plan })).status, 200);
    assert.equal(calls[0].mode, plan === "semester" ? "payment" : "subscription");
    assert.deepEqual(calls[0].line_items, [{ price: plan + "-fixture", quantity: 1 }]);
    assert.deepEqual(calls[0].metadata, { userId: "student", plan });
  }
});

test("unavailable checkouts do not start a payment", async () => {
  for (const [options, plan, status] of [
    [{ signedOut: true }, "monthly", 401],
    [{ env: { NEXT_PUBLIC_PASSES: "false" } }, "semester", 400],
    [{ env: { STRIPE_ANNUAL_PRICE_ID: "" } }, "annual", 503],
    [{ profile: { is_pro: true } }, "annual", 409],
    [{}, "unknown", 400],
  ]) {
    const { post, calls } = fixture("checkout", options);
    assert.equal((await post({ plan })).status, status);
    assert.equal(calls.length, 0);
  }
});

const event = (object, type = "checkout.session.completed") => ({
  type, created: 1800000000, data: { object },
});
const semester = {
  mode: "payment", id: "checkout-fixture", payment_status: "paid",
  metadata: { plan: "semester", userId: "student" },
};
const annual = {
  mode: "subscription", customer: "customer-fixture", payment_status: "paid",
  metadata: { plan: "annual", userId: "student" },
};

test("delayed semester payment and replay use the same receipt", async () => {
  const { post, calls } = fixture("webhook");
  await post(event({ ...semester, payment_status: "unpaid" }));
  assert.equal(calls.length, 0);
  const paid = event(semester, "checkout.session.async_payment_succeeded");
  assert.equal((await post(paid)).status, 200);
  await post(paid);
  assert.deepEqual(calls[0], {
    name: "apply_semester_pass",
    args: { recipient: "student", checkout_id: semester.id, paid_at: new Date(paid.created * 1000).toISOString() },
  });
  assert.deepEqual(calls[1], calls[0]);
});

test("annual checkout grants Pro and Stripe cancellation respects Apple access", async () => {
  const { post, profile } = fixture("webhook");
  await post(event(annual));
  assert.equal(profile.is_pro, true);
  assert.equal(profile.pro_source, "stripe");
  const cancelled = event({ customer: annual.customer }, "customer.subscription.deleted");
  await post(cancelled);
  assert.equal(profile.is_pro, false);
  Object.assign(profile, { is_pro: true, pro_source: "apple" });
  await post(cancelled);
  assert.equal(profile.is_pro, true);
  assert.equal(profile.pro_source, "apple");
});

test("payment grants ask for redelivery when the database write fails", async () => {
  for (const receipt of [semester, annual]) {
    const { post } = fixture("webhook", { writeError: true });
    assert.equal((await post(event(receipt))).status, 500);
  }
});

test("a paid subscription needs a matching profile before acknowledging the grant", async () => {
  const { post } = fixture("webhook", { profile: { id: "different-student" } });
  assert.equal((await post(event(annual))).status, 500);
});


test("a successful write response alone cannot confirm Pro access", async () => {
  const { post } = fixture("webhook", { ignoreChange: true });
  assert.equal((await post(event(annual))).status, 500);
});

test("expanded Stripe customer records preserve the customer ID on grant and cancellation", async () => {
  const { post, profile } = fixture("webhook");
  const customer = { id: annual.customer };
  assert.equal((await post(event({ ...annual, customer }))).status, 200);
  assert.equal(profile.stripe_customer_id, annual.customer);
  await post(event({ customer }, "customer.subscription.deleted"));
  assert.equal(profile.is_pro, false);
});

test("staging handlers stay closed without test mode and a test key", async () => {
  for (const route of ["checkout", "webhook"]) {
    for (const override of [{ STAGING_BILLING_ENABLED: "false" }, { STAGING_STRIPE_SECRET_KEY: "sk_live_fixture" }]) {
      const { post, calls } = fixture(route, { env: {
        ISOLATED_STAGING: "true", STAGING_BILLING_ENABLED: "true", STAGING_STRIPE_SECRET_KEY: "sk_test_fixture", ...override,
      } });
      assert.equal((await post(event(annual))).status, 404);
      assert.deepEqual(calls, []);
    }
  }
});

test("staging checkout returns to staging and only explicit test events grant access", async () => {
  const env = { ISOLATED_STAGING: "true", STAGING_BILLING_ENABLED: "true",
    STAGING_STRIPE_SECRET_KEY: "sk_test_fixture", NEXT_PUBLIC_APP_URL: "https://ampliscore-staging.vercel.app" };
  const checkout = fixture("checkout", { env });
  assert.equal((await checkout.post({ plan: "semester" })).status, 200);
  for (const url of [checkout.calls[0].success_url, checkout.calls[0].cancel_url]) {
    assert.equal(new URL(url).origin, env.NEXT_PUBLIC_APP_URL);
  }
  const { post, calls, profile } = fixture("webhook", { env });
  for (const livemode of [true, undefined]) {
    assert.equal((await post({ ...event(annual), livemode })).status, 400);
  }
  assert.deepEqual(calls, []);
  assert.equal((await post({ ...event(annual), livemode: false })).status, 200);
  assert.equal(profile.is_pro, true);
});

test("sandbox rejects a mismatched price before starting checkout and recovers after lookup failure", async () => {
  const env = { ISOLATED_STAGING: "true", STAGING_BILLING_ENABLED: "true", STAGING_STRIPE_SECRET_KEY: "sk_test_fixture" };
  for (const plan of ["monthly", "semester", "annual"]) {
    const options = { env, lookupFailed: true };
    const { post, calls } = fixture("checkout", options);
    assert.equal((await post({ plan })).status, 500);
    options.lookupFailed = false;
    const recurring = { interval: plan === "monthly" ? "month" : "year", interval_count: 1, usage_type: "licensed" };
    for (options.price of [
      { active: false }, { currency: "eur" }, { livemode: true }, { unit_amount: 999 },
      { unit_amount_decimal: "499.1" }, { billing_scheme: "tiered" }, { transform_quantity: {} },
      { recurring: { ...recurring, interval: "week" } }, { recurring: { ...recurring, interval_count: 2 } },
      { recurring: { ...recurring, usage_type: "metered" } },
      plan === "semester" ? { type: "recurring", recurring } : { type: "one_time", recurring: null },
    ]) {
      assert.equal((await post({ plan })).status, 503);
    }
    assert.equal(calls.length, 0);
    options.price = {};
    assert.equal((await post({ plan })).status, 200);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].line_items[0].price, plan + "-fixture");
  }
});

test("retries reuse one Stripe key per account, plan and checkout attempt", async () => {
  const {post, requestOptions} = fixture("checkout");
  const attempt = "10101010-1010-4101-8101-101010101010";
  for (const plan of ["annual", "annual", "semester"]) {
    assert.equal((await post({plan, attempt})).status, 200);
  }
  assert.equal(requestOptions[0].idempotencyKey, "checkout-student-annual-" + attempt);
  assert.deepEqual(requestOptions[0], requestOptions[1]);
  assert.notDeepEqual(requestOptions[2], requestOptions[1]);
  assert.equal((await post({plan:"annual", attempt:"invalid"})).status, 400);
  assert.equal(requestOptions.length,3);
});

test("a missing plan, active Pro account or mismatched price cannot create a checkout", async () => {
  for (const [options, body, status] of [
    [{}, {}, 400], [{}, {plan:"constructor"}, 400],
    [{env:{NEXT_PUBLIC_PASSES:"false"},profile:{is_pro:true}}, {plan:"monthly"}, 409],
    [{writeError:true}, {plan:"monthly"}, 409],
    [{price:{unit_amount:499}}, {plan:"annual"}, 503],
    [{price:{type:"recurring"}}, {plan:"semester"}, 503],
  ]) {
    const {post,calls}=fixture("checkout",options);
    assert.equal((await post(body)).status,status);
    assert.equal(calls.length,0);
  }
});

test("settings follows the source of Pro access and never assumes monthly billing", () => {
  const details = (pro_source, staging=false) => billingPlans.billingDetails({is_pro:true, pro_source}, staging);
  assert.equal(details("stripe").portal,true);
  assert.equal(details("stripe",true).portal,false);
  assert.doesNotMatch(details("stripe").detail,/monthly|4\.99/i);
  for (const source of ["apple","grant","timed"]) assert.equal(details(source).portal,false);
  assert.match(details("apple").detail,/App Store/);
  assert.match(details("timed").detail,/does not renew/);
  assert.equal(billingPlans.billingDetails(null,false).title,"Plan unavailable");
  assert.equal(billingPlans.billingDetails({is_pro:false},false).title,"Free plan");
});
