-- CreatorFlow AI: deployed Supabase database foundation
-- Applied to project rkapweycieakywvnhwsw on 2026-12-03.
-- User-owned records are protected by Row Level Security (RLS).

create extension if not exists pgcrypto;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  brief text not null default '' check (char_length(brief) <= 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  title text not null default 'New conversation' check (char_length(title) <= 200),
  messages jsonb not null default '[]'::jsonb
    check (jsonb_typeof(messages) = 'array' and pg_column_size(messages) <= 2000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists projects_user_updated_idx on public.projects (user_id, updated_at desc);
create index if not exists conversations_user_updated_idx on public.conversations (user_id, updated_at desc);
create index if not exists conversations_project_idx on public.conversations (project_id);

create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at before update on public.profiles
for each row execute function public.set_updated_at();

drop trigger if exists projects_set_updated_at on public.projects;
create trigger projects_set_updated_at before update on public.projects
for each row execute function public.set_updated_at();

drop trigger if exists conversations_set_updated_at on public.conversations;
create trigger conversations_set_updated_at before update on public.conversations
for each row execute function public.set_updated_at();

-- Keep the privileged auth trigger function outside the exposed public schema.
create or replace function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;
revoke all on function private.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute procedure private.handle_new_user();

alter table public.profiles enable row level security;
alter table public.projects enable row level security;
alter table public.conversations enable row level security;

drop policy if exists "Users can read own profile" on public.profiles;
create policy "Users can read own profile" on public.profiles
for select to authenticated using ((select auth.uid()) = id);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile" on public.profiles
for update to authenticated using ((select auth.uid()) = id)
with check ((select auth.uid()) = id);

drop policy if exists "Users can read own projects" on public.projects;
create policy "Users can read own projects" on public.projects
for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Users can create own projects" on public.projects;
create policy "Users can create own projects" on public.projects
for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update own projects" on public.projects;
create policy "Users can update own projects" on public.projects
for update to authenticated using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete own projects" on public.projects;
create policy "Users can delete own projects" on public.projects
for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Users can read own conversations" on public.conversations;
create policy "Users can read own conversations" on public.conversations
for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Users can create own conversations" on public.conversations;
create policy "Users can create own conversations" on public.conversations
for insert to authenticated with check (
  (select auth.uid()) = user_id and (
    project_id is null or exists (
      select 1 from public.projects p
      where p.id = project_id and p.user_id = (select auth.uid())
    )
  )
);

drop policy if exists "Users can update own conversations" on public.conversations;
create policy "Users can update own conversations" on public.conversations
for update to authenticated using ((select auth.uid()) = user_id) with check (
  (select auth.uid()) = user_id and (
    project_id is null or exists (
      select 1 from public.projects p
      where p.id = project_id and p.user_id = (select auth.uid())
    )
  )
);

drop policy if exists "Users can delete own conversations" on public.conversations;
create policy "Users can delete own conversations" on public.conversations
for delete to authenticated using ((select auth.uid()) = user_id);

grant usage on schema public to authenticated;
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.projects to authenticated;
grant select, insert, update, delete on public.conversations to authenticated;

-- No anonymous data access is granted. Never expose a service_role/secret key.


-- Durable task lifecycle and idempotency for CreatorFlow AI.
create table public.agent_tasks (
  id uuid primary key default gen_random_uuid(),
  task_type text not null,
  payload jsonb not null,
  status text not null default 'pending',
  idempotency_key text not null,
  metadata jsonb not null default '{}'::jsonb,
  result jsonb,
  error_message text,
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  constraint agent_tasks_task_type_check check (task_type ~ '^[a-z][a-z0-9_]{1,63}$'),
  constraint agent_tasks_payload_object_check check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 262144),
  constraint agent_tasks_status_check check (status in ('pending','running','completed','failed')),
  constraint agent_tasks_idempotency_key_check check (char_length(idempotency_key) between 8 and 200),
  constraint agent_tasks_metadata_object_check check (jsonb_typeof(metadata) = 'object'),
  constraint agent_tasks_attempts_check check (attempts >= 0),
  constraint agent_tasks_error_message_check check (error_message is null or char_length(error_message) <= 4000)
);
create unique index agent_tasks_idempotency_key_uidx on public.agent_tasks (idempotency_key);
create index agent_tasks_status_created_at_idx on public.agent_tasks (status, created_at);
alter table public.agent_tasks enable row level security;
revoke all on table public.agent_tasks from public, anon, authenticated;
grant select, insert, update on table public.agent_tasks to service_role;

create or replace function public.create_agent_task(p_task_type text, p_payload jsonb, p_idempotency_key text)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare v_task public.agent_tasks%rowtype;
begin
  if p_task_type is null or p_task_type !~ '^[a-z][a-z0-9_]{1,63}$' then
    raise exception using errcode = '22023', message = 'Invalid task_type';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or pg_column_size(p_payload) > 262144 then
    raise exception using errcode = '22023', message = 'payload must be a JSON object up to 256 KiB';
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 200
     or p_idempotency_key !~ '^[A-Za-z0-9._:-]+$' then
    raise exception using errcode = '22023', message = 'Invalid idempotency key';
  end if;
  insert into public.agent_tasks(task_type, payload, idempotency_key)
  values (p_task_type, p_payload, p_idempotency_key)
  on conflict (idempotency_key) do nothing returning * into v_task;
  if not found then
    select * into v_task from public.agent_tasks where idempotency_key = p_idempotency_key;
    if not found then
      raise exception using errcode = '40001', message = 'Idempotency conflict; retry request';
    end if;
    if v_task.task_type <> p_task_type or v_task.payload <> p_payload then
      raise exception using errcode = '22023', message = 'Idempotency key already used with a different task payload';
    end if;
  end if;
  return to_jsonb(v_task);
end;
$$;

create or replace function public.transition_agent_task(
  p_task_id uuid, p_expected_status text, p_new_status text,
  p_result jsonb default null, p_error_message text default null
)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare v_task public.agent_tasks%rowtype;
begin
  if p_task_id is null then raise exception using errcode = '22023', message = 'task_id is required'; end if;
  if p_expected_status not in ('pending','running','completed','failed')
     or p_new_status not in ('pending','running','completed','failed') then
    raise exception using errcode = '22023', message = 'Invalid task status';
  end if;
  if not ((p_expected_status = 'pending' and p_new_status = 'running')
       or (p_expected_status = 'running' and p_new_status in ('completed','failed'))) then
    raise exception using errcode = '22023', message = 'Transition is not allowed';
  end if;
  if p_new_status = 'completed' and p_result is not null and pg_column_size(p_result) > 262144 then
    raise exception using errcode = '22023', message = 'result exceeds 256 KiB';
  end if;
  if p_new_status = 'failed' and p_error_message is not null and char_length(p_error_message) > 4000 then
    raise exception using errcode = '22023', message = 'error_message exceeds 4000 characters';
  end if;
  if p_new_status = 'completed' and p_error_message is not null then
    raise exception using errcode = '22023', message = 'completed task cannot include error_message';
  end if;
  if p_new_status = 'failed' and p_result is not null then
    raise exception using errcode = '22023', message = 'failed task cannot include result';
  end if;
  update public.agent_tasks
  set status = p_new_status,
      result = case when p_new_status = 'completed' then p_result else result end,
      error_message = case when p_new_status = 'failed' then p_error_message else error_message end,
      attempts = attempts + case when p_new_status = 'running' then 1 else 0 end,
      started_at = case when p_new_status = 'running' then coalesce(started_at, now()) else started_at end,
      finished_at = case when p_new_status in ('completed','failed') then now() else null end,
      updated_at = now()
  where id = p_task_id and status = p_expected_status returning * into v_task;
  if not found then
    raise exception using errcode = '40001', message = 'Task not found or status changed; reload task before retrying';
  end if;
  return to_jsonb(v_task);
end;
$$;
revoke all on function public.create_agent_task(text, jsonb, text) from public, anon, authenticated;
grant execute on function public.create_agent_task(text, jsonb, text) to service_role;
revoke all on function public.transition_agent_task(uuid, text, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.transition_agent_task(uuid, text, text, jsonb, text) to service_role;
