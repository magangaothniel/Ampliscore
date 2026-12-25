-- Read-only. Run in the existing staging project with pg_cron installed.
-- No student identifiers, application rows, URLs or job commands in output.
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
   from cron.job where jobname = 'ampliscore-pass-expiry') as expiry_configured,
  (select count(*) = 1 and bool_and(not a.attnotnull and c.confdeltype = 'n')
   from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and c.conkey = array[a.attnum]
   where c.conrelid = 'public.professor_ratings'::regclass and a.attname = 'user_id'
     and c.contype = 'f' and c.confrelid = 'public.profiles'::regclass) as rating_unlink,
  (select count(*) from public.syllabus_cleanup) as pending,
  (select count(*) from public.syllabus_cleanup where closed_at < now() - interval '48 hours') as overdue;
