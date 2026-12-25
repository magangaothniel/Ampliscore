-- Run with check-access.cjs in memory. The cron stub records scheduling only.
begin;
do $$
declare
  student uuid := gen_random_uuid();
  recipient uuid := gen_random_uuid();
  subscriber uuid := gen_random_uuid();
  ticket uuid := gen_random_uuid();
  next_ticket uuid := gen_random_uuid();
  provider text;
begin
  insert into profiles(id) values(student),(recipient),(subscriber);
  if not exists(select 1 from cron.jobs where schedule='*/5 * * * *'
      and command='select public.expire_timed_passes()') then
    raise exception 'Missing five-minute expiry schedule';
  end if;

  perform apply_semester_pass(student,'first',now());
  perform apply_semester_pass(student,'first',now()+interval '1 day');
  if (select count(*) from timed_passes where owner_id=student) <> 1
     or not exists(select 1 from timed_passes where owner_id=student and expires_at=now()+interval '4 months')
     or not exists(select 1 from profiles where id=student and is_pro and pro_source='timed') then
    raise exception 'Semester pass or duplicate payment mismatch';
  end if;
  update timed_passes set expires_at=now() where owner_id=student;
  perform expire_timed_passes();
  if exists(select 1 from profiles where id=student and (is_pro or pro_source is not null)) then
    raise exception 'Expired semester pass still active';
  end if;

  update profiles set referral_count=2 where id=recipient;
  if exists(select 1 from profiles where id=recipient and is_pro) then
    raise exception 'Two referrals should not unlock Pro';
  end if;
  update profiles set referral_count=3 where id=recipient;
  update profiles set referral_count=6 where id=recipient;
  if (select count(*) from timed_passes where owner_id=recipient) <> 1
     or not exists(select 1 from timed_passes where owner_id=recipient and expires_at=now()+interval '1 month')
     or not exists(select 1 from profiles where id=recipient and is_pro and pro_source='timed') then
    raise exception 'Referral reward must grant exactly one month';
  end if;
  perform apply_semester_pass(recipient,'after-referral',now());
  update timed_passes set expires_at=now() where owner_id=recipient and receipt like 'referral-%';
  perform expire_timed_passes();
  if not exists(select 1 from profiles where id=recipient and is_pro and pro_source='timed')
     or not exists(select 1 from timed_passes where receipt='after-referral'
       and expires_at=now()+interval '1 month'+interval '4 months') then
    raise exception 'Referral expiry shortened a paid semester';
  end if;
  update timed_passes set expires_at=now() where owner_id=recipient;
  perform expire_timed_passes();
  update profiles set referral_count=7 where id=recipient;
  if exists(select 1 from profiles where id=recipient and is_pro) then
    raise exception 'Expired referral reward was renewed';
  end if;

  foreach provider in array array['apple','stripe'] loop
    update profiles set is_pro=true,pro_source=provider where id=subscriber;
    perform apply_semester_pass(subscriber,provider,now());
    update timed_passes set expires_at=now() where owner_id=subscriber;
    perform expire_timed_passes();
    if not exists(select 1 from profiles where id=subscriber and is_pro and pro_source=provider) then
      raise exception 'Pass expiry changed existing subscription';
    end if;
  end loop;

  perform set_config('request.jwt.claim.sub',subscriber::text,true);
  if syllabus_slot('reserve',ticket) <> 'pro' then raise exception 'Subscriber limited'; end if;
  perform set_config('request.jwt.claim.sub',student::text,true);
  if syllabus_slot('reserve',ticket) <> 'ok' then raise exception 'Free scan unavailable'; end if;
  if syllabus_slot('reserve',next_ticket) <> 'busy' then raise exception 'Second scan started'; end if;
  if syllabus_slot('release',ticket) <> 'ok' then raise exception 'Failed scan not released'; end if;
  if syllabus_slot('reserve',next_ticket) <> 'ok' then raise exception 'No retry after failure'; end if;
  update syllabus_usage set reserved_until=now()-interval '1 second' where owner_id=student;
  if syllabus_slot('commit',next_ticket) <> 'busy' then raise exception 'Expired scan consumed free allowance'; end if;
  if syllabus_slot('reserve',ticket) <> 'ok' then raise exception 'No retry after expiry'; end if;
  if syllabus_slot('commit',ticket) <> 'ok' then raise exception 'Successful scan did not count'; end if;
  if syllabus_slot('reserve',next_ticket) <> 'upgrade' then raise exception 'Free scan limit missed'; end if;
  perform set_config('request.jwt.claim.sub',recipient::text,true);
  if syllabus_slot('reserve',next_ticket) <> 'ok' then raise exception 'Separate student lost allowance'; end if;
end $$;
rollback;
