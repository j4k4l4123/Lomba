-- FreshFlow AI — Fitur 1: Audit Gudang & Kalkulasi Resep (BOM)
-- Skema PostgreSQL untuk Supabase (TANPA data dummy / seed data)

create extension if not exists pgcrypto;

-- 1. Master Bahan Baku Segar (Perishable Ingredients)
create table if not exists public.ingredients (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  unit text not null,
  shelf_life_days integer not null default 3 check (shelf_life_days > 0),
  safety_stock numeric(12, 3) not null default 0 check (safety_stock >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Batch Stok Gudang / Kulkas dengan Tanggal Kedaluwarsa
create table if not exists public.inventory_batches (
  id uuid primary key default gen_random_uuid(),
  ingredient_id uuid not null references public.ingredients(id) on delete cascade,
  quantity numeric(12, 3) not null check (quantity >= 0),
  expires_at date not null,
  storage_location text not null default 'Kulkas Utama',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Daftar Menu Usaha Kuliner / Cloud Kitchen
create table if not exists public.menus (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. Komposisi Resep / Bill of Materials (BOM) per 1 Porsi Menu
create table if not exists public.recipe_items (
  id uuid primary key default gen_random_uuid(),
  menu_id uuid not null references public.menus(id) on delete cascade,
  ingredient_id uuid not null references public.ingredients(id) on delete cascade,
  quantity_per_portion numeric(12, 3) not null check (quantity_per_portion > 0),
  unique (menu_id, ingredient_id)
);

-- Index untuk mempercepat query audit & BOM
create index if not exists idx_inventory_batches_ingredient_expiry
  on public.inventory_batches (ingredient_id, expires_at);

create index if not exists idx_recipe_items_menu
  on public.recipe_items (menu_id);

-- Trigger otomatis untuk memperbarui kolom updated_at
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_ingredients_updated_at on public.ingredients;
create trigger trg_ingredients_updated_at
  before update on public.ingredients
  for each row execute function public.set_updated_at();

drop trigger if exists trg_inventory_batches_updated_at on public.inventory_batches;
create trigger trg_inventory_batches_updated_at
  before update on public.inventory_batches
  for each row execute function public.set_updated_at();

drop trigger if exists trg_menus_updated_at on public.menus;
create trigger trg_menus_updated_at
  before update on public.menus
  for each row execute function public.set_updated_at();

-- Row Level Security (RLS)
-- CATATAN: Policy di bawah ini bersifat terbuka untuk prototipe awal (tanpa login).
-- Sebelum masuk produksi publik, perketat policy menggunakan Supabase Auth (auth.uid()).
alter table public.ingredients enable row level security;
alter table public.inventory_batches enable row level security;
alter table public.menus enable row level security;
alter table public.recipe_items enable row level security;

drop policy if exists "Prototype allow all on ingredients" on public.ingredients;
create policy "Prototype allow all on ingredients"
  on public.ingredients for all
  using (true)
  with check (true);

drop policy if exists "Prototype allow all on inventory_batches" on public.inventory_batches;
create policy "Prototype allow all on inventory_batches"
  on public.inventory_batches for all
  using (true)
  with check (true);

drop policy if exists "Prototype allow all on menus" on public.menus;
create policy "Prototype allow all on menus"
  on public.menus for all
  using (true)
  with check (true);

drop policy if exists "Prototype allow all on recipe_items" on public.recipe_items;
create policy "Prototype allow all on recipe_items"
  on public.recipe_items for all
  using (true)
  with check (true);
