import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { POST as purchase } from './route';
import { GET as dashboard, POST as manage } from '../safety-guards/route';
import { todayWib } from '@/lib/domain/stock';
import { shiftDate } from '@/lib/domain/forecast';
import { localBatches, localQuery } from '@/lib/stock/local';
import type { DraftPurchaseOrder } from '@/lib/domain/safetyGuards';

const post = (body: unknown, key = '') => new Request('http://localhost/api', {
  method: 'POST', headers: { 'x-po-key': key }, body: JSON.stringify(body),
});
const orders = async (): Promise<DraftPurchaseOrder[]> =>
  (await (await dashboard(new Request('http://localhost/api/safety-guards'))).json()).data.draftPurchaseOrders;
const item = (supplier_id: string, ingredient_id: string, quantity: number, unit_price: number) =>
  ({ supplier_id, ingredient_id, quantity, unit_price });
const submit = (...items: ReturnType<typeof item>[]) => ({
  action: 'submit', requested_by: 'Dapur', target_date: todayWib(), submission_id: crypto.randomUUID(), items,
});
const review = (id: string, status='approved', review_note='') =>
  ({ action: 'review', confirmed: true, id, status, reviewed_by: 'Pengelola', review_note });
const catalog = (supplier_id: string, ingredient_id: string, unit_price: number, available_stock=10) =>
  manage(post({ action: 'upsert_catalog_item', supplier_id, ingredient_id, unit_price, available_stock }));

let rice: string, oil: string, a: string, b: string;

beforeAll(async () => {
  vi.stubEnv('NODE_ENV', 'development');
  for (const key of ['NEXT_PUBLIC_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_ANON_KEY','SUPABASE_SERVICE_ROLE_KEY','PO_APPROVAL_KEY']) {
    vi.stubEnv(key, '');
  }
  [rice, oil] = await localQuery<string>("insert into ingredients(name,unit) values ('Beras','kg'),('Minyak','L') returning id as data");
  const add = async (name: string) => {
    const response = await manage(post({ action: 'create_supplier', name, contact_phone: '0812' }));
    expect(response.status).toBe(201);
    return (await response.json()).data.id;
  };
  a = await add('A');
  b = await add('B');
  for (const res of [await catalog(a,rice,10000), await catalog(a,oil,11000), await catalog(b,oil,12000)]) {
    expect(res.status).toBe(201);
  }
}, 30000);
afterAll(() => vi.unstubAllEnvs());

describe('Pemasok dan draf pembelian', () => {
  it('mengelompokkan per pemasok, membekukan rincian dan mencegah kiriman ganda', async () => {
    const body = submit(item(a,rice,1.235,10000), item(b,oil,0.75,12000));
    const res = await purchase(post(body));
    expect(res.status).toBe(201);
    const created: DraftPurchaseOrder[] = (await res.json()).data;
    expect(created).toHaveLength(2);
    expect(created.find(order => order.supplier_id === a)).toMatchObject({
      supplier_name: 'A', supplier_phone: '0812', total_estimated_amount: 12350,
      requested_by: 'Dapur', status: 'pending_approval', reviewed_by: null,
      items: [{ name: 'Beras', unit: 'kg', quantity: 1.235, subtotal: 12350 }],
    });
    expect(created.find(order => order.supplier_id === b)?.total_estimated_amount).toBe(9000);
    expect((await purchase(post(body))).status).toBe(409);
    expect(await orders()).toHaveLength(2);
  });
  it('menolak harga palsu, bahan ganda dan pemasok yang stoknya kurang tanpa menyimpan sebagian', async () => {
    const count = (await orders()).length;
    const row = item(a,rice,1,10000);
    expect((await purchase(post(submit(row, row)))).status).toBe(400);
    expect((await purchase(post({ ...submit(row), total_estimated_amount: 5 }))).status).toBe(400);
    expect((await purchase(post(submit({ ...row, unit_price: 1 })))).status).toBe(409);
    expect((await purchase(post(submit(row, item(b,oil,11,12000))))).status).toBe(409);
    await manage(post({ action: 'update_supplier_status', supplier_id: b, api_status: 'offline' }));
    expect((await purchase(post(submit(item(b,oil,1,12000))))).status).toBe(409);
    expect(await orders()).toHaveLength(count);
  });
});

describe('Persetujuan manusia', () => {
  it('menolak jalur lama, kunci salah dan keputusan tanpa identitas atau alasan', async () => {
    const id = (await orders())[0]?.id ?? crypto.randomUUID();
    expect((await manage(post({action: 'update_draft_po_status', id, status:'approved'}))).status).toBe(400);
    expect((await manage(post({action: 'create_draft_po', po_reference:'OLD', target_date:todayWib(), total_estimated_amount:1}))).status).toBe(400);
    expect((await purchase(post(review(id,'rejected','  ')))).status).toBe(400);
    expect((await purchase(post({ ...review(id), confirmed: false }))).status).toBe(400);
    expect((await purchase(post({ ...review(id), reviewed_by:'  ' }))).status).toBe(400);
    expect((await purchase(post(review(id,'pending_approval')))).status).toBe(400);
    vi.stubEnv('PO_APPROVAL_KEY','secret');
    try {
      expect((await purchase(post(review(id), 'broken'))).status).toBe(403);
      expect((await purchase(post(review(id)))).status).toBe(403);
    } finally { vi.stubEnv('PO_APPROVAL_KEY',''); }
  });

  it('mencatat satu keputusan meskipun ada dua permintaan dan tidak memutasi stok', async () => {
    const before = await localBatches();
    const body = submit(item(a,rice,2,10000), item(a,oil,1,11000));
    body.target_date = shiftDate(todayWib(), 1);
    const [po] = (await (await purchase(post(body))).json()).data;
    expect(po.total_estimated_amount).toBe(31000);
    vi.stubEnv('PO_APPROVAL_KEY','secret');
    try {
      const results = await Promise.all([purchase(post(review(po.id),'secret')),purchase(post(review(po.id),'secret'))]);
      expect(results.map(r => r.status).sort()).toEqual([200,409]);
    } finally { vi.stubEnv('PO_APPROVAL_KEY',''); }
    const saved = (await orders()).find(order => order.id === po.id)!;
    expect(saved.status).toBe('approved');
    expect(saved.reviewed_by).toBe('Pengelola');
    expect(saved.reviewed_at).toBeTruthy();
    expect((await purchase(post(review(po.id,'rejected','Batal')))).status).toBe(409);
    expect(await localBatches()).toEqual(before);
  });

  it('memeriksa harga ulang, menyimpan jejak revisi dan hanya menerima satu pengganti', async () => {
    const [po] = (await (await purchase(post(submit(item(a,oil,1,11000))))).json()).data;
    await catalog(a,oil,13000);
    try {
      expect((await purchase(post(review(po.id)))).status).toBe(409);
      expect((await purchase(post(review(po.id,'revised','Harga berubah')))).status).toBe(200);
      const resubmit = () => purchase(post({ ...submit(item(a,oil,1,13000)), revision_of: po.id }));
      const [replacement] = (await (await resubmit()).json()).data;
      expect(replacement).toMatchObject({revision_of:po.id, total_estimated_amount:13000, status:'pending_approval'});
      expect((await resubmit()).status).toBe(409);
      expect((await purchase(post(review(replacement.id,'rejected','Melebihi anggaran')))).status).toBe(200);
      expect((await orders()).find(row => row.id === po.id)).toMatchObject({
        status: 'revised', review_note: 'Harga berubah', total_estimated_amount: 11000,
      });
    } finally { await catalog(a,oil,11000); }
  });

  it('membatasi keputusan Supabase dan hak tulis langsung pada tabel', async () => {
    const [permissions] = await localQuery(`select jsonb_build_array(
      has_table_privilege('anon','draft_purchase_orders','UPDATE'),
      has_table_privilege('authenticated','draft_purchase_orders','INSERT'),
      has_function_privilege('anon','review_purchase_draft(jsonb)','EXECUTE'),
      has_function_privilege('service_role','review_purchase_draft(jsonb)','EXECUTE'),
      has_function_privilege('service_role','review_purchase_guarded(jsonb)','EXECUTE')
    ) as data`);
    expect(permissions).toEqual([false,false,false,false,true]);
    vi.stubEnv('NODE_ENV','production');
    try {
      expect((await purchase(post(review(crypto.randomUUID())))).status).toBe(503);
    } finally { vi.stubEnv('NODE_ENV','development'); }
  });
});
