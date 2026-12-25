import {readFileSync} from "node:fs";
// Run from the repository root using the temporary PGlite prefix in web/tests/browser/README.md.
import {sql, stagingDatabase} from "./local-db.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
test("bootstrap an empty staging database and exercise app permissions",async t=>{
  const db=await stagingDatabase(t);
  const owner=randomUUID(), peer=randomUUID();
  const one=async (query,args=[]) => (await db.query(query,args)).rows[0];
  await db.query("insert into auth.users values ($1,'student@example.invalid','{}')",[owner]);
  const {referral_code}=await one("select referral_code from profiles where id=$1",[owner]);
  const stripe=randomUUID(), apple=randomUUID();
  for (const id of [peer,stripe,apple]) {
    await db.query("insert into auth.users values ($1,$2,$3)",[id,id+"@example.invalid",JSON.stringify({referred_by:referral_code})]);
  }
  const login=async id=>{
    await db.exec("set role authenticated");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);
  };
  await login(owner);
  assert.deepEqual((await db.query("select is_pro,referral_count from profiles")).rows,[{is_pro:true,referral_count:3}]);
  await db.exec("update profiles set prior_gpa=3.5,terms_accepted=true");
  await assert.rejects(db.exec("update profiles set is_pro=false"),/permission denied/);
  const award="insert into achievements(user_id,code) values ($1,'first_blood') on conflict(user_id,code) do nothing returning code";
  assert.equal((await one(award,[owner])).code,"first_blood");
  assert.equal(await one(award,[owner]),undefined);
  await assert.rejects(db.query(award,[peer]),/row-level security/);
  await assert.rejects(db.exec("delete from achievements"),/permission denied/);
  await assert.rejects(db.exec("update achievements set code='streak'"),/permission denied/);
  const course=randomUUID();
  const draft={name:"Sample",credits:3,year:2027,semester:"Spring",categories:[
    {name:"Tests",weight:100,assignments:[{title:"Midterm",due:"2027-01-03",points:20}]}
  ]};
  await db.query("select save_mobile_syllabus($1,$2)",[course,JSON.stringify(draft)]);
  const {slug}=await one("select publish_setup($1) as slug",[course]);
  await db.exec("set role anon");
  assert.equal((await one("select view_setup($1)->>'name' as name",[slug])).name,"Sample");
  await assert.rejects(db.exec("select * from profiles"),/permission denied/);
  await assert.rejects(db.exec("select * from achievements"),/permission denied/);
  await login(peer);
  for (const table of ["courses","grade_categories","assignments","achievements"]) {
    assert.deepEqual((await db.query("select * from "+table)).rows,[]);
  }
  const copy=async link=>(await one("select copy_setup($1) as id",[link])).id;
  const copied=await copy(slug);
  assert.ok(copied);
  assert.notEqual(copied,course);
  await db.query("insert into courses(user_id,name) select $1,'Other '||n from generate_series(1,3) n",[peer]);
  assert.equal(await copy(slug),copied);
  await login(owner);
  await db.query("select publish_setup($1,true)",[course]);
  const {slug:fresh}=await one("select publish_setup($1) as slug",[course]);
  assert.notEqual(fresh,slug);
  await db.exec("set role anon");
  assert.equal((await one("select view_setup($1) as snapshot",[slug])).snapshot,null);
  await login(peer);
  await assert.rejects(copy(slug),/Link unavailable/);
  await assert.rejects(copy(fresh),/Course limit/);
  assert.equal((await one("select count(*)::int as n from courses")).n,4);
  assert.deepEqual((await db.query(`select g.name,g.weight::int,a.name as exam,a.is_exam,a.grade,a.completed
    from grade_categories g join assignments a on a.category_id=g.id where g.course_id=$1`,[copied])).rows,
    [{name:"Tests",weight:100,exam:"Exam 1",is_exam:true,grade:null,completed:false}]);
  assert.equal((await one("select syllabus_slot('reserve',gen_random_uuid()) as result")).result,"ok");
  await db.exec("reset role");
  await db.query(`insert into professor_ratings(user_id, professor_name, university, rating)
    values ($1,'Professor A','Example',4),($2,'Professor B','Example',5)`,[owner,peer]);
  // Rehearse owner closure in a rollback so the referral checks can use the same fixture.
  await db.exec("begin");
  await db.query("delete from auth.users where id=$1",[owner]);
  assert.equal((await one("select owner_id from syllabus_cleanup")).owner_id,owner);
  assert.equal(await one("select 1 from timed_passes where owner_id=$1",[owner]),undefined);
  await db.exec("set local role anon");
  assert.deepEqual((await db.query("select professor_name,user_id from professor_ratings order by professor_name")).rows,
    [{professor_name:"Professor A",user_id:null},{professor_name:"Professor B",user_id:peer}]);
  assert.equal((await one("select view_setup($1) as snapshot",[fresh])).snapshot,null);
  await login(peer);
  assert.equal((await db.query("delete from professor_ratings where user_id is null returning id")).rows.length,0);
  assert.equal((await one("select name from courses where id=$1",[copied])).name,"Sample");
  assert.equal((await one("select grade from assignments where course_id=$1",[copied])).grade,null);
  await db.exec("rollback");
  assert.equal(await one("select owner_id from syllabus_cleanup"),undefined);
  assert.equal((await one("select user_id from professor_ratings where professor_name='Professor A'")).user_id,owner);
  await db.query("delete from auth.users where id=$1",[peer]);
  assert.equal((await one("select owner_id from syllabus_cleanup")).owner_id,peer);
  const {rows:jobs}=await db.query("select schedule,command from cron.jobs");
  assert.deepEqual(jobs,[{schedule:"*/5 * * * *",command:"select public.expire_timed_passes()"}]);
  // Simulate existing paid subscriptions alongside the referral recipient.
  await db.query("update profiles set is_pro=true,pro_source='stripe' where id=$1",[stripe]);
  await db.query("update profiles set is_pro=true,pro_source='apple' where id=$1",[apple]);
  await db.exec("update timed_passes set expires_at=now()");
  await db.exec(jobs[0].command);
  await login(owner);
  assert.deepEqual(await one("select is_pro,pro_source,referral_count from profiles"),
    {is_pro:false,pro_source:null,referral_count:3});
  await db.exec("reset role");
  await db.query("insert into auth.users values ($1,'fourth@example.invalid',$2)",
    [randomUUID(),JSON.stringify({referred_by:referral_code})]);
  assert.deepEqual(await one("select is_pro,pro_source,referral_count from profiles where id=$1",[owner]),
    {is_pro:false,pro_source:null,referral_count:4});
  assert.deepEqual((await db.query("select pro_source from profiles where is_pro order by pro_source")).rows,
    [{pro_source:"apple"},{pro_source:"stripe"}]);
  assert.equal((await one("select count(*)::int as n from timed_passes")).n,1);
  await assert.rejects(db.exec(sql),/Expected an empty staging project/);
  await db.exec("rollback");
  assert.equal((await one("select count(*)::int as n from profiles")).n,4);
});

test("aggregate readiness report distinguishes configured jobs from missing safeguards", async t => {
  const db = await stagingDatabase(t);
  await db.exec(`create view cron.job as
    select 1 as jobid, job as jobname, schedule, command, true as active from cron.jobs;
    create table cron.job_run_details(jobid int, runid serial, status text, end_time timestamptz)`);
  const query = readFileSync(new URL("readiness.sql", import.meta.url), "utf8");
  const report = async () => (await db.query(query)).rows[0];
  const expected = {expected_rls:true, staging_triggers:true, expiry_configured:true,
    academic_cascades:true, expiry_last_completed:"no history", rating_unlink:true, pending:0, overdue:0};
  assert.deepEqual(await report(), expected);
  await db.exec(`insert into cron.job_run_details(jobid,status,end_time) values
    (1,'succeeded',now()-interval '11 minutes'),(2,'succeeded',now())`);
  assert.equal((await report()).expiry_last_completed, "stale");
  await db.exec(`insert into cron.job_run_details(jobid,status,end_time) values
    (1,'succeeded',now()-interval '4 minutes'),(1,'running',null)`);
  assert.equal((await report()).expiry_last_completed, "succeeded");
  await db.exec(`insert into cron.job_run_details(jobid,status,end_time) values (1,'failed',now());
    alter table public.assignments drop constraint assignments_category_id_fkey;
    update cron.jobs set schedule='0 * * * *';
    alter table public.profiles disable trigger zzz_referral_month;
    alter table public.professor_ratings alter column user_id set not null;
    insert into public.syllabus_cleanup(owner_id,closed_at) values(gen_random_uuid(), now()-interval '49 hours')`);
  assert.deepEqual(await report(), {...expected, staging_triggers:false, expiry_configured:false,
    academic_cascades:false, expiry_last_completed:"unsuccessful", rating_unlink:false, pending:1, overdue:1});
});
