-- Provider-neutral subscription and usage accounting foundation.
-- This migration does not process payments or activate subscriptions.
-- Only trusted server-side payment webhooks may write subscription records.

create table if not exists public.subscription_plans (
  code text primary key check (code ~ '^[a-z][a-z0-9_]{1,31}$'),
  display_name text not null check (char_length(display_name) between 1 and 80),
  monthly_credits integer not null check (monthly_credits between 1 and 100000000),
  price_minor integer check (price_minor is null or price_minor >= 0),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_code text not null references public.subscription_plans(code),
  provider text not null check (provider ~ '^[a-z][a-z0-9_]{1,31}$'),
  provider_customer_id text,
  provider_subscription_id text unique,
  status text not null check (status in ('incomplete','trialing','active','past_due','canceled','unpaid','paused')),
  current_period_start timestamptz not null,
  current_period_end timestamptz not null,
  cancel_at_period_end boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint subscription_period_valid check (current_period_end > current_period_start)
);
create index if not exists user_subscriptions_user_status_idx
  on public.user_subscriptions(user_id, status, current_period_end desc);

create table if not exists public.usage_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subscription_id uuid references public.user_subscriptions(id) on delete set null,
  action text not null check (action ~ '^[a-z][a-z0-9_]{1,63}$'),
  credits integer not null check (credits between 1 and 1000000),
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 200),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object' and pg_column_size(metadata) <= 16384),
  created_at timestamptz not null default now(),
  unique(user_id, idempotency_key)
);
create index if not exists usage_events_user_created_idx on public.usage_events(user_id, created_at desc);
create index if not exists usage_events_subscription_created_idx on public.usage_events(subscription_id, created_at desc);

alter table public.subscription_plans enable row level security;
alter table public.user_subscriptions enable row level security;
alter table public.usage_events enable row level security;

revoke all on public.subscription_plans, public.user_subscriptions, public.usage_events from public, anon, authenticated;
grant select on public.subscription_plans to authenticated;
grant select on public.user_subscriptions, public.usage_events to authenticated;\ngrant select, insert, update on public.user_subscriptions to service_role;\ngrant select, insert on public.usage_events to service_role;\ngrant select on public.subscription_plans to service_role;

drop policy if exists "Users can read active subscription plans" on public.subscription_plans;
create policy "Users can read active subscription plans" on public.subscription_plans
for select to authenticated using (active = true);

drop policy if exists "Users can read own subscriptions" on public.user_subscriptions;
create policy "Users can read own subscriptions" on public.user_subscriptions
for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Users can read own usage events" on public.usage_events;
create policy "Users can read own usage events" on public.usage_events
for select to authenticated using ((select auth.uid()) = user_id);

-- Payment-provider webhook handlers must call this RPC after signature verification.
create or replace function public.upsert_provider_subscription(
  p_user_id uuid,
  p_plan_code text,
  p_provider text,
  p_provider_customer_id text,
  p_provider_subscription_id text,
  p_status text,
  p_period_start timestamptz,
  p_period_end timestamptz,
  p_cancel_at_period_end boolean default false
) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare v_id uuid;
begin
  if p_user_id is null or p_provider is null or p_provider !~ '^[a-z][a-z0-9_]{1,31}
    raise exception using errcode = '22023', message = 'Invalid subscription identity';
  end if;
  if p_status is null or p_status not in ('incomplete','trialing','active','past_due','canceled','unpaid','paused') then
    raise exception using errcode = '22023', message = 'Invalid subscription status';
  end if;
  if p_period_start is null or p_period_end is null or p_period_end <= p_period_start then
    raise exception using errcode = '22023', message = 'Invalid subscription period';
  end if;
  if not exists (select 1 from public.subscription_plans p where p.code = p_plan_code) then
    raise exception using errcode = '22023', message = 'Unknown subscription plan';
  end if;
  insert into public.user_subscriptions (
    user_id, plan_code, provider, provider_customer_id, provider_subscription_id,
    status, current_period_start, current_period_end, cancel_at_period_end
  ) values (
    p_user_id, p_plan_code, p_provider, p_provider_customer_id, p_provider_subscription_id,
    p_status, p_period_start, p_period_end, coalesce(p_cancel_at_period_end, false)
  )
  on conflict (provider_subscription_id) do update set
    user_id = excluded.user_id,
    plan_code = excluded.plan_code,
    provider = excluded.provider,
    provider_customer_id = excluded.provider_customer_id,
    status = excluded.status,
    current_period_start = excluded.current_period_start,
    current_period_end = excluded.current_period_end,
    cancel_at_period_end = excluded.cancel_at_period_end,
    updated_at = now()
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.upsert_provider_subscription(uuid,text,text,text,text,text,timestamptz,timestamptz,boolean) from public, anon, authenticated;
grant execute on function public.upsert_provider_subscription(uuid,text,text,text,text,text,timestamptz,timestamptz,boolean) to service_role;

-- Atomic credit consumption. A caller cannot choose another user's identity unless it
-- possesses the server-only service role. Duplicate idempotency keys never double-charge.
create or replace function public.consume_subscription_credits(
  p_user_id uuid,
  p_action text,
  p_credits integer,
  p_idempotency_key text,
  p_metadata jsonb default '{}'::jsonb
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_sub public.user_subscriptions%rowtype;
  v_allowance integer;
  v_used integer;
  v_existing public.usage_events%rowtype;
begin
  if p_user_id is null or p_action is null or p_action !~ '^[a-z][a-z0-9_]{1,63}$'
     or p_credits is null or p_credits < 1 or p_credits > 1000000
     or p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 200
     or p_idempotency_key !~ '^[A-Za-z0-9._:-]+$'
     or p_metadata is null or jsonb_typeof(p_metadata) <> 'object' or pg_column_size(p_metadata) > 16384 then
    raise exception using errcode = '22023', message = 'Invalid credit consumption request';
  end if;

  select * into v_existing from public.usage_events
   where user_id = p_user_id and idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('allowed', true, 'duplicate', true, 'credits_charged', v_existing.credits);
  end if;

  select * into v_sub from public.user_subscriptions
   where user_id = p_user_id and status in ('active','trialing')
     and current_period_start <= now() and current_period_end > now()
   order by current_period_end desc
   limit 1 for update;
  if not found then
    return jsonb_build_object('allowed', false, 'reason', 'active_subscription_required', 'remaining_credits', 0);
  end if;

  select monthly_credits into v_allowance from public.subscription_plans
   where code = v_sub.plan_code and active = true;
  if v_allowance is null then
    return jsonb_build_object('allowed', false, 'reason', 'plan_unavailable', 'remaining_credits', 0);
  end if;

  select coalesce(sum(credits), 0)::integer into v_used from public.usage_events
   where subscription_id = v_sub.id
     and created_at >= v_sub.current_period_start
     and created_at < v_sub.current_period_end;

  if v_used + p_credits > v_allowance then
    return jsonb_build_object('allowed', false, 'reason', 'credit_limit_reached',
      'remaining_credits', greatest(v_allowance - v_used, 0), 'period_end', v_sub.current_period_end);
  end if;

  insert into public.usage_events(user_id, subscription_id, action, credits, idempotency_key, metadata)
  values (p_user_id, v_sub.id, p_action, p_credits, p_idempotency_key, p_metadata);

  return jsonb_build_object('allowed', true, 'duplicate', false,
    'credits_charged', p_credits, 'remaining_credits', greatest(v_allowance - v_used - p_credits, 0),
    'period_end', v_sub.current_period_end);
end;
$$;
revoke all on function public.consume_subscription_credits(uuid,text,integer,text,jsonb) from public, anon, authenticated;
grant execute on function public.consume_subscription_credits(uuid,text,integer,text,jsonb) to service_role;
\n     or p_provider_subscription_id is null or char_length(p_provider_subscription_id) > 200\n     or (p_provider_customer_id is not null and char_length(p_provider_customer_id) > 200) then
    raise exception using errcode = '22023', message = 'Invalid subscription identity';
  end if;
  if p_status not in ('incomplete','trialing','active','past_due','canceled','unpaid','paused') then
    raise exception using errcode = '22023', message = 'Invalid subscription status';
  end if;
  if p_period_start is null or p_period_end is null or p_period_end <= p_period_start then
    raise exception using errcode = '22023', message = 'Invalid subscription period';
  end if;
  if not exists (select 1 from public.subscription_plans p where p.code = p_plan_code) then
    raise exception using errcode = '22023', message = 'Unknown subscription plan';
  end if;
  insert into public.user_subscriptions (
    user_id, plan_code, provider, provider_customer_id, provider_subscription_id,
    status, current_period_start, current_period_end, cancel_at_period_end
  ) values (
    p_user_id, p_plan_code, p_provider, p_provider_customer_id, p_provider_subscription_id,
    p_status, p_period_start, p_period_end, coalesce(p_cancel_at_period_end, false)
  )
  on conflict (provider_subscription_id) do update set
    user_id = excluded.user_id,
    plan_code = excluded.plan_code,
    provider = excluded.provider,
    provider_customer_id = excluded.provider_customer_id,
    status = excluded.status,
    current_period_start = excluded.current_period_start,
    current_period_end = excluded.current_period_end,
    cancel_at_period_end = excluded.cancel_at_period_end,
    updated_at = now()
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.upsert_provider_subscription(uuid,text,text,text,text,text,timestamptz,timestamptz,boolean) from public, anon, authenticated;
grant execute on function public.upsert_provider_subscription(uuid,text,text,text,text,text,timestamptz,timestamptz,boolean) to service_role;

-- Atomic credit consumption. A caller cannot choose another user's identity unless it
-- possesses the server-only service role. Duplicate idempotency keys never double-charge.
create or replace function public.consume_subscription_credits(
  p_user_id uuid,
  p_action text,
  p_credits integer,
  p_idempotency_key text,
  p_metadata jsonb default '{}'::jsonb
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_sub public.user_subscriptions%rowtype;
  v_allowance integer;
  v_used integer;
  v_existing public.usage_events%rowtype;
begin
  if p_user_id is null or p_action is null or p_action !~ '^[a-z][a-z0-9_]{1,63}$'
     or p_credits is null or p_credits < 1 or p_credits > 1000000
     or p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 200
     or p_idempotency_key !~ '^[A-Za-z0-9._:-]+$'
     or p_metadata is null or jsonb_typeof(p_metadata) <> 'object' or pg_column_size(p_metadata) > 16384 then
    raise exception using errcode = '22023', message = 'Invalid credit consumption request';
  end if;

  select * into v_existing from public.usage_events
   where user_id = p_user_id and idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('allowed', true, 'duplicate', true, 'credits_charged', v_existing.credits);
  end if;

  select * into v_sub from public.user_subscriptions
   where user_id = p_user_id and status in ('active','trialing')
     and current_period_start <= now() and current_period_end > now()
   order by current_period_end desc
   limit 1 for update;
  if not found then
    return jsonb_build_object('allowed', false, 'reason', 'active_subscription_required', 'remaining_credits', 0);
  end if;

  select monthly_credits into v_allowance from public.subscription_plans
   where code = v_sub.plan_code and active = true;
  if v_allowance is null then
    return jsonb_build_object('allowed', false, 'reason', 'plan_unavailable', 'remaining_credits', 0);
  end if;

  select coalesce(sum(credits), 0)::integer into v_used from public.usage_events
   where subscription_id = v_sub.id
     and created_at >= v_sub.current_period_start
     and created_at < v_sub.current_period_end;

  if v_used + p_credits > v_allowance then
    return jsonb_build_object('allowed', false, 'reason', 'credit_limit_reached',
      'remaining_credits', greatest(v_allowance - v_used, 0), 'period_end', v_sub.current_period_end);
  end if;

  insert into public.usage_events(user_id, subscription_id, action, credits, idempotency_key, metadata)
  values (p_user_id, v_sub.id, p_action, p_credits, p_idempotency_key, p_metadata);

  return jsonb_build_object('allowed', true, 'duplicate', false,
    'credits_charged', p_credits, 'remaining_credits', greatest(v_allowance - v_used - p_credits, 0),
    'period_end', v_sub.current_period_end);
end;
$$;
revoke all on function public.consume_subscription_credits(uuid,text,integer,text,jsonb) from public, anon, authenticated;
grant execute on function public.consume_subscription_credits(uuid,text,integer,text,jsonb) to service_role;
