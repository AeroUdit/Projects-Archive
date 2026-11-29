-- PROJECT ARCHIVE: OWNER-ONLY WRITE POLICIES
-- The owner UID below matches config.js. Confirm this user is the intended
-- aeroudit@gmail.com account in Supabase Authentication > Users before running.
-- Never use a service_role/secret key in the website.

create extension if not exists pgcrypto;

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  title text not null,
  category text not null default 'Research',
  status text not null default 'In progress',
  summary text not null,
  description text not null default '',
  tags text[] not null default '{}',
  files jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.projects enable row level security;

grant select on public.projects to anon, authenticated;
grant insert, update, delete on public.projects to authenticated;

-- Everyone can browse the public portfolio.
drop policy if exists "Public can read projects" on public.projects;
create policy "Public can read projects"
on public.projects for select
to anon, authenticated
using (true);

-- Only the one configured owner UID can create or change project metadata.
drop policy if exists "Owner can insert projects" on public.projects;
create policy "Owner can insert projects"
on public.projects for insert
to authenticated
with check ((select auth.uid()) = '7086c4e1-5684-4b52-868b-42b99c6d9f83'::uuid);

drop policy if exists "Owner can update projects" on public.projects;
create policy "Owner can update projects"
on public.projects for update
to authenticated
using ((select auth.uid()) = '7086c4e1-5684-4b52-868b-42b99c6d9f83'::uuid)
with check ((select auth.uid()) = '7086c4e1-5684-4b52-868b-42b99c6d9f83'::uuid);

drop policy if exists "Owner can delete projects" on public.projects;
create policy "Owner can delete projects"
on public.projects for delete
to authenticated
using ((select auth.uid()) = '7086c4e1-5684-4b52-868b-42b99c6d9f83'::uuid);

-- Public bucket: files can be downloaded through their public URLs.
-- RLS below still restricts authenticated Storage operations to the owner.
insert into storage.buckets (id, name, public, file_size_limit)
values ('project-files', 'project-files', true, 31457280)
on conflict (id) do update
set public = true, file_size_limit = 31457280;

-- Owner-only object read/list operations. Public URL downloads from a public
-- bucket do not require a SELECT policy, but this owner policy supports owner
-- management operations in the Storage API.
drop policy if exists "Owner can read project file objects" on storage.objects;
create policy "Owner can read project file objects"
on storage.objects for select
to authenticated
using (
  bucket_id = 'project-files'
  and (select auth.uid()) = '7086c4e1-5684-4b52-868b-42b99c6d9f83'::uuid
);

drop policy if exists "Owner can upload project files" on storage.objects;
create policy "Owner can upload project files"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'project-files'
  and (select auth.uid()) = '7086c4e1-5684-4b52-868b-42b99c6d9f83'::uuid
);

drop policy if exists "Owner can update project files" on storage.objects;
create policy "Owner can update project files"
on storage.objects for update
to authenticated
using (
  bucket_id = 'project-files'
  and (select auth.uid()) = '7086c4e1-5684-4b52-868b-42b99c6d9f83'::uuid
)
with check (
  bucket_id = 'project-files'
  and (select auth.uid()) = '7086c4e1-5684-4b52-868b-42b99c6d9f83'::uuid
);

drop policy if exists "Owner can delete project files" on storage.objects;
create policy "Owner can delete project files"
on storage.objects for delete
to authenticated
using (
  bucket_id = 'project-files'
  and (select auth.uid()) = '7086c4e1-5684-4b52-868b-42b99c6d9f83'::uuid
);
