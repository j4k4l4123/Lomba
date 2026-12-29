import type { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Ingredient, InventoryBatch, MenuWithRecipe } from '@/lib/domain/types';

export function localStockEnabled() {
  return process.env.NODE_ENV === 'development' &&
    !process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
    !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() &&
    !process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
}

// PostgreSQL sementara untuk pengembangan. Gunakan migrasi yang sama dengan Supabase.
export async function createStockPreview() {
  const { PGlite } = await import('@electric-sql/pglite');
  const { pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto');
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls;');
  for (const file of ['001_audit_gudang_dan_resep.sql', '006_mutasi_stok.sql']) {
    await db.exec(await readFile(join(process.cwd(), 'supabase/migrations', file), 'utf8'));
  }
  return db;
}

const runtime = globalThis as typeof globalThis & {
  stockPreview?: Promise<PGlite>;
  warehouseReadyV12?: Promise<PGlite>;
  scheduledStock?: boolean;
};

// Reuse the in-memory warehouse and a single server timer across hot reloads.
async function startLocalScheduler() {
  const db = await (runtime.stockPreview ??= createStockPreview());
  for (const file of [
    '003_fitur_pengaman.sql', '004_retur_bahan_baku.sql', '007_otomasi_gudang.sql',
    '008_pesanan_pembelian.sql', '009_pembukuan.sql', '010_pengaman_pembelian.sql',
    '011_retur_stok.sql', '012_laporan_gudang.sql',
  ]) {
    await db.exec(await readFile(join(process.cwd(), 'supabase/migrations', file), 'utf8'));
  }
  if (!process.env.VITEST && !runtime.scheduledStock) {
    const tick = () => db.query('select public.run_stock_check(false)');
    await tick();
    setInterval(() => {
      void tick().catch(error => console.error('Pemeriksaan stok lokal gagal', error));
    }, 30_000).unref();
    runtime.scheduledStock = true;
  }
  return db;
}

export async function localQuery<T>(sql: string, params: unknown[] = []) {
  if (!localStockEnabled()) throw new Error('Mode lokal tidak aktif.');
  const db = await (runtime.warehouseReadyV12 ??= startLocalScheduler());
  const result = await db.query<{ data: T }>(sql, params);
  return result.rows.map(row => row.data);
}

// JSON PostgreSQL menjaga tanggal sebagai YYYY-MM-DD dan kuantitas sebagai angka.
export function localIngredients() {
  return localQuery<Ingredient>('select to_jsonb(i) as data from ingredients i order by name');
}

export function localBatches() {
  return localQuery<InventoryBatch>('select to_jsonb(b) as data from inventory_batches b order by expires_at');
}

export function localMenus() {
  return localQuery<MenuWithRecipe>(`
    select to_jsonb(m) || jsonb_build_object('recipe_items', coalesce((
      select jsonb_agg(to_jsonb(r) || jsonb_build_object('ingredient', to_jsonb(i)) order by i.name)
      from recipe_items r join ingredients i on i.id=r.ingredient_id where r.menu_id=m.id
    ), '[]'::jsonb)) as data from menus m order by m.name`);
}
