-- Staging compatibility fields for the current app. Run via bootstrap.sql only.
alter table profiles
  add column stripe_customer_id text unique,
  add column is_admin boolean not null default false,
  add column is_beta boolean not null default false,
  add column terms_accepted boolean not null default false,
  add column terms_accepted_at timestamptz,
  add column has_taken_tour boolean not null default false,
  add column gpa_prompt_seen boolean not null default false,
  add column prior_gpa numeric,
  add column prior_credits numeric,
  add column avatar_color text,
  add column avatar_url text,
  add column digest_enabled boolean not null default true,
  add column last_active_week text,
  add column week_streak integer not null default 0,
  add column review_restricted_until timestamptz,
  add column ai_predictions_used integer not null default 0,
  add column ai_predictions_reset_date timestamptz,
  add column schedule_imports_used integer not null default 0,
  add column schedule_imports_reset_date timestamptz,
  add column referral_count integer not null default 0,
  add column referral_code text unique not null default upper(left(replace(gen_random_uuid()::text,'-',''),12));
alter table courses add column current_grade numeric default 0, add column lowest_grade numeric;
alter table assignments add column is_exam boolean not null default false;
alter table professor_ratings
  alter column user_id drop not null,
  add column success_tips text,
  add column hidden boolean not null default false,
  add column auto_flagged boolean not null default false,
  add column flag_reason text;

alter table profiles enable row level security;
alter table courses enable row level security;
alter table grade_categories enable row level security;
alter table assignments enable row level security;
alter table professor_ratings enable row level security;

revoke all on profiles,courses,grade_categories,assignments,professor_ratings from public,anon,authenticated;
grant usage on schema public to anon,authenticated,service_role;
grant select,insert,update,delete on profiles,courses,grade_categories,assignments,professor_ratings to service_role;
grant select on profiles to authenticated;
grant update(full_name,university,major,year_of_study,terms_accepted,terms_accepted_at,
  has_taken_tour,gpa_prompt_seen,prior_gpa,prior_credits,avatar_color,avatar_url,digest_enabled,
  last_active_week,week_streak) on profiles to authenticated;
grant select,insert,update,delete on courses,grade_categories,assignments to authenticated;
grant select on professor_ratings to anon,authenticated;
grant delete on professor_ratings to authenticated;

create policy own_profile on profiles for select to authenticated using (id=(select auth.uid()));
create policy edit_profile on profiles for update to authenticated using (id=(select auth.uid()))
  with check (id=(select auth.uid()));
create policy own_courses on courses for all to authenticated using (user_id=(select auth.uid()))
  with check (user_id=(select auth.uid()));
create policy own_categories on grade_categories for all to authenticated using (
  exists(select from public.courses c where c.id=grade_categories.course_id and c.user_id=(select auth.uid()))
);
create policy own_assignments on assignments for all to authenticated using (user_id=(select auth.uid()))
  with check (user_id=(select auth.uid()) and exists(
    select from public.grade_categories g join public.courses c on c.id=g.course_id
    where g.id=assignments.category_id and c.id=assignments.course_id and c.user_id=(select auth.uid())
  ));
-- New posts pass through the moderated server endpoint. Owners can remove their own posts.
create policy visible_ratings on professor_ratings for select to anon,authenticated using (not hidden);
create policy remove_rating on professor_ratings for delete to authenticated using (user_id=(select auth.uid()));

create function public.staging_signup() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.profiles(id,email,full_name,university)
  values(new.id,coalesce(new.email,new.id::text||'@example.invalid'),
    new.raw_user_meta_data->>'full_name',new.raw_user_meta_data->>'university');
  update public.profiles set referral_count=referral_count+1
    where referral_code=upper(trim(new.raw_user_meta_data->>'referred_by')) and id<>new.id;
  return new;
end $$;
revoke all on function public.staging_signup() from public,anon,authenticated;
create trigger staging_signup after insert on auth.users
  for each row execute function public.staging_signup();
