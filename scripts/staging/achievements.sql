-- Existing ampliscore-staging only. Run once if achievements is absent.
begin;
create table public.achievements (
  user_id uuid references public.profiles(id) on delete cascade,
  code text check (code in ('first_blood','deans_list','comeback','dialed_in','streak','finisher')),
  earned_at timestamptz not null default now(),
  primary key (user_id, code)
);
alter table public.achievements enable row level security;
revoke all on public.achievements from public, anon, authenticated;
grant select, insert(user_id, code) on public.achievements to authenticated;
create policy read_own_badges on public.achievements for select to authenticated
  using ((select auth.uid()) = user_id);
create policy earn_own_badges on public.achievements for insert to authenticated
  with check ((select auth.uid()) = user_id);
commit;
