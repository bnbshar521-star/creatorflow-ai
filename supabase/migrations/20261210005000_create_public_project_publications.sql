create table if not exists public.project_publications (
  project_id uuid primary key references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  slug uuid not null default gen_random_uuid() unique,
  published_at timestamptz not null default now()
);

create index if not exists project_publications_user_idx
  on public.project_publications (user_id, project_id);

alter table public.project_publications enable row level security;

revoke all on public.project_publications from anon, authenticated;
grant all on public.project_publications to service_role;