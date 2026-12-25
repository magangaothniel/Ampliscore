-- Read-only. Run in the existing staging project with pg_cron installed.
-- No student identifiers, application rows, URLs or job commands in output.
with expiry as (
  select jobid, active, schedule, command from cron.job
  where jobname = 'ampliscore-pass-expiry'
), latest_run as (
  select r.status, r.end_time
  from cron.job_run_details r join expiry e using (jobid)
  where r.end_time is not null
  order by r.end_time desc, r.runid desc limit 1
), required_links(child_table, child_column, parent_table) as (
  values ('public.profiles'::regclass, 'id', 'auth.users'::regclass),
         ('public.courses', 'user_id', 'public.profiles'),
         ('public.grade_categories', 'course_id', 'public.courses'),
         ('public.assignments', 'course_id', 'public.courses'),
         ('public.assignments', 'category_id', 'public.grade_categories'),
         ('public.assignments', 'user_id', 'public.profiles')
)
select
  (select count(*) = 12 and bool_and(relrowsecurity)
     from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'
       and relname in ('profiles','courses','assignments','grade_categories','professor_ratings',
         'achievements','course_setups','setup_copies','syllabus_usage','timed_passes',
         'syllabus_cleanup','public_catalog')) as expected_rls,
  (select count(*) = 3 from pg_trigger where tgenabled in ('O','A') and
    (tgrelid,tgname) in (('auth.users'::regclass,'staging_signup'),
      ('auth.users'::regclass,'enqueue_syllabus_cleanup'),
      ('public.profiles'::regclass,'zzz_referral_month'))) as staging_triggers,
  (select count(*) = 1 and bool_and(active and schedule = '*/5 * * * *'
     and command = 'select public.expire_timed_passes()')
   from expiry) as expiry_configured,
  -- Allow two five-minute intervals. Do not mistake missing history for a failed run.
  coalesce((select case
    when end_time < now() - interval '10 minutes' then 'stale'
    when status = 'succeeded' then 'succeeded'
    else 'unsuccessful' end from latest_run), 'no history') as expiry_last_completed,
  not exists (
    select from required_links l where not exists (
      select from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and c.conkey = array[a.attnum]
      join pg_attribute b on b.attrelid = c.confrelid and c.confkey = array[b.attnum]
      where c.contype = 'f' and c.convalidated and c.confdeltype = 'c'
        and c.conrelid = l.child_table and a.attname = l.child_column
        and c.confrelid = l.parent_table and b.attname = 'id'
    )
  ) as academic_cascades,
  (select count(*) = 1 and bool_and(not a.attnotnull and c.confdeltype = 'n')
   from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and c.conkey = array[a.attnum]
   where c.conrelid = 'public.professor_ratings'::regclass and a.attname = 'user_id'
     and c.contype = 'f' and c.confrelid = 'public.profiles'::regclass) as rating_unlink,
  (select count(*) from public.syllabus_cleanup) as pending,
  (select count(*) from public.syllabus_cleanup where closed_at < now() - interval '48 hours') as overdue;
