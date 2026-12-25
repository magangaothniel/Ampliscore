// Disposable PostgreSQL with local stand-ins for Supabase Auth and pg_cron.
import {createRequire} from "node:module";
import {readFileSync} from "node:fs";
const {PGlite}=createRequire(import.meta.url)("@electric-sql/pglite");
export const sql=readFileSync(new URL("bootstrap.sql",import.meta.url),"utf8").replace(
  "create extension if not exists pg_cron with schema pg_catalog;",
  () => `create schema cron;
   create table cron.jobs(job text, schedule text, command text);
   create function cron.schedule(text,text,text) returns void language sql as $$
     insert into cron.jobs values ($1,$2,$3)
   $$;`
);

export async function stagingDatabase(t) {
  const db=new PGlite();
  t.after(()=>db.close());
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
    $$;
    grant usage on schema auth to authenticated,anon;
  `);
  await db.exec(sql);
  return db;
}
