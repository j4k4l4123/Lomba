-- FreshFlow AI — Fitur Retur Barang, Bahan & Alat ke Supplier (Branch: Andre)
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

-- 1. Master Supplier Terpadu (kompatibel penuh dengan 003_fitur_pengaman.sql)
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

-- Pastikan seluruh kolom terpadu tersedia meskipun tabel suppliers sudah dibuat dari 003_fitur_pengaman.sql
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

-- 2. Dokumen / Pengajuan Retur ke Supplier
create table if not exists public.supplier_returns (
  id uuid primary key default gen_random_uuid(),
  return_number text not null unique,
  supplier_id uuid not null references public.suppliers(id) on delete restrict,
  return_date date not null default current_date,
  status text not null default 'draft' check (
    status in ('draft', 'diajukan', 'disetujui', 'dikirim', 'selesai', 'ditolak')
  ),
  resolution_type text not null default 'penggantian_barang' check (
    resolution_type in ('penggantian_barang', 'potong_tagihan', 'refund_dana')
  ),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Detail Item Retur (Mendukung Kategori: Bahan, Barang, dan Alat)
create table if not exists public.supplier_return_items (
  id uuid primary key default gen_random_uuid(),
  return_id uuid not null references public.supplier_returns(id) on delete cascade,
  item_category text not null check (item_category in ('bahan', 'barang', 'alat')),
  ingredient_id uuid references public.ingredients(id) on delete set null,
  inventory_batch_id uuid references public.inventory_batches(id) on delete set null,
  item_name text not null,
  unit text not null,
  quantity numeric(12, 3) not null check (quantity > 0),
  unit_price numeric(14, 2) not null default 0 check (unit_price >= 0),
  reason text not null check (
    reason in (
      'rusak',
      'kedaluwarsa',
      'hampir_basi',
      'tidak_sesuai',
      'kelebihan_kirim',
      'cacat_produksi',
      'lainnya'
    )
  ),
  condition_notes text,
  deducted_from_batch boolean not null default false,
  created_at timestamptz not null default now()
);

-- Index untuk mempercepat query retur & pelacakan item
create index if not exists idx_supplier_returns_supplier_date
  on public.supplier_returns (supplier_id, return_date desc);

create index if not exists idx_supplier_returns_status
  on public.supplier_returns (status);

create index if not exists idx_supplier_return_items_return
  on public.supplier_return_items (return_id);

create index if not exists idx_supplier_return_items_category
  on public.supplier_return_items (item_category);

-- Trigger updated_at
drop trigger if exists trg_suppliers_updated_at on public.suppliers;
create trigger trg_suppliers_updated_at
  before update on public.suppliers
  for each row execute function public.set_updated_at();

drop trigger if exists trg_supplier_returns_updated_at on public.supplier_returns;
create trigger trg_supplier_returns_updated_at
  before update on public.supplier_returns
  for each row execute function public.set_updated_at();

-- Row Level Security (RLS) — selaras dengan 001_audit_gudang_dan_resep.sql
alter table public.suppliers enable row level security;
alter table public.supplier_returns enable row level security;
alter table public.supplier_return_items enable row level security;

drop policy if exists "Prototype allow all on suppliers" on public.suppliers;
create policy "Prototype allow all on suppliers"
  on public.suppliers for all
  using (true)
  with check (true);

drop policy if exists "Prototype allow all on supplier_returns" on public.supplier_returns;
create policy "Prototype allow all on supplier_returns"
  on public.supplier_returns for all
  using (true)
  with check (true);

drop policy if exists "Prototype allow all on supplier_return_items" on public.supplier_return_items;
create policy "Prototype allow all on supplier_return_items"
  on public.supplier_return_items for all
  using (true)
  with check (true);
