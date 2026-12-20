-- Requires the existing protected profiles, referral counter and pro_source migration.
begin;
create table public.syllabus_usage (
  owner_id uuid primary key references public.profiles on delete cascade,
  used boolean not null default false,
  reservation uuid,
  reserved_until timestamptz
);
alter table public.syllabus_usage enable row level security;
revoke all on public.syllabus_usage from public,anon,authenticated;

-- The authenticated caller can only spend their own allowance. A disconnected
-- parser leaves a short lease. A successful response requires a valid lease.
create function public.syllabus_slot(action text, ticket uuid) returns text
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); row_data public.syllabus_usage;
begin
  if uid is null or ticket is null then raise exception 'Missing identity'; end if;
  if exists(select 1 from public.profiles where id=uid and is_pro) then return 'pro'; end if;
  insert into public.syllabus_usage(owner_id) values(uid) on conflict do nothing;
  select * into row_data from public.syllabus_usage where owner_id=uid for update;
  if row_data.used then return 'upgrade'; end if;
  if action='reserve' then
    if row_data.reserved_until>clock_timestamp() then return 'busy'; end if;
    update public.syllabus_usage set reservation=ticket,reserved_until=clock_timestamp()+interval '5 minutes' where owner_id=uid;
  elsif action in ('release','commit') and row_data.reservation=ticket then
    -- A delayed parser may release its lease but must not spend an expired one.
    if action='commit' and (row_data.reserved_until is null or row_data.reserved_until<=clock_timestamp()) then
      return 'busy';
    end if;
    update public.syllabus_usage set reservation=null,reserved_until=null,used=(action='commit') where owner_id=uid;
  else return 'busy';
  end if;
  return 'ok';
end $$;
revoke all on function public.syllabus_slot(text,uuid) from public,anon;
grant execute on function public.syllabus_slot(text,uuid) to authenticated;

create table public.timed_passes (
  receipt text primary key,
  owner_id uuid not null references public.profiles on delete cascade,
  expires_at timestamptz not null
);
create index timed_pass_owner on public.timed_passes(owner_id,expires_at);
alter table public.timed_passes enable row level security;
revoke all on public.timed_passes from public,anon,authenticated;

create function public.apply_semester_pass(recipient uuid, checkout_id text, paid_at timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare start_at timestamptz;
begin
  perform 1 from public.profiles where id=recipient for update;
  select greatest(paid_at,max(expires_at)) into start_at from public.timed_passes where owner_id=recipient;
  insert into public.timed_passes values(checkout_id,recipient,start_at+interval '4 months')
    on conflict do nothing;
  if found and start_at+interval '4 months'>now() then
    update public.profiles set is_pro=true,pro_source='timed' where id=recipient and not coalesce(is_pro,false);
  end if;
end $$;
revoke all on function public.apply_semester_pass(uuid,text,timestamptz) from public,anon,authenticated;
grant execute on function public.apply_semester_pass(uuid,text,timestamptz) to service_role;

-- Run after the existing profile field protection trigger. Keep prior grants.
create function public.referral_month() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.referral_count > coalesce(old.referral_count,0) and new.referral_count>=3 then
    if coalesce(old.referral_count,0)<3 then
      insert into public.timed_passes values('referral-'||new.id,new.id,now()+interval '1 month')
        on conflict do nothing;
    end if;
    new.is_pro:=old.is_pro;
    new.pro_source:=old.pro_source;
  end if;
  if not coalesce(new.is_pro,false) and exists(
    select 1 from public.timed_passes where owner_id=new.id and expires_at>now()
  ) then new.is_pro:=true; new.pro_source:='timed'; end if;
  return new;
end $$;
create trigger zzz_referral_month before update of referral_count,is_pro on public.profiles
  for each row execute function public.referral_month();

create function public.expire_timed_passes() returns void language sql security definer set search_path='' as $$
  update public.profiles p set is_pro=false,pro_source=null where p.pro_source='timed'
    and not exists(select 1 from public.timed_passes where owner_id=p.id and expires_at>now())
$$;
revoke all on function public.expire_timed_passes() from public,anon,authenticated;
-- Enable Supabase Cron before installing.
select cron.schedule('ampliscore-pass-expiry','*/5 * * * *','select public.expire_timed_passes()');
commit;
