-- Stage first. Only a committed hard deletion of an Auth account creates work.
begin;
create table public.syllabus_cleanup (
  owner_id uuid primary key,
  closed_at timestamptz not null default now(),
  next_check timestamptz not null default now(),
  lease uuid,
  first_clear timestamptz
);
alter table public.syllabus_cleanup enable row level security;
revoke all on public.syllabus_cleanup from public, anon, authenticated, service_role;

create function public.enqueue_syllabus_cleanup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.syllabus_cleanup(owner_id) values(old.id)
  on conflict (owner_id) do update set closed_at=now(), next_check=now(), lease=null, first_clear=null;
  return old;
end $$;
revoke all on function public.enqueue_syllabus_cleanup() from public, anon, authenticated, service_role;
create trigger enqueue_syllabus_cleanup after delete on auth.users
  for each row execute function public.enqueue_syllabus_cleanup();

-- The worker cannot supply an owner. Skip any UUID currently in use.
-- Failed or interrupted attempts automatically become eligible again.
create function public.claim_syllabus_cleanup() returns table(owner_id uuid, lease uuid)
language sql security definer set search_path = '' as $$
  with due as (
    select q.owner_id from public.syllabus_cleanup q
    where q.next_check <= now()
      and not exists (select from auth.users u where u.id=q.owner_id)
    order by q.next_check, q.closed_at limit 20 for update skip locked
  )
  update public.syllabus_cleanup q set lease=gen_random_uuid(), next_check=now()+interval '1 hour'
    from due where q.owner_id=due.owner_id returning q.owner_id, q.lease
$$;

-- A second clean listing a day later catches uploads already in flight at closure.
create function public.confirm_syllabus_cleanup(ticket uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.syllabus_cleanup
    where lease=ticket and next_check>now() and first_clear<=now()-interval '1 day';
  if found then return true; end if;
  update public.syllabus_cleanup set first_clear=now(), next_check=now()+interval '1 day', lease=null
    where lease=ticket and next_check>now() and first_clear is null;
  return found;
end $$;
revoke all on function public.claim_syllabus_cleanup() from public, anon, authenticated;
revoke all on function public.confirm_syllabus_cleanup(uuid) from public, anon, authenticated;
grant execute on function public.claim_syllabus_cleanup() to service_role;
grant execute on function public.confirm_syllabus_cleanup(uuid) to service_role;
commit;
