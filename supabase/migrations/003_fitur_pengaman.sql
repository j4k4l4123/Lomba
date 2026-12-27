-- FreshFlow AI — Fitur Pengaman (Branch: Ega_Land)
-- 1. Price Spike Alert (>15%)
-- 2. Fallback Supplier Switching
-- 3. Filter Anomali Pesanan Besar (katering/acara)
-- 4. Pengingat Persetujuan Bertingkat (21.00 & 22.00 WIB)
-- Skema PostgreSQL untuk Supabase (TANPA data dummy / seed data)

create extension if not exists pgcrypto;

-- Pastikan fungsi trigger updated_at tersedia
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 1. Master Pemasok Terpadu (dipakai bersama oleh Fitur Pengaman & Retur Supplier)
create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  contact_name text,
  phone text,
  contact_phone text,
  email text,
  address text,
  notes text,
  estimated_delivery_time text,
  priority_rank integer not null default 1 check (priority_rank > 0),
  api_status text not null default 'online' check (api_status in ('online', 'offline', 'degraded')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Pastikan seluruh kolom terpadu tersedia meskipun tabel suppliers sudah dibuat lebih dulu
alter table public.suppliers
  add column if not exists contact_name text,
  add column if not exists phone text,
  add column if not exists contact_phone text,
  add column if not exists email text,
  add column if not exists address text,
  add column if not exists notes text,
  add column if not exists estimated_delivery_time text,
  add column if not exists priority_rank integer not null default 1 check (priority_rank > 0),
  add column if not exists api_status text not null default 'online' check (api_status in ('online', 'offline', 'degraded')),
  add column if not exists is_active boolean not null default true;

update public.suppliers
set
  phone = coalesce(nullif(btrim(phone), ''), nullif(btrim(contact_phone), '')),
  contact_phone = coalesce(nullif(btrim(contact_phone), ''), nullif(btrim(phone), ''))
where (nullif(btrim(phone), '') is null and nullif(btrim(contact_phone), '') is not null)
   or (nullif(btrim(contact_phone), '') is null and nullif(btrim(phone), '') is not null);

-- 2. Katalog Harga & Ketersediaan Stok per Pemasok
create table if not exists public.supplier_catalog (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.suppliers(id) on delete cascade,
  ingredient_id uuid not null references public.ingredients(id) on delete cascade,
  unit_price numeric(14, 2) not null check (unit_price >= 0),
  available_stock numeric(12, 3) not null default 0 check (available_stock >= 0),
  is_primary boolean not null default false,
  is_available boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (supplier_id, ingredient_id)
);

-- 3. Riwayat Harga Mingguan Bahan Baku (acuan Price Spike Alert >15%)
create table if not exists public.ingredient_price_history (
  id uuid primary key default gen_random_uuid(),
  ingredient_id uuid not null references public.ingredients(id) on delete cascade,
  supplier_id uuid references public.suppliers(id) on delete set null,
  unit_price numeric(14, 2) not null check (unit_price >= 0),
  recorded_at date not null,
  created_at timestamptz not null default now()
);

-- 4. Transaksi Penjualan (acuan Filter Anomali Pesanan Besar)
create table if not exists public.sales_transactions (
  id uuid primary key default gen_random_uuid(),
  menu_id uuid references public.menus(id) on delete set null,
  order_date date not null,
  portions integer not null check (portions > 0),
  order_type text not null default 'regular' check (order_type in ('regular', 'catering', 'event', 'bulk')),
  customer_label text,
  is_anomaly boolean not null default false,
  anomaly_reason text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 5. Draf Purchase Order (acuan Pengingat Persetujuan Bertingkat)
create table if not exists public.draft_purchase_orders (
  id uuid primary key default gen_random_uuid(),
  po_reference text not null unique,
  status text not null default 'pending_approval'
    check (status in ('pending_approval', 'approved', 'revised', 'rejected', 'expired')),
  total_estimated_amount numeric(14, 2) not null default 0 check (total_estimated_amount >= 0),
  target_date date not null,
  reminder_stage smallint not null default 0 check (reminder_stage in (0, 1, 2)),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 6. Log Pengingat Persetujuan (21.00 & 22.00 WIB)
create table if not exists public.po_reminders (
  id uuid primary key default gen_random_uuid(),
  draft_po_id uuid not null references public.draft_purchase_orders(id) on delete cascade,
  stage smallint not null check (stage in (1, 2)),
  scheduled_label text not null,
  channel text not null default 'dashboard' check (channel in ('dashboard', 'whatsapp')),
  message text not null,
  triggered_at timestamptz not null default now(),
  unique (draft_po_id, stage)
);

-- Index untuk mempercepat query fitur pengaman
create index if not exists idx_supplier_catalog_ingredient
  on public.supplier_catalog (ingredient_id, is_primary);

create index if not exists idx_price_history_ingredient_date
  on public.ingredient_price_history (ingredient_id, recorded_at desc);

create index if not exists idx_sales_transactions_date_type
  on public.sales_transactions (order_date desc, order_type);

create index if not exists idx_draft_po_status_stage
  on public.draft_purchase_orders (status, reminder_stage);

-- Trigger updated_at (memakai ulang fungsi public.set_updated_at() dari 001)
drop trigger if exists trg_suppliers_updated_at on public.suppliers;
create trigger trg_suppliers_updated_at
  before update on public.suppliers
  for each row execute function public.set_updated_at();

drop trigger if exists trg_supplier_catalog_updated_at on public.supplier_catalog;
create trigger trg_supplier_catalog_updated_at
  before update on public.supplier_catalog
  for each row execute function public.set_updated_at();

drop trigger if exists trg_sales_transactions_updated_at on public.sales_transactions;
create trigger trg_sales_transactions_updated_at
  before update on public.sales_transactions
  for each row execute function public.set_updated_at();

drop trigger if exists trg_draft_purchase_orders_updated_at on public.draft_purchase_orders;
create trigger trg_draft_purchase_orders_updated_at
  before update on public.draft_purchase_orders
  for each row execute function public.set_updated_at();

-- Row Level Security (RLS)
-- CATATAN: Policy terbuka untuk prototipe awal (selaras dengan migrasi 001).
alter table public.suppliers enable row level security;
alter table public.supplier_catalog enable row level security;
alter table public.ingredient_price_history enable row level security;
alter table public.sales_transactions enable row level security;
alter table public.draft_purchase_orders enable row level security;
alter table public.po_reminders enable row level security;

drop policy if exists "Prototype allow all on suppliers" on public.suppliers;
create policy "Prototype allow all on suppliers"
  on public.suppliers for all using (true) with check (true);

drop policy if exists "Prototype allow all on supplier_catalog" on public.supplier_catalog;
create policy "Prototype allow all on supplier_catalog"
  on public.supplier_catalog for all using (true) with check (true);

drop policy if exists "Prototype allow all on ingredient_price_history" on public.ingredient_price_history;
create policy "Prototype allow all on ingredient_price_history"
  on public.ingredient_price_history for all using (true) with check (true);

drop policy if exists "Prototype allow all on sales_transactions" on public.sales_transactions;
create policy "Prototype allow all on sales_transactions"
  on public.sales_transactions for all using (true) with check (true);

drop policy if exists "Prototype allow all on draft_purchase_orders" on public.draft_purchase_orders;
create policy "Prototype allow all on draft_purchase_orders"
  on public.draft_purchase_orders for all using (true) with check (true);

drop policy if exists "Prototype allow all on po_reminders" on public.po_reminders;
create policy "Prototype allow all on po_reminders"
  on public.po_reminders for all using (true) with check (true);
