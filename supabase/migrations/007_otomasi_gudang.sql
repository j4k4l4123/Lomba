-- Setelah 006. Semua waktu operasional mengikuti WIB.
begin;

create table if not exists public.stock_automation_settings (
  singleton boolean primary key default true check (singleton),
  daily_enabled boolean not null default true,
  daily_at time not null default '20:00' check (daily_at < time '24:00'),
  events_enabled boolean not null default true,
  last_tick timestamptz
);
insert into public.stock_automation_settings default values on conflict do nothing;

create table if not exists public.stock_automation_runs (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('daily','manual','low')),
  created_at timestamptz not null default now(),
  run_date date not null default (now() at time zone 'Asia/Jakarta')::date,
  ingredient_id uuid,
  resolved_at timestamptz,
  result jsonb not null
);
create unique index if not exists stock_once_daily on public.stock_automation_runs(run_date) where kind='daily';
create unique index if not exists stock_one_warning on public.stock_automation_runs(ingredient_id)
  where kind='low' and resolved_at is null;

alter table public.stock_automation_settings enable row level security;
alter table public.stock_automation_runs enable row level security;
revoke all on public.stock_automation_settings, public.stock_automation_runs from public, anon, authenticated;
grant select, update (daily_enabled, daily_at, events_enabled) on public.stock_automation_settings to service_role;
grant select on public.stock_automation_runs to service_role;

-- Recheck the final balance after all batch changes in the transaction.
create or replace function public.stock_threshold_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  target uuid;
  item public.ingredients;
  available numeric;
begin
  if tg_table_name = 'stock_movements' then
    target := new.ingredient_id;
  elsif tg_op = 'DELETE' then
    target := old.id;
  else
    target := new.id;
  end if;
  select * into item from public.ingredients where id=target for no key update;
  select coalesce(sum(quantity),0) into available from public.inventory_batches
    where ingredient_id=target and expires_at >= (now() at time zone 'Asia/Jakarta')::date;
  if item.id is null or available >= item.safety_stock then
    update public.stock_automation_runs set resolved_at=now()
      where ingredient_id=target and kind='low' and resolved_at is null;
  elsif (select events_enabled from public.stock_automation_settings) then
    insert into public.stock_automation_runs(kind,ingredient_id,result)
    values ('low',target,jsonb_build_object(
      'name',item.name,'unit',item.unit,'available',available,'threshold',item.safety_stock
    )) on conflict do nothing;
  end if;
  return null;
end;
$$;

drop trigger if exists stock_after_movement on public.stock_movements;
create constraint trigger stock_after_movement after insert on public.stock_movements
  deferrable initially deferred for each row execute function public.stock_threshold_event();
drop trigger if exists stock_after_limit on public.ingredients;
create constraint trigger stock_after_limit after update of safety_stock on public.ingredients
  deferrable initially deferred for each row when (old.safety_stock is distinct from new.safety_stock)
  execute function public.stock_threshold_event();
-- An ingredient with no batches left produces no cascading stock movement.
drop trigger if exists stock_after_removal on public.ingredients;
create constraint trigger stock_after_removal after delete on public.ingredients
  deferrable initially deferred for each row execute function public.stock_threshold_event();

-- One scheduled report per WIB date, even with retries or overlapping workers.
-- Manual checks neither consume nor reset the daily slot.
create or replace function public.run_stock_check(p_manual boolean default false)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  local_now timestamp := now() at time zone 'Asia/Jakarta';
  cfg public.stock_automation_settings;
begin
  if not p_manual then
    update public.stock_automation_settings set last_tick=now() returning * into cfg;
    if not cfg.daily_enabled or local_now::time < cfg.daily_at or exists (
      select 1 from public.stock_automation_runs where kind='daily' and run_date=local_now::date
    ) then return false; end if;
  end if;

  with totals as (
    select i.id,i.name,i.unit,i.safety_stock,
      coalesce(sum(b.quantity) filter (where b.expires_at >= local_now::date),0) as available,
      count(*) filter (where b.expires_at < local_now::date) as expired,
      count(*) filter (where b.expires_at between local_now::date and local_now::date+1) as soon
    from public.ingredients i left join public.inventory_batches b on b.ingredient_id=i.id and b.quantity>0
    group by i.id
  )
  insert into public.stock_automation_runs(kind,result)
    select case when p_manual then 'manual' else 'daily' end, jsonb_build_object(
      'total',count(*), 'low',count(*) filter (where available < safety_stock),
      'expired',coalesce(sum(expired),0), 'soon',coalesce(sum(soon),0),
      'items',coalesce(jsonb_agg(jsonb_build_object(
        'name',name,'unit',unit,'available',available,'threshold',safety_stock,
        'expired',expired,'soon',soon
      ) order by name) filter (where available < safety_stock or expired>0 or soon>0),'[]'::jsonb)
    ) from totals
    on conflict do nothing;
  return found;
end;
$$;

-- Snapshot used by both the local preview and the Supabase API.
create or replace function public.stock_automation_overview()
returns jsonb language sql stable set search_path = '' as $$
  with clock as (select (now() at time zone 'Asia/Jakarta')::date as today),
  recent as (select * from public.stock_automation_runs order by id desc limit 30)
  select jsonb_build_object(
    'daily_enabled',s.daily_enabled, 'daily_at',to_char(s.daily_at,'HH24:MI'),
    'events_enabled',s.events_enabled, 'last_tick',s.last_tick,
    'healthy',coalesce(s.last_tick >= now()-interval '150 seconds',false),
    'next_at',case when s.daily_enabled then
      ((clock.today + case when exists (
        select 1 from public.stock_automation_runs where kind='daily' and run_date=clock.today
      ) then 1 else 0 end + s.daily_at) at time zone 'Asia/Jakarta') end,
    'active_count',(select count(*) from public.stock_automation_runs where kind='low' and resolved_at is null),
    'runs',coalesce((select jsonb_agg(to_jsonb(r) order by r.id desc) from recent r),'[]'::jsonb)
  ) from public.stock_automation_settings s cross join clock;
$$;

-- Browser access goes through the server. Cron runs as the migration owner.
revoke all on function public.stock_automation_overview() from public, anon, authenticated;
grant execute on function public.stock_automation_overview() to service_role;
revoke all on function public.stock_threshold_event() from public, anon, authenticated;
revoke all on function public.run_stock_check(boolean) from public, anon, authenticated;
grant execute on function public.run_stock_check(boolean) to service_role;

-- Supabase runs this job independently of Vercel or any open browser.
-- PGlite has no pg_cron and uses a development server timer instead.
do $$
begin
  if exists (select 1 from pg_available_extensions where name='pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('freshflow-stock-check', '* * * * *', 'select public.run_stock_check(false)');
  end if;
end;
$$;
commit;
