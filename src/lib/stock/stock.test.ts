import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { POST as addIngredient } from '@/app/api/ingredients/route';
import { DELETE as deleteIngredient } from '@/app/api/ingredients/[id]/route';
import { POST as receive } from '@/app/api/inventory/route';
import { GET as history, POST as change } from '@/app/api/inventory/movements/route';
import { auditInventory } from '@/lib/domain/inventory-audit';
import { planMovement, type StockHistory } from '@/lib/domain/stock';
import { localBatches, localIngredients, localStockEnabled } from './local';

function post(body: unknown) {
  return new Request('http://localhost/api/inventory', { method: 'POST', body: JSON.stringify(body) });
}

beforeAll(() => {
  vi.stubEnv('NODE_ENV', 'development');
  for (const key of ['NEXT_PUBLIC_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_ANON_KEY','SUPABASE_SERVICE_ROLE_KEY']) {
    vi.stubEnv(key, '');
  }
});
afterAll(() => vi.unstubAllEnvs());

async function setup(name: string) {
  const response = await addIngredient(post({ name, unit: 'kg', safety_stock: 1 }));
  const ingredient_id = (await response.json()).data.id;
  for (const [quantity, expires_at] of [[1.5,'2099-02-01'], [0.3,'2099-01-01'], [5,'2000-05-01']]) {
    const added = await receive(post({ ingredient_id, quantity, expires_at }));
    expect(added.status).toBe(201);
  }
  const audit = async () => auditInventory(await localIngredients(), await localBatches(), '2026-12-01')
    .items.find(row => row.ingredient.id === ingredient_id)!;
  return { ingredient_id, audit, batches: (await audit()).batches };
}

async function movements(name: string) {
  const rows: StockHistory[] = (await (await history()).json()).data;
  return rows.filter(row => row.ingredient_name === name);
}

describe('mutasi stok PostgreSQL', () => {
  it('mengambil pecahan dari dua batch sesuai urutan kedaluwarsa dan mencatat riwayat', async () => {
    const { ingredient_id, audit, batches } = await setup('Cabai');
    const changes = planMovement([...batches].reverse(), 'out', '', 1.1, '2026-12-01');
    expect(changes).toEqual([
      { batch_id: batches[1].id, before_qty: 0.3, after_qty: 0 },
      { batch_id: batches[2].id, before_qty: 1.5, after_qty: 0.7 },
    ]);
    expect((await change(post({ ingredient_id, kind: 'out', changes, notes: 'Dapur' }))).status).toBe(200);
    expect(await audit()).toMatchObject({ usableStock: 0.7, expiredStock: 5, status: 'kritis' });
    expect((await movements('Cabai')).map(row => row.kind)).toEqual(['out','out','in','in','in']);
  }, 20000);

  it('mengoreksi saldo satu batch dan mempertahankan riwayat setelah bahan dihapus', async () => {
    const { ingredient_id, batches, audit } = await setup('Susu');
    const changes = planMovement(batches, 'count', batches[1].id, 2.75, '2026-12-01');
    const body = { ingredient_id, kind: 'count', changes };
    expect((await change(post({ ...body, notes: ' ' }))).status).toBe(400);
    expect((await change(post({ ...body, notes: 'Hitung ulang' }))).status).toBe(200);
    expect((await audit()).usableStock).toBe(4.25);
    expect((await movements('Susu'))[0]).toMatchObject({ kind: 'count', before_qty: 0.3, after_qty: 2.75 });
    await deleteIngredient(new Request('http://localhost'), { params: Promise.resolve({ id: ingredient_id }) });
    expect((await movements('Susu')).filter(row => row.kind === 'delete')).toHaveLength(3);
  });

  it('menolak batch basi, stok tidak cukup dan angka di luar presisi', async () => {
    const { ingredient_id, batches } = await setup('Tomat');
    for (const n of [1.801, 0.0001, -1, 0]) expect(planMovement(batches, 'out', '', n, '2026-12-01')).toEqual([]);
    expect(planMovement(batches, 'out', batches[1].id, 0.4, '2026-12-01')).toEqual([]);
    for (const after_qty of [4, -1, 0.1234, 6]) {
      const changes = [{ batch_id: batches[0].id, before_qty: 5, after_qty }];
      expect((await change(post({ ingredient_id, kind: 'out', notes: '', changes }))).status).toBe(400);
    }
    expect(await movements('Tomat')).toHaveLength(3);
  });

  it('membatalkan semua perubahan jika satu saldo berbeda dan mencegah pengiriman ulang', async () => {
    const { ingredient_id, batches, audit } = await setup('Beras');
    const changes = planMovement(batches, 'out', '', 1, '2026-12-01').sort((a,b) => a.batch_id.localeCompare(b.batch_id));
    const body = { ingredient_id, changes, notes: '', kind: 'out' };
    changes[1].before_qty += 1;
    expect((await change(post(body))).status).toBe(409);
    expect((await audit()).usableStock).toBe(1.8);
    expect(await movements('Beras')).toHaveLength(3);
    changes[1].before_qty = Number((changes[1].before_qty - 1).toFixed(3));
    const results = await Promise.all([change(post(body)), change(post(body))]);
    expect(results.map(r => r.status).sort()).toEqual([200,409]);
    expect((await audit()).usableStock).toBe(0.8);
  });

  it('tidak memakai gudang sementara di produksi atau jika konfigurasi Supabase terisi sebagian', () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(localStockEnabled()).toBe(false);
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.invalid');
    expect(localStockEnabled()).toBe(false);
  });
});
