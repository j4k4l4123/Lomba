import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { auditInventory } from '@/lib/domain/inventory-audit';
import { planMovement, todayWib, type Movement } from '@/lib/domain/stock';
import { summarizeWarehouse, wastePercent, type WarehouseReport } from '@/lib/domain/warehouse-report';
import type { InventoryBatch } from '@/lib/domain/types';
import { localBatches, localIngredients, localQuery } from '@/lib/stock/local';
import { GET } from './route';
import { POST as receive } from '../route';
import { PATCH as price, DELETE as remove } from '../[id]/route';
import { POST as change } from '../movements/route';
import { POST as createReturn } from '../../returns/route';

const post = (body: unknown) => new Request('http://localhost/api', { method: 'POST', body: JSON.stringify(body) });
const context = (id: string) => ({ params: Promise.resolve({ id }) });
const report = (start = todayWib(), end = todayWib()) =>
  GET(new Request(`http://localhost/api/inventory/report?start=${start}&end=${end}`));
async function summary(location = '', date = todayWib()) {
  const res = await report(date, date);
  const json = await res.json();
  expect(res.status, json.error).toBe(200);
  return summarizeWarehouse((json.data as WarehouseReport).rows, location);
}

let rice: string, milk: string;
beforeAll(async () => {
  vi.stubEnv('NODE_ENV', 'development');
  for (const key of ['NEXT_PUBLIC_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_ANON_KEY','SUPABASE_SERVICE_ROLE_KEY']) {
    vi.stubEnv(key, '');
  }
  [rice, milk] = await localQuery<string>("insert into ingredients(name,unit) values ('Beras','kg'),('Susu','L') returning id as data");
}, 30000);
beforeEach(async () => {
  await localQuery('delete from inventory_batches');
  await localQuery('delete from stock_movements');
});
afterAll(() => vi.unstubAllEnvs());

async function batch(ingredient_id: string, quantity: number, unit_cost: number | null,
  storage_location = 'Gudang A', expires_at = '2099-12-01') {
  const res = await receive(post({ ingredient_id, quantity, unit_cost, storage_location, expires_at }));
  expect(res.status).toBe(201);
  return (await res.json()).data as InventoryBatch;
}
async function move(ingredient_id: string, kind: Movement['kind'], quantity: number, id = '', notes = '') {
  const audit = auditInventory(await localIngredients(), await localBatches(), todayWib());
  const { batches } = audit.items.find(i => i.ingredient.id === ingredient_id)!;
  const changes = planMovement(batches, kind, id, quantity, todayWib());
  return change(post({ ingredient_id, kind, changes, notes }));
}

describe('Nilai gudang, pemakaian, dan bahan terbuang', () => {
  it('mengalikan harga per batch, memisahkan lokasi dan menghitung persentase per bahan', async () => {
    await batch(rice, 2, 10000, 'Gudang A', '2099-01-01');
    const second = await batch(rice, 5, 12000, 'Gudang B');
    await batch(milk, 3, 15000);
    expect((await summary()).total.stock.amount).toBe(125000);
    expect((await move(rice, 'out', 3)).status).toBe(200);
    expect((await move(rice, 'waste', 1, second.id, 'Basah')).status).toBe(200);
    expect((await move(milk, 'out', 0.5)).status).toBe(200);
    const data = await summary();
    expect(data.total.stock).toMatchObject({ entries: 2, amount: 73500, unpriced: 0 });
    expect(data.total.used.amount).toBe(39500);
    expect(data.total.waste.amount).toBe(12000);
    expect(data.units.map(g => [g.unit, g.used.quantity, g.waste.quantity])).toEqual([['kg',3,1],['L',0.5,0]]);
    expect(data.activity[0].used).toMatchObject({ quantity: 3, amount: 32000 });
    expect(wastePercent(data.activity[0].used.quantity, data.activity[0].waste.quantity)).toBe(25);
    expect(data.locations.map(g => [g.label, g.stock.amount])).toEqual([['Gudang A',37500],['Gudang B',36000]]);
    const b = await summary('Gudang B');
    expect(b.total.used.amount).toBe(12000);
    expect(b.inventory[0].stock.quantity).toBe(3);
  });

  it('memisahkan kedaluwarsa dari terbuang dan mencatat harga walaupun batch habis', async () => {
    const old = await batch(milk, 1.125, 12000, 'Kulkas', '2001-01-01');
    expect((await summary()).total.expired.amount).toBe(13500);
    expect((await summary()).activity).toHaveLength(0);
    expect((await move(milk, 'out', 1, old.id)).status).toBe(400);
    expect((await move(milk, 'waste', 1.125, old.id, 'Kedaluwarsa')).status).toBe(200);
    const data = await summary();
    expect(data.total.stock.amount).toBe(0);
    expect(data.activity[0].waste).toMatchObject({ quantity: 1.125, amount: 13500 });
    expect(wastePercent(0, 1.125)).toBe(100);
    expect(wastePercent(0, 0)).toBe(0);
    expect(await localBatches()).toHaveLength(0);
  });

  it('menolak pembuangan tanpa alasan, melebihi saldo, menambah saldo atau diajukan dua kali', async () => {
    const b = await batch(rice, 2, 10000);
    expect((await move(rice, 'waste', 1, b.id, ' ')).status).toBe(400);
    expect((await move(rice, 'waste', 3, b.id, 'Hama')).status).toBe(400);
    const waste = (after_qty: number) => change(post({ ingredient_id: rice, kind: 'waste', notes: 'Hama',
      changes: [{ batch_id: b.id, before_qty: 2, after_qty }] }));
    expect((await waste(3)).status).toBe(400);
    expect((await Promise.all([waste(1), waste(1)])).map(r => r.status).sort()).toEqual([200,409]);
    expect((await summary()).total.waste.amount).toBe(10000);
  });

  it('menandai harga kosong, membedakan harga nol dan mempertahankan harga saat mutasi', async () => {
    const b = await batch(rice, 2, null);
    await batch(milk, 2, 0);
    expect((await summary()).total.stock).toMatchObject({ amount: 0, unpriced: 1, entries: 2 });
    await move(rice, 'out', 0.5, b.id);
    const setCost = (unit_cost: number, previous_cost: number | null) =>
      price(post({ unit_cost, previous_cost }), context(b.id));
    expect((await setCost(10000, null)).status).toBe(200);
    expect((await setCost(11000, null)).status).toBe(409);
    await move(rice, 'out', 0.25, b.id);
    expect((await setCost(12000, 10000)).status).toBe(200);
    const data = await summary();
    expect(data.total.used).toMatchObject({ amount: 2500, unpriced: 1 });
    expect(data.activity[0].used.quantity).toBe(0.75);
    expect(data.total.stock).toMatchObject({ amount: 15000, unpriced: 0 });
    for (const unit_cost of [-1, 1.234, 1e12]) {
      expect((await setCost(unit_cost, 12000)).status).toBe(400);
      expect((await receive(post({ ingredient_id: rice, quantity: 1, unit_cost, expires_at: '2099-01-01' }))).status).toBe(400);
    }
  });

  it('membatalkan mutasi bila harga berubah sejak pratinjau termasuk dari harga kosong', async () => {
    const b = await batch(rice, 3, 12500);
    const use = (unit_cost: number | null) => change(post({
      ingredient_id: rice, kind: 'out', notes: '',
      changes: [{ batch_id: b.id, before_qty: 3, after_qty: 2, unit_cost }],
    }));
    expect((await use(null)).status).toBe(409);
    expect((await use(10000)).status).toBe(409);
    expect((await use(12500)).status).toBe(200);
    expect((await summary()).total.used.amount).toBe(12500);
  });

  it('mengabaikan retur, koreksi dan penghapusan tanpa menebak jenis mutasi dari catatan', async () => {
    const b = await batch(rice, 5, 1000);
    const [supplier_id] = await localQuery<string>("insert into suppliers(name) values ('Pasar') returning id as data");
    const res = await createReturn(post({ supplier_id, items: [{
      ingredient_id: rice, item_name: 'Beras', item_category: 'bahan', quantity: 1, unit: 'kg',
      reason: 'rusak', inventory_batch_id: b.id, deduct_from_batch: true,
    }] }));
    expect(res.status).toBe(201);
    expect((await move(rice, 'count', 3, b.id, 'Opname')).status).toBe(200);
    expect((await summary()).total.stock.amount).toBe(3000);
    expect((await summary()).activity).toHaveLength(0);
    await move(rice, 'out', 1, b.id, 'Retur ' + (await res.json()).data.return_number);
    await remove(post({}), context(b.id));
    const data = await summary();
    expect(data.total.used.amount).toBe(1000);
    expect(data.total.waste.entries).toBe(0);
    expect(data.total.stock.entries).toBe(0);
  });

  it('mengambil seluruh periode termasuk batas tengah malam WIB tanpa mengubah nilai stok saat ini', async () => {
    const b = await batch(rice, 110, 100);
    await localQuery(`insert into stock_movements
      (created_at, ingredient_id,ingredient_name,unit,batch_id,storage_location,expires_at,kind,before_qty,after_qty,unit_cost)
      select '2020-02-01T17:00:00Z'::timestamptz + n * interval '1 day' / 101,
      $1,'Beras','kg',$2,'Gudang A','2099-12-01','out',1,0,100 from generate_series(-1,101) n`, [rice, b.id]);
    const data = await summary('', '2020-02-02');
    expect(data.activity[0].used).toMatchObject({ entries: 101, quantity: 101, amount: 10100 });
    expect(data.total.stock.amount).toBe(11000);
    expect((await summary()).activity).toHaveLength(0);
    expect((await report('2020-02-30')).status).toBe(400);
    expect((await report('2020-02-03','2020-02-01')).status).toBe(400);
  });
});
