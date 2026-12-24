import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import Stripe from "stripe";
import { loadStripeHandler } from "../stripe-handler.mjs";
import { withAccessDb } from "./check-access.cjs";

// Only the Supabase transport is simulated. Keep the grant function, expiry
// job and profile triggers in PostgreSQL, including service_role permissions.
function transport(db) {
  return {
    async rpc(name, args) {
      assert.equal(name, "apply_semester_pass");
      assert.deepEqual(Object.keys(args).sort(), ["checkout_id", "paid_at", "recipient"]);
      try {
        await db.query("select apply_semester_pass($1,$2,$3)", [
          args.recipient, args.checkout_id, args.paid_at,
        ]);
        return { error: null };
      } catch (error) {
        if (error.code !== "23503") throw error;
        return { error };
      }
    },
    from(table) {
      assert.equal(table, "profiles");
      return {
        update(values) {
          const filters = {};
          return {
            eq(key, value) { filters[key] = value; return this; },
            select(fields) {
              assert.equal(fields, "is_pro,pro_source,stripe_customer_id");
              return this;
            },
            async single() {
              assert.deepEqual(Object.keys(filters), ["id"]);
              const { rows } = await db.query(
                "update profiles set is_pro=$1,pro_source=$2,stripe_customer_id=$3 where id=$4 returning *",
                [values.is_pro, values.pro_source, values.stripe_customer_id, filters.id],
              );
              return { data: rows[0], error: null };
            },
            then(resolve, reject) {
              assert.deepEqual(Object.keys(filters).sort(), ["pro_source", "stripe_customer_id"]);
              db.query(
                "update profiles set is_pro=$1,pro_source=$2 where stripe_customer_id=$3 and pro_source=$4",
                [values.is_pro, values.pro_source, filters.stripe_customer_id, filters.pro_source],
              ).then(() => resolve({ error: null }), reject);
            },
          };
        },
      };
    },
  };
}

test("signed Stripe deliveries drive the migrated pass and subscription lifecycle", () => withAccessDb(async db => {
  const secret = randomUUID();
  const post = loadStripeHandler("webhook", {
    stripe: Stripe,
    "next/server": { NextResponse: Response },
    "@supabase/supabase-js": { createClient: () => transport(db) },
  }, { STRIPE_WEBHOOK_SECRET: secret });
  const created = Math.floor(Date.now() / 1000);
  async function deliver(object, type = "checkout.session.completed", expected = 200) {
    const body = JSON.stringify({ type, created, data: { object } });
    const signature = Stripe.webhooks.generateTestHeaderString({ payload: body, secret });
    const response = await post(new Request("https://example.invalid", {
      method: "POST", body, headers: { "stripe-signature": signature },
    }));
    assert.equal(response.status, expected, type);
  }

  const student = randomUUID();
  const delayed = randomUUID();
  await db.exec("grant select,update on profiles to service_role");
  await db.query("insert into profiles(id) values ($1),($2)", [student, delayed]);
  const semester = (userId, id) => ({
    mode: "payment", payment_status: "paid", id, metadata: { userId, plan: "semester" },
  });
  const annual = userId => ({
    mode: "subscription", payment_status: "paid", customer: "customer-" + userId,
    metadata: { userId, plan: "annual" },
  });
  async function access(id, source) {
    const { rows } = await db.query("select is_pro,pro_source from profiles where id=$1", [id]);
    assert.deepEqual(rows, [{ is_pro: source !== null, pro_source: source }]);
  }

  // A student who used the free scan should regain access while paid
  // and return to the same used allowance when their pass expires.
  const ticket = randomUUID();
  async function scan(action, expected) {
    await db.transaction(async tx => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [student]);
      const { rows } = await tx.query("select syllabus_slot($1,$2) as status", [action, ticket]);
      assert.equal(rows[0].status, expected);
    });
  }
  await scan("reserve", "ok");
  await scan("commit", "ok");
  await scan("reserve", "upgrade");
  await db.exec("set role service_role");
  const paid = semester(student, "immediate");
  await deliver(paid);
  await access(student, "timed");
  await scan("reserve", "pro");
  await deliver(paid);
  const later = semester(delayed, "delayed");
  await deliver({ ...later, payment_status: "unpaid" });
  await access(delayed, null);
  await deliver(later, "checkout.session.async_payment_succeeded");
  await deliver(later, "checkout.session.async_payment_succeeded");
  await access(delayed, "timed");
  await deliver(semester(randomUUID(), "missing"), undefined, 500);
  await deliver(annual(randomUUID()), undefined, 500);

  await db.exec("reset role");
  const receipts = await db.query(`
    select receipt,owner_id,expires_at = to_timestamp($1) + interval '4 months' as correct
    from timed_passes order by receipt`, [created]);
  assert.deepEqual(receipts.rows, [
    { receipt: "delayed", owner_id: delayed, correct: true },
    { receipt: "immediate", owner_id: student, correct: true },
  ]);
  await db.exec("set role service_role");
  await deliver(annual(student));
  await access(student, "stripe");
  const cancel = id => deliver({ customer: annual(id).customer }, "customer.subscription.deleted");
  await cancel(student);
  await cancel(student);
  await access(student, "timed");
  await scan("reserve", "pro");
  await deliver(annual(delayed));
  await db.exec("reset role");
  await db.exec("update timed_passes set expires_at=now(); select expire_timed_passes()");
  await access(student, null);
  await access(delayed, "stripe");
  await db.exec("set role service_role");
  await deliver(paid);
  await access(student, null);
  await scan("reserve", "upgrade");
  await cancel(delayed);
  await access(delayed, null);
}));

test("isolated staging processes only test deliveries signed for its own endpoint", () => withAccessDb(async db => {
  const student = randomUUID();
  await db.query("insert into profiles(id) values ($1)", [student]);
  const secret = "whsec_" + randomUUID();
  const env = {
    ISOLATED_STAGING: "true", STAGING_BILLING_ENABLED: "true",
    STAGING_STRIPE_SECRET_KEY: "sk_test_fixture", STAGING_STRIPE_WEBHOOK_SECRET: secret,
    NEXT_PUBLIC_SUPABASE_URL: "https://fictional.supabase.co", STAGING_SUPABASE_ADMIN_KEY: randomUUID(),
  };
  let connections = 0;
  const post = loadStripeHandler("webhook", {
    stripe: Stripe, "next/server": { NextResponse: Response },
    "@supabase/supabase-js": { createClient(url, key) {
      assert.equal(url, env.NEXT_PUBLIC_SUPABASE_URL);
      assert.equal(key, env.STAGING_SUPABASE_ADMIN_KEY);
      connections++;
      return transport(db);
    } },
  }, env);
  async function deliver(livemode, signingSecret) {
    const body = JSON.stringify({ type: "checkout.session.completed", livemode,
      created: Math.floor(Date.now() / 1000), data: { object: {
        mode: "payment", id: "test-receipt", payment_status: "paid", metadata: { userId: student, plan: "semester" },
      } } });
    const signature = Stripe.webhooks.generateTestHeaderString({ payload: body, secret: signingSecret });
    return post(new Request("https://ampliscore-staging.vercel.app/api/stripe/webhook", {
      method: "POST", body, headers: { "stripe-signature": signature },
    }));
  }
  await db.exec("set role service_role");
  assert.equal((await deliver(false, randomUUID())).status, 400);
  assert.equal((await deliver(true, secret)).status, 400);
  assert.equal(connections, 0);
  assert.equal((await deliver(false, secret)).status, 200);
  assert.equal((await deliver(false, secret)).status, 200);
  await db.exec("reset role");
  assert.deepEqual((await db.query("select is_pro,pro_source from profiles")).rows, [{is_pro:true,pro_source:"timed"}]);
  assert.equal((await db.query("select count(*)::int as n from timed_passes")).rows[0].n, 1);
}));
