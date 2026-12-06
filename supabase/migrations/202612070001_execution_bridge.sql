-- CreatorFlow Execution Bridge: durable, idempotent task tracking.
-- Apply with Supabase SQL editor or the Supabase migration runner.

create extension if not exists pgcrypto;

create table if not exists public.agent_tasks (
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

create unique index if not exists agent_tasks_idempotency_key_uidx on public.agent_tasks (idempotency_key);
create index if not exists agent_tasks_status_created_at_idx on public.agent_tasks (status, created_at);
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
    if not found then raise exception using errcode = '40001', message = 'Idempotency conflict; retry request'; end if;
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
