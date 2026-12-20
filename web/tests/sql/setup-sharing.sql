-- Disposable local database only, after the setup migration. No live accounts.
begin;
do $$
declare
  owner_id uuid := gen_random_uuid();
  student uuid := gen_random_uuid();
  source_id uuid := gen_random_uuid();
  category uuid := gen_random_uuid();
  link uuid;
  snapshot jsonb;
  copied uuid;
begin
  insert into profiles(id,email,is_pro) values (owner_id,'owner@example.invalid',false),(student,'student@example.invalid',false);
  insert into courses(id,user_id,name,code,credits,semester,year,current_grade)
    values(source_id,owner_id,'Algebra','MATH 101',3,'Spring',2027,94);
  insert into grade_categories(id,course_id,name,weight) values(category,source_id,'Tests',100);
  insert into assignments(user_id,course_id,category_id,name,due_date,completed,grade,is_exam) values
    (owner_id,source_id,category,'Private unit assessment','2027-04-07 14:00Z',true,91,true),
    (owner_id,source_id,category,'Midterm','2027-03-03 14:00Z',false,null,false),
    (owner_id,source_id,category,'Practice','2027-02-02 14:00Z',true,83,false);
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  link := publish_setup(source_id);
  if link is null or publish_setup(source_id) is distinct from link then raise exception 'Publish retry failed'; end if;
  snapshot := view_setup(link);
  if snapshot is distinct from jsonb_build_object(
    'name','Algebra','code','MATH 101','credits',3,'professor',null,'semester','Spring','year',2027,
    'categories',jsonb_build_array(jsonb_build_object('name','Tests','weight',100,'exams',
      jsonb_build_array('2027-03-03 14:00Z'::timestamptz,'2027-04-07 14:00Z'::timestamptz)))) then
    raise exception 'Shared fields or exam dates differ from expected snapshot';
  end if;

  perform set_config('request.jwt.claim.sub',student::text,true);
  begin
    perform publish_setup(source_id,true);
    raise exception 'Recipient revoked the original';
  exception when raise_exception then
    if sqlerrm <> 'Course unavailable' then raise; end if;
  end;
  copied := copy_setup(link);
  if not exists(select 1 from courses where id=copied and user_id=student and current_grade=0)
     or not exists(select 1 from grade_categories where course_id=copied and name='Tests' and weight=100)
     or (select array_agg(due_date order by due_date) from assignments where course_id=copied)
         is distinct from array['2027-03-03 14:00Z'::timestamptz,'2027-04-07 14:00Z'::timestamptz] then
    raise exception 'Recipient course, categories or dates are incorrect';
  end if;
  if (select count(*) from assignments where course_id=copied) <> 2 or
     exists(select 1 from assignments where course_id=copied and
       (user_id<>student or grade is not null or completed or is_exam is not true or name not in ('Exam 1','Exam 2'))) then
    raise exception 'Copied exam data mismatch';
  end if;
  insert into courses(user_id,name) select student,'Other ' || n from generate_series(1,3) n;
  if copy_setup(link) is distinct from copied then raise exception 'Duplicate copy'; end if;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  perform publish_setup(source_id,true);
  if view_setup(link) is not null or not exists(select 1 from courses where id=copied) then
    raise exception 'Revocation must leave independent copies intact';
  end if;
  link := publish_setup(source_id);
  perform set_config('request.jwt.claim.sub',student::text,true);
  begin
    perform copy_setup(link);
    raise exception 'Unexpected fifth course';
  exception when raise_exception then
    if sqlerrm <> 'Course limit' then raise; end if;
  end;
end $$;
rollback;
