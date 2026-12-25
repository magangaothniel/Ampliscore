import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { compileFunction } from "node:vm";
import ts from "typescript";
import { stagingDatabase } from "../../../scripts/staging/local-db.mjs";

test("closure stops on billing or storage failure and preserves grades if the Auth transaction rolls back", async t => {
  const db = await stagingDatabase(t);
  const id = randomUUID(), peer = randomUUID(), course = randomUUID(), category = randomUUID();
  const user = { id, email:"student@example.invalid" };
  await db.query("insert into auth.users values ($1,'student@example.invalid','{}'), ($2,'peer@example.invalid','{}')",[id,peer]);
  await db.query("insert into courses(id,user_id,name) values ($1,$2,'Math')",[course,id]);
  await db.query("insert into grade_categories(id,course_id,name,weight) values ($1,$2,'Quiz',100)",[category,course]);
  await db.query("insert into assignments(user_id,course_id,category_id,name,grade) values ($1,$2,$3,'Quiz',95)",[id,course,category]);
  await db.query("insert into professor_ratings(user_id,professor_name,university) values ($1,'Professor','Example')",[id]);
  const avatars = new Set([id+"/avatar.png", peer+"/avatar.jpg"]);
  let billingError = true, storageError = true, attempts = 0;
  const client = {
    auth: {
      getUser: async () => ({data:{user}}),
      admin: { async deleteUser(uid) {
        assert.equal(uid,id);
        attempts++;
        try {
          await db.query("delete from auth.users where id=$1",[uid]);
          return {};
        } catch (error) { return {error}; }
      } },
    },
    storage: { from(bucket) {
      assert.equal(bucket,"avatars");
      return {
        async list(uid) {
          return {data:[...avatars].filter(path => path.startsWith(uid+"/")).map(path => ({
            id:randomUUID(), name:path.split("/")[1],
          }))};
        },
        async remove(paths) {
          if (storageError) return {error:new Error("fixture")};
          for (const path of paths) avatars.delete(path);
          return {};
        },
      };
    } },
    from(table) {
      assert.equal(table,"professor_ratings");
      return { update(values) {
        assert.deepEqual(values,{user_id:null});
        return { eq(field,uid) {
          assert.equal(field,"user_id");
          return db.query("update professor_ratings set user_id=null where user_id=$1",[uid]);
        } };
      } };
    },
  };
  const modules = {
    "next/server":{NextResponse:Response},
    "@supabase/supabase-js":{createClient:()=>client},
    "@/lib/stripeRevenue":{
      findBillingSubscriptions:async () => billingError ? [{id:"fictional"}] : [],
      cancelSubscription:async () => {throw new Error("private provider error");},
    },
  };
  const source = readFileSync(new URL("../../src/app/api/account/delete/route.ts",import.meta.url),"utf8");
  const {outputText} = ts.transpileModule(source,{compilerOptions:{
    module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,
  }});
  const route = {};
  compileFunction(outputText,["require","exports","process"])(key => modules[key],route,{env:{}});
  const post = () => route.POST(new Request("https://example.invalid",{method:"POST",headers:{Authorization:"Bearer fixture"}}));
  assert.equal((await route.POST(new Request("https://example.invalid"))).status,401);
  const billing = await post();
  assert.equal(billing.status,500);
  assert.doesNotMatch(await billing.text(),/private provider/);
  billingError = false;
  assert.equal((await post()).status,503);
  assert.equal(attempts,0);
  storageError = false;
  await db.exec("alter table syllabus_cleanup add constraint simulate_failure check(false)");
  assert.equal((await post()).status,500);
  assert.equal(attempts,1);
  assert.equal((await db.query("select grade::int from assignments")).rows[0].grade,95);
  assert.equal((await db.query("select * from syllabus_cleanup")).rows.length,0);
  await db.exec("alter table syllabus_cleanup drop constraint simulate_failure");
  assert.equal((await post()).status,200);
  assert.deepEqual([...avatars],[peer+"/avatar.jpg"]);
  for (const table of ["assignments","grade_categories","courses"]) {
    assert.equal((await db.query("select 1 from "+table)).rows.length,0);
  }
  assert.deepEqual((await db.query("select id from profiles")).rows,[{id:peer}]);
  assert.deepEqual((await db.query("select user_id from professor_ratings")).rows,[{user_id:null}]);
  assert.deepEqual((await db.query("select owner_id from syllabus_cleanup")).rows,[{owner_id:id}]);
});
