-- Apply only after checking the current foreign key. Preserve published ratings
-- on account closure, including closures initiated directly in Supabase Auth.
begin;
alter table public.professor_ratings
  drop constraint professor_ratings_user_id_fkey,
  alter column user_id drop not null,
  add constraint professor_ratings_user_id_fkey foreign key (user_id)
    references public.profiles(id) on delete set null;
commit;
