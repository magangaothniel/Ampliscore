begin;
-- One transaction under the student's existing RLS policies. The client keeps
-- the same new UUID for a retry if the response was interrupted.
create function public.save_mobile_syllabus(course_key uuid, draft jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare uid uuid:=auth.uid(); pro boolean; cat jsonb; category_key uuid;
begin
  select is_pro into pro from public.profiles where id=uid for update;
  if not found then raise exception 'Sign in first'; end if;
  if exists(select 1 from public.courses where id=course_key and user_id=uid) then return course_key; end if;
  if not coalesce(pro,false) and (select count(*) from public.courses where user_id=uid)>=4 then
    raise exception 'Course limit';
  end if;
  if nullif(trim(draft->>'name'),'') is null or
     not exists(select 1 from jsonb_array_elements(draft->'categories') g
        having round(sum((g->>'weight')::numeric),6)=100 and min((g->>'weight')::numeric)>=0)
    then raise exception 'Invalid syllabus'; end if;
  insert into public.courses(id,user_id,name,code,professor,semester,year,credits,current_grade)
    values(course_key,uid,draft->>'name',draft->>'code',draft->>'professor',draft->>'semester',
      (draft->>'year')::int,(draft->>'credits')::int,0);
  for cat in select value from jsonb_array_elements(draft->'categories') loop
    insert into public.grade_categories(course_id,name,weight)
      values(course_key,cat->>'name',(cat->>'weight')::numeric) returning id into category_key;
    insert into public.assignments(user_id,course_id,category_id,name,due_date,max_grade,grade,completed)
      select uid,course_key,category_key,a->>'title',(a->>'due')::timestamptz,
        (a->>'points')::numeric,null,false from jsonb_array_elements(cat->'assignments') a;
  end loop;
  return course_key;
end $$;
revoke all on function public.save_mobile_syllabus(uuid,jsonb) from public,anon;
grant execute on function public.save_mobile_syllabus(uuid,jsonb) to authenticated;
commit;
