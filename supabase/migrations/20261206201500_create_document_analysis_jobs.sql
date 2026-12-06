-- Durable, user-isolated checkpoints for long document analysis.
create table if not exists public.document_analysis_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  document_name text not null default 'Document',
  source_text text not null,
  status text not null default 'pending'
    check (status in ('pending', 'running', 'paused', 'completed', 'failed')),
  next_chunk_index integer not null default 0 check (next_chunk_index >= 0),
  chunk_summaries jsonb not null default '[]'::jsonb
    check (jsonb_typeof(chunk_summaries) = 'array' and pg_column_size(chunk_summaries) <= 262144),
  total_chunks integer not null default 0 check (total_chunks >= 0),
  lease_token uuid,
  lease_until timestamptz,
  error_message text check (error_message is null or char_length(error_message) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz,
  constraint document_analysis_source_limit check (char_length(source_text) between 1 and 100000),
  constraint document_analysis_name_limit check (char_length(document_name) between 1 and 180)
);

create index if not exists document_analysis_jobs_owner_recent_idx
  on public.document_analysis_jobs (user_id, created_at desc);

alter table public.document_analysis_jobs enable row level security;

create policy "Users can read their own document analysis jobs"
  on public.document_analysis_jobs for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can create their own document analysis jobs"
  on public.document_analysis_jobs for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can delete their own document analysis jobs"
  on public.document_analysis_jobs for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can update their own document analysis jobs"
  on public.document_analysis_jobs for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.document_analysis_jobs to authenticated;
