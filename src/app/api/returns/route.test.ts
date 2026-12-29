import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { localBatches, localQuery } from '@/lib/stock/local';
import { todayWib } from '@/lib/domain/stock';
import type { SupplierReturnWithDetails } from '@/lib/domain/types';
import { GET as suppliers, POST as addSupplier } from '../suppliers/route';
import { DELETE as removeSupplier } from '../suppliers/[id]/route';
import { GET as dashboard, POST as manage } from '../safety-guards/route';
import { GET, POST } from './route';
import { DELETE, PATCH } from './[id]/route';

const request = (body: unknown = {}) => new Request('http://localhost/api', {
  method: 'POST', body: JSON.stringify(body),
});
const context = (id: string) => ({ params: Promise.resolve({ id }) });
const update = (id: string, status: string, expected_status?: string) =>
  PATCH(request({ status, expected_status }), context(id));
const list = async (): Promise<SupplierReturnWithDetails[]> => (await (await GET()).json()).data.items;
const balance = async (id: string) => (await localBatches()).find(b => b.id === id)?.quantity;
const batch = async (quantity: number) => (await localQuery<string>(`
  insert into inventory_batches(ingredient_id,quantity,expires_at) values ($1,$2,'2020-01-01')
  returning id as data`, [ingredient_id, quantity]))[0];
const line = (inventory_batch_id: string, quantity: number) => ({
  item_category: 'bahan', item_name: 'Susu', ingredient_id, inventory_batch_id, unit: 'L',
  quantity, unit_price: 10000, reason: 'kedaluwarsa', deduct_from_batch: true,
});
const create = (items: unknown[], status='diajukan', submission_id=crypto.randomUUID()) =>
  POST(request({ supplier_id, items, status, submission_id }));

let supplier_id: string, ingredient_id: string;
beforeAll(async () => {
  vi.stubEnv('NODE_ENV', 'development');
  for (const key of ['NEXT_PUBLIC_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_ANON_KEY','SUPABASE_SERVICE_ROLE_KEY']) {
    vi.stubEnv(key, '');
  }
  [ingredient_id] = await localQuery<string>("insert into ingredients(name,unit) values ('Susu','L') returning id as data");
  const response = await addSupplier(request({ name: 'Koperasi', phone: '0812' }));
  expect(response.status).toBe(201);
  supplier_id = (await response.json()).data.id;
}, 30000);
afterAll(() => vi.unstubAllEnvs());

describe('Retur pemasok dan stok gudang', () => {
  it('berbagi kontak dengan pengadaan dan menjaga pemasok yang memiliki katalog', async () => {
    expect((await addSupplier(request({ name: 'Koperasi' }))).status).toBe(409);
    const data = (await (await dashboard(new Request('http://localhost/api/safety-guards'))).json()).data;
    expect(data.suppliers).toContainEqual(expect.objectContaining({ id: supplier_id, contact_phone: '0812' }));
    const res = await manage(request({ action: 'create_supplier', name: 'Pabrik', contact_phone: '0832' }));
    const id = (await res.json()).data.id;
    expect((await (await suppliers()).json()).data).toContainEqual(expect.objectContaining({ id, phone: '0832' }));
    expect((await manage(request({ action: 'upsert_catalog_item', supplier_id: id, ingredient_id,
      unit_price: 15000, available_stock: 1 }))).status).toBe(201);
    expect((await removeSupplier(request(), context(id))).status).toBe(409);
    const unused = await addSupplier(request({ name: 'Belum dipakai' }));
    expect((await removeSupplier(request(), context((await unused.json()).data.id))).status).toBe(200);
  });

  it('menunda pengurangan sampai pengajuan pertama, termasuk setelah kembali ke draf', async () => {
    const id = await batch(4);
    const res = await create([line(id, 0.125), line(id, 1.25)], 'draft');
    const json = await res.json();
    expect(res.status, json.error).toBe(201);
    const doc = json.data;
    expect(doc).toMatchObject({ status: 'draft', supplier: { phone: '0812' }, totalEstimatedValue: 13750,
      return_date: todayWib(), return_number: 'RTR-' + todayWib().replaceAll('-', '') + '-001' });
    expect(doc.items[0]).toMatchObject({ deduct_on_submit: true, deducted_from_batch: false });
    expect(await balance(id)).toBe(4);
    expect((await update(doc.id, 'selesai')).status).toBe(409);
    const submit = () => update(doc.id, 'diajukan', 'draft');
    const results = await Promise.all([submit(), submit()]);
    expect(results.map(r => r.status).sort()).toEqual([200,409]);
    expect(await balance(id)).toBe(2.625);
    expect((await update(doc.id, 'ditolak', 'draft')).status).toBe(409);
    expect((await update(doc.id, 'draft')).status).toBe(200);
    expect((await DELETE(request(), context(doc.id))).status).toBe(409);
    expect((await submit()).status).toBe(200);
    expect((await update(doc.id, 'disetujui')).status).toBe(200);
    expect((await update(doc.id, 'selesai')).status).toBe(200);
    expect((await update(doc.id, 'draft')).status).toBe(409);
    expect(await balance(id)).toBe(2.625);
    expect(await localQuery('select to_jsonb(m) as data from stock_movements m where batch_id=$1 and kind=$2', [id,'out']))
      .toEqual([expect.objectContaining({ before_qty: 4, after_qty: 2.625, notes: 'Retur ' + doc.return_number })]);
    expect((await removeSupplier(request(), context(supplier_id))).status).toBe(409);
  });

  it('membatalkan dokumen dan seluruh mutasi jika gabungan baris satu batch berlebih', async () => {
    const [a,b] = [await batch(1),await batch(1)].sort();
    const before = await list();
    expect((await create([line(a,1),line(b,0.7),line(b,0.4)])).status).toBe(409);
    expect(await list()).toEqual(before);
    expect(await balance(a)).toBe(1);
    expect(await balance(b)).toBe(1);
    expect(await localQuery("select id as data from stock_movements where batch_id=$1 and kind='out'", [a])).toEqual([]);
  });

  it('memeriksa saldo pratinjau meskipun sisa stok masih cukup', async () => {
    const id = await batch(5);
    const items = [line(id, 1.5)];
    const draft = (await (await create(items, 'draft')).json()).data;
    const submit = (qty: number) => PATCH(request({
      status: 'diajukan', expected_status: 'draft', expected_balances: { [id]: qty },
    }), context(draft.id));
    const direct = (qty: number) => POST(request({ supplier_id, items, expected_balances: { [id]: qty } }));
    expect((await direct(5)).status).toBe(201);
    expect((await direct(5)).status).toBe(409);
    expect((await submit(5)).status).toBe(409);
    expect(await balance(id)).toBe(3.5);
    expect((await submit(3.5)).status).toBe(200);
    expect(await balance(id)).toBe(2);
  });

  it('mempertahankan mutasi pada draf lama dan membatasi akses fungsi ke server', async () => {
    const id = await batch(1);
    const [doc] = await localQuery<string>(`
      insert into supplier_returns(return_number,supplier_id,resolution_type)
      values ('RTR-20251231-005',$1,'refund_dana') returning id as data`, [supplier_id]);
    await localQuery(`
      insert into supplier_return_items(return_id,item_category,ingredient_id,inventory_batch_id,
        item_name,unit,quantity,reason,deducted_from_batch)
      values ($1,'bahan',$2,$3,'Susu','L',1,'rusak',true)`, [doc,ingredient_id,id]);
    expect((await DELETE(request(), context(doc))).status).toBe(409);
    expect((await update(doc, 'diajukan')).status).toBe(200);
    expect(await balance(id)).toBe(1);
    expect(await localQuery(`
      select has_function_privilege('anon', 'public.create_supplier_return(jsonb)', 'execute')
        or has_function_privilege('authenticated', 'public.change_supplier_return(jsonb)', 'execute')
        or has_table_privilege('anon', 'supplier_return_items', 'insert') as data`)).toEqual([false]);
    expect(await localQuery(`
      select has_function_privilege('service_role', 'public.change_supplier_return(jsonb)', 'execute') as data`))
      .toEqual([true]);
  });

  it('menolak pengajuan draf bila batch sudah habis dan tetap mengizinkan hapus draf itu', async () => {
    const id = await batch(2);
    const draft = (await (await create([line(id,1)], 'draft')).json()).data;
    const approved = (await (await create([line(id,2)])).json()).data;
    expect(approved.items[0].deducted_from_batch).toBe(true);
    expect(await balance(id)).toBeUndefined();
    expect((await update(draft.id,'diajukan')).status).toBe(409);
    expect((await list()).find(d => d.id === draft.id)?.status).toBe('draft');
    expect((await DELETE(request(), context(approved.id))).status).toBe(409);
    expect((await DELETE(request(), context(draft.id))).status).toBe(200);
    expect((await update(draft.id,'diajukan')).status).toBe(404);
  });

  it('menolak kiriman ganda, pengaitan yang salah dan input di luar presisi', async () => {
    const id = await batch(5);
    const row = line(id,1);
    expect((await create([{ ...row, unit: 'kg' }])).status).toBe(409);
    expect((await create([{ ...row, ingredient_id: crypto.randomUUID() }])).status).toBe(409);
    expect((await create([{ ...row, inventory_batch_id: null }])).status).toBe(400);
    expect((await create([{ ...row, item_category: 'alat' }])).status).toBe(400);
    expect((await create([{ ...row, quantity: 0.0001 }])).status).toBe(400);
    expect((await create([{ ...row, unit_price: 1.275 }])).status).toBe(400);
    expect((await POST(request({ supplier_id, items: [row], return_date: '2026-02-30' }))).status).toBe(400);
    const key = crypto.randomUUID();
    const post = () => create([row], 'diajukan', key);
    expect((await post()).status).toBe(201);
    expect((await post()).status).toBe(409);
    expect(await balance(id)).toBe(4);
  });

  it('mencatat barang, alat dan bahan tanpa pemotongan serta memperbarui catatan', async () => {
    const id = await batch(2);
    const res = await create([{ ...line(id,1), deduct_from_batch: false },
      { item_category: 'barang', item_name: 'Kotak', unit: 'pcs', quantity: 2, reason: 'rusak' },
      { item_category: 'alat', item_name: 'Garpu', unit: 'pcs', quantity: 1, reason: 'rusak' }]);
    expect(res.status).toBe(201);
    const doc = (await res.json()).data;
    expect(doc.totalItemsCount).toBe(3);
    expect(await balance(id)).toBe(2);
    const patch = await PATCH(request({ notes: 'Kemasan sobek', resolution_type: 'potong_tagihan' }), context(doc.id));
    expect((await patch.json()).data).toMatchObject({ notes: 'Kemasan sobek', resolution_type: 'potong_tagihan' });
    expect((await update(doc.id, 'ditolak')).status).toBe(200);
    expect((await list()).find(d => d.id===doc.id)?.status).toBe('ditolak');
  });
});
