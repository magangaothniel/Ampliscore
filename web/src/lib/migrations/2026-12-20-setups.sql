begin;
create table public.course_setups (
  slug uuid primary key default gen_random_uuid(),
  source uuid not null unique references public.courses on delete cascade,
  snapshot jsonb not null
);
alter table public.course_setups enable row level security;
revoke all on public.course_setups from public, anon, authenticated;

create function public.publish_setup(course uuid, remove_link boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare owner_id uuid := auth.uid(); result uuid; payload jsonb;
begin
  perform 1 from public.courses where id=course and user_id=owner_id for update;
  if not found then raise exception 'Course unavailable'; end if;
  if remove_link then
    delete from public.course_setups where source=course;
    return null;
  end if;
  if not exists (select 1 from public.grade_categories where course_id=course
      having round(sum(weight),6)=100 and min(weight)>=0) then
    raise exception 'Weights must total 100';
  end if;
  select jsonb_build_object('name',c.name,'code',c.code,'professor',c.professor,
    'credits',c.credits,'semester',c.semester,'year',c.year,'categories',
    (select jsonb_agg(jsonb_build_object('name',g.name,'weight',g.weight,'exams',
      coalesce((select jsonb_agg(a.due_date order by a.due_date)
        from public.assignments a where a.category_id=g.id and a.course_id=c.id
          and a.user_id=owner_id and a.due_date is not null
          and (a.is_exam is true or (a.name || ' ' || g.name) ~* '\m(exams?|midterms?|finals?)\M')),'[]'::jsonb)))
     from public.grade_categories g where g.course_id=c.id))
  into payload from public.courses c where c.id=course and c.user_id=owner_id;
  insert into public.course_setups(source,snapshot) values(course,payload)
  on conflict(source) do update set snapshot=excluded.snapshot returning slug into result;
  return result;
end $$;

create function public.view_setup(link uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select snapshot from public.course_setups where slug=link
$$;

create table public.setup_copies (
  recipient uuid references public.profiles on delete cascade,
  link uuid references public.course_setups on delete cascade,
  copy_id uuid references public.courses on delete cascade,
  primary key(recipient,link)
);
alter table public.setup_copies enable row level security;
revoke all on public.setup_copies from public, anon, authenticated;

create function public.copy_setup(link_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); pro boolean; setup jsonb; category jsonb; cid uuid; gid uuid;
begin
  select is_pro into pro from public.profiles where id=uid for update;
  if not found then raise exception 'Sign in first'; end if;
  select copy_id into cid from public.setup_copies where recipient=uid and link=link_id;
  if found then return cid; end if;
  select snapshot into setup from public.course_setups where slug=link_id for share;
  if not found then raise exception 'Link unavailable'; end if;
  if not coalesce(pro,false) and (select count(*) from public.courses where user_id=uid)>=4
    then raise exception 'Course limit'; end if;
  insert into public.courses(user_id,name,code,professor,credits,semester,year,current_grade)
    values(uid,setup->>'name',setup->>'code',setup->>'professor',(setup->>'credits')::int,
      setup->>'semester',(setup->>'year')::int,0) returning id into cid;
  for category in select value from jsonb_array_elements(setup->'categories') loop
    insert into public.grade_categories(course_id,name,weight)
      values(cid,category->>'name',(category->>'weight')::numeric) returning id into gid;
    insert into public.assignments(user_id,course_id,category_id,name,due_date,completed,grade,is_exam)
      select uid,cid,gid,'Exam ' || ord,value::timestamptz,false,null,true
      from jsonb_array_elements_text(category->'exams') with ordinality as dates(value,ord);
  end loop;
  insert into public.setup_copies values(uid,link_id,cid);
  return cid;
end $$;
revoke all on function public.publish_setup(uuid,boolean),public.copy_setup(uuid),public.view_setup(uuid) from public,anon,authenticated;
grant execute on function public.publish_setup(uuid,boolean),public.copy_setup(uuid) to authenticated;
grant execute on function public.view_setup(uuid) to anon,authenticated;
commit;
