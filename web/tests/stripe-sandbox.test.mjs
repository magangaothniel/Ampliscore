import assert from "node:assert/strict";
import test from "node:test";
import { catalog, prepareSandbox } from "../scripts/stripe-sandbox.mjs";

function fixture() {
  const saved = [];
  const writes = [];
  const prices = {
    async list({lookup_keys}) {
      assert.equal(lookup_keys.length, 3);
      return {data:saved, has_more:false};
    },
    async create(params, {idempotencyKey}) {
      assert.equal(idempotencyKey, params.lookup_key);
      writes.push(params.lookup_key);
      const row = { ...params, id:"price_" + writes.length, livemode:false, active:true,
        billing_scheme:"per_unit", unit_amount_decimal:String(params.unit_amount),
        type:params.recurring ? "recurring" : "one_time" };
      saved.push(row);
      return row;
    },
  };
  return { saved, writes, run: () => prepareSandbox("sk_test_fixture", () => ({prices})) };
}

test("sandbox catalog matches the advertised amounts and can be applied twice", async () => {
  assert.deepEqual(catalog().map(({params}) => [params.unit_amount,params.recurring?.interval]), [
    [499,"month"],[1299,undefined],[2499,"year"],
  ]);
  const f = fixture();
  const first = await f.run();
  assert.deepEqual(first, {STRIPE_PRICE_ID:"price_1",STRIPE_SEMESTER_PRICE_ID:"price_2",STRIPE_ANNUAL_PRICE_ID:"price_3"});
  assert.deepEqual(await f.run(),first);
  assert.equal(f.writes.length,3);
});

test("sandbox resumes partial work and refuses conflicting definitions before writing", async () => {
  const f = fixture();
  await f.run();
  f.saved.pop();
  f.saved[1].livemode = true;
  await assert.rejects(f.run(), /Unexpected sandbox price/);
  f.saved[1].livemode = false;
  f.saved[1].unit_amount = 499;
  await assert.rejects(f.run(), /Unexpected sandbox price/);
  assert.equal(f.writes.length,3);
  f.saved[1].unit_amount = 1299;
  await f.run();
  assert.equal(f.writes.length,4);
  assert.equal(f.writes[3], f.writes[2]);
});

test("missing or non-sandbox credentials stop before provider construction", async () => {
  for (const value of [undefined,"","sk_test_","sk_live_fixture","pk_test_fixture"]) {
    await assert.rejects(prepareSandbox(value, () => assert.fail("provider called")), /sandbox key required/);
  }
});
