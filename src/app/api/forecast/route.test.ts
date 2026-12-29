import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as forecast } from './route';
import { POST as sale } from '../safety-guards/route';
import { GET as menus, POST as createMenu } from '../menus/route';
import { DELETE as removeMenu } from '../menus/[id]/route';
import { POST as calculate } from '../bom/calculate/route';
import { POST as addIngredient } from '../ingredients/route';
import { POST as receive } from '../inventory/route';
import { localBatches } from '@/lib/stock/local';
import { todayWib } from '@/lib/domain/stock';
import { shiftDate } from '@/lib/domain/forecast';

vi.mock('next/server', async importOriginal => ({
  ...await importOriginal<typeof import('next/server')>(),
  connection: async () => {},
}));

const post = (data: unknown) => new Request('http://localhost/api', {
  method: 'POST', body: JSON.stringify(data),
});

beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'development');
  for (const key of ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY']) {
    vi.stubEnv(key, '');
  }
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('Alur prediksi permintaan', () => {
  it('menghitung dari transaksi tersimpan lalu mengecek stok sesuai tanggal rencana tanpa mengubahnya', async () => {
    const today = todayWib();
    const ingredient = await addIngredient(post({ name: 'Beras', unit: 'kg', safety_stock: 0 }));
    const ingredient_id = (await ingredient.json()).data.id;
    for (const [days, quantity] of [[1, 4], [2, 0.5]]) {
      const res = await receive(post({ ingredient_id, quantity, expires_at: shiftDate(today, days) }));
      expect(res.status).toBe(201);
    }
    const before = await localBatches();
    const recipe = { name: 'Nasi', recipe_items: [{ ingredient_id, quantity_per_portion: 0.1 }] };
    const created = await createMenu(post(recipe));
    expect(created.status).toBe(201);
    const menu_id = (await created.json()).data.id;
    expect((await createMenu(post(recipe))).status).toBe(409);
    expect((await (await menus()).json()).data[0].recipe_items[0].ingredient.name).toBe('Beras');

    const tx = { action: 'create_sales_transaction', menu_id, order_date: shiftDate(today, -1), portions: 12 };
    for (const row of [tx, { ...tx, order_date: shiftDate(today, -2), portions: 8 },
      { ...tx, order_type: 'event', portions: 120 }, { ...tx, order_date: today, portions: 50 }]) {
      expect((await sale(post(row))).status).toBe(201);
    }
    const response = await forecast();
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    const { data } = await response.json();
    expect(data.menus[0]).toMatchObject({ menuId: menu_id, included: 2, excluded: 1 });
    const { portions } = data.menus[0].predictions[1];
    expect(portions).toBe(10);
    const plan = await calculate(post({ referenceDate: data.dates[1], portions: [{ menuId: menu_id, portions }] }));
    expect((await plan.json()).data.items[0]).toMatchObject({
      usableStock: 0.5, expiredStockIgnored: 4, totalRequired: 1, netPurchaseNeeded: 0.5,
    });
    expect(await localBatches()).toEqual(before);
    const removed = await removeMenu(new Request('http://localhost'), { params: Promise.resolve({ id: menu_id }) });
    expect(removed.status).toBe(200);
    expect((await (await forecast()).json()).data).toMatchObject({ menus: [], unassigned: 3 });
  }, 30000);

  it('menolak tanggal fiktif dan porsi yang tidak sah', async () => {
    const tx = { action: 'create_sales_transaction', order_date: '2026-02-01', portions: 5 };
    for (const row of [{ ...tx, order_date: '2026-02-30' }, { ...tx, portions: 0 }, { ...tx, portions: 1.1 }]) {
      expect((await sale(post(row))).status).toBe(400);
    }
  });

  it('membaca seluruh halaman Supabase tanpa memuat identitas pelanggan', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.invalid');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test');
    const row = { menu_id: crypto.randomUUID(), order_date: shiftDate(todayWib(), -1), portions: 3,
      is_anomaly: false, order_type: 'regular' };
    const requests: URL[] = [];
    vi.stubGlobal('fetch', async (input: string) => {
      requests.push(new URL(input));
      const id = requests.length;
      return Response.json(id <= 2 ? [{ ...row, id: String(id) }] : []);
    });
    const response = await forecast();
    expect(response.status).toBe(200);
    expect((await response.json()).data.menus[0].predictions[0].portions).toBe(6);
    expect(requests[0].searchParams.get('select')).not.toContain('customer_label');
    expect(requests[1].searchParams.get('id')).toBe('gt.1');
    expect(requests[2].searchParams.get('id')).toBe('gt.2');
  });
});
