alter table public.project_publications
  add column if not exists pages_project_name text,
  add column if not exists pages_deployment_id text,
  add column if not exists pages_url text,
  add column if not exists deployment_status text not null default 'not_deployed',
  add column if not exists deployment_error text,
  add column if not exists updated_at timestamptz not null default now();

create unique index if not exists project_publications_pages_project_name_key
  on public.project_publications (pages_project_name)
  where pages_project_name is not null;

create index if not exists project_publications_user_id_idx
  on public.project_publications (user_id);
