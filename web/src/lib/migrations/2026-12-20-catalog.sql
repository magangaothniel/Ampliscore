begin;
create table public.public_catalog (
  school text not null,
  code text not null,
  term text not null,
  title text not null,
  counts jsonb,
  primary key(school,code,term),
  check (counts is null or (jsonb_typeof(counts)='object' and
    counts ?& array['A','B','C','D','F'] and
    counts - array['A','B','C','D','F']='{}'::jsonb))
);
alter table public.public_catalog enable row level security;
revoke all on public.public_catalog from public,anon,authenticated;
grant select on public.public_catalog to anon,authenticated;
grant select,insert,update on public.public_catalog to service_role;
create policy "Published catalog" on public.public_catalog for select to anon,authenticated using (true);
commit;
