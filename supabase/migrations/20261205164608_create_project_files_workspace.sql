create table if not exists public.project_files (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  path text not null check (
    char_length(path) between 1 and 180
    and path !~ '(^/|(^|/)\.\.?(/|$)|\\)'
    and lower(split_part(path, '/', array_length(string_to_array(path, '/'), 1))) not like '.env%'
    and lower(split_part(path, '/', array_length(string_to_array(path, '/'), 1))) not like 'secret.%'
  ),
  content text not null check (char_length(content) between 1 and 30000),
  mime_type text not null default 'text/plain' check (char_length(mime_type) <= 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, path)
);
create index if not exists project_files_owner_project_idx
  on public.project_files (user_id, project_id, path);
create trigger project_files_set_updated_at
  before update on public.project_files
  for each row execute function public.set_updated_at();
alter table public.project_files enable row level security;
drop policy if exists "Users can read own project files" on public.project_files;
create policy "Users can read own project files" on public.project_files
  for select to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid()))
  );
drop policy if exists "Users can create own project files" on public.project_files;
create policy "Users can create own project files" on public.project_files
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid()))
  );
drop policy if exists "Users can update own project files" on public.project_files;
create policy "Users can update own project files" on public.project_files
  for update to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid()))
  )
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid()))
  );
drop policy if exists "Users can delete own project files" on public.project_files;
create policy "Users can delete own project files" on public.project_files
  for delete to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid()))
  );
grant select, insert, update, delete on public.project_files to authenticated;
