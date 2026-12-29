import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GET, POST } from './route';
import { GET as dashboard, POST as manage } from '../safety-guards/route';
import { POST as purchase } from '../purchase-orders/route';
import { journalCsv, type BookReport } from '@/lib/domain/books';
import { todayWib } from '@/lib/domain/stock';
import { shiftDate } from '@/lib/domain/forecast';
import { localQuery, localBatches } from '@/lib/stock/local';

const today = todayWib();
const post = (input: unknown) => new Request('http://localhost', { method: 'POST', body: JSON.stringify(input) });
const request = (month = today.slice(0,7)) => new Request('http://localhost/api/books?month=' + month);
const report = async (month?: string): Promise<BookReport> => (await (await GET(request(month))).json()).data;
const guards = async () => (await (await dashboard(new Request('http://localhost/api/safety-guards'))).json()).data;
const event = (kind: string, source_id: string) => ({
  kind, source_id, posted_on: today, document: 'Bukti-01', recorded_by: 'Kasir', confirmed: true,
});
const decision = (id: string, acknowledged_alerts: string[] = [], review_note='') => ({
  action: 'review', id, confirmed: true, status: 'approved', reviewed_by: 'Manajer', acknowledged_alerts, review_note,
});

let supplier_id: string;
let ingredient_id: string;
async function submit(offset: number) {
  const res = await purchase(post({
    action: 'submit', target_date: shiftDate(today, offset), requested_by: 'Dapur', submission_id: crypto.randomUUID(),
    items: [{ingredient_id, supplier_id, quantity: 1.5, unit_price: 11500}],
  }));
  expect(res.status).toBe(201);
  return (await res.json()).data[0].id as string;
}

beforeAll(async () => {
  vi.stubEnv('NODE_ENV','development');
  for (const key of ['NEXT_PUBLIC_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_ANON_KEY','SUPABASE_SERVICE_ROLE_KEY','PO_APPROVAL_KEY','BOOKKEEPING_KEY']) {
    vi.stubEnv(key, '');
  }
  [ingredient_id] = await localQuery<string>("insert into ingredients(name,unit) values ('Gula','kg') returning id as data");
  [supplier_id] = await localQuery<string>("insert into suppliers(name) values ('Toko A') returning id as data");
  await manage(post({ action:'upsert_catalog_item', ingredient_id, supplier_id, unit_price:11500, available_stock:100 }));
}, 30000);
afterAll(() => vi.unstubAllEnvs());

describe('Jurnal otomatis', () => {
  it('memisahkan persetujuan, faktur, dan pelunasan tanpa mengubah stok atau membukukan dua kali', async () => {
    const before = await localBatches();
    const id = await submit(1);
    const bill = event('invoice', id);
    const pay = event('payment', id);
    expect((await POST(post(bill))).status).toBe(409);
    expect((await purchase(post(decision(id)))).status).toBe(200);
    expect(await report()).toMatchObject({ cash_in:0, cash_out:0, outstanding:0, entries:[], purchases:[{kind:'invoice',amount:17250}] });
    expect((await POST(post(pay))).status).toBe(409);
    expect((await POST(post({...bill, amount:1}))).status).toBe(400);
    expect((await POST(post({...bill, posted_on:shiftDate(today,-1)}))).status).toBe(400);
    expect((await POST(post(bill))).status).toBe(201);
    expect((await POST(post(bill))).status).toBe(409);
    expect(await report()).toMatchObject({
      cash_out:0, outstanding:17250, purchases:[{kind:'payment',invoice_number:'Bukti-01'}],
      entries:[{debit:'Pembelian bahan',credit:'Utang usaha',amount:17250}],
    });
    const priceLog = (await guards()).priceHistory.filter((row:{recorded_at:string}) => row.recorded_at===today);
    expect(priceLog).toContainEqual(expect.objectContaining({ supplier_id,ingredient_id,unit_price:11500 }));
    const responses = await Promise.all([POST(post(pay)),POST(post(pay))]);
    expect(responses.map(r => r.status).sort()).toEqual([201,409]);
    const paid = await report();
    expect(paid).toMatchObject({ outstanding:0, cash_out:17250, purchases:[] });
    expect(paid.entries[0]).toMatchObject({ debit:'Utang usaha', credit:'Kas',amount:17250 });
    expect(await localBatches()).toEqual(before);
  });

  it('hanya memasukkan uang penjualan setelah bukti dan nilai diterima, termasuk pesanan khusus', async () => {
    const res = await manage(post({action:'create_sales_transaction', order_date:today, order_type:'catering', portions:75}));
    const id = (await res.json()).data.id;
    const input = {...event('sale', id), amount:300000.25};
    expect((await report()).sales.some(s => s.id===id)).toBe(true);
    for (const invalid of [{confirmed:false},{amount:0},{amount:1.123},{document:' '},{posted_on:shiftDate(today,1)}]) {
      expect((await POST(post({...input,...invalid}))).status).toBe(400);
    }
    expect((await POST(post(input))).status).toBe(201);
    expect((await POST(post(input))).status).toBe(409);
    const result = await report();
    expect(result.cash_in).toBe(300000.25);
    expect(result.sales.some(s => s.id===id)).toBe(false);
    expect(result.entries[0]).toMatchObject({debit:'Kas',credit:'Penjualan',amount:300000.25});
    expect(journalCsv([{...result.entries[0], document:'=1+1'}])).toContain("'=1+1");
    expect((await report('2000-01')).entries).toEqual([]);
  });

  it('membatasi akses baca dan tulis jurnal serta menolak bulan yang tidak valid', async () => {
    expect((await GET(request('2026-13'))).status).toBe(400);
    expect((await GET(request())).headers.get('Cache-Control')).toContain('no-store');
    vi.stubEnv('BOOKKEEPING_KEY','test');
    try {
      expect((await GET(request())).status).toBe(403);
      expect((await POST(post({}))).status).toBe(403);
      expect((await GET(new Request(request(),{headers:{'x-books-key':'test'}}))).status).toBe(200);
    } finally { vi.stubEnv('BOOKKEEPING_KEY',''); }
    const [access] = await localQuery(`select jsonb_build_array(
      has_table_privilege('anon','book_entries','SELECT'),
      has_table_privilege('authenticated','book_entries','INSERT'),
      has_function_privilege('anon','post_book_entry(jsonb)','EXECUTE'),
      has_function_privilege('service_role','book_overview(date)','EXECUTE')
    ) as data`);
    expect(access).toEqual([false,false,false,true]);
  });
});

describe('Pengaman persetujuan', () => {
  it('menahan PO ganda, harga di atas 15% dan persetujuan berdasarkan peringatan lama', async () => {
    const record = (offset:number, unit_price:number) => manage(post({action:'record_price_history',
      recorded_at:shiftDate(today,offset), ingredient_id, supplier_id, unit_price}));
    await record(-7,10000);
    await record(-8,2000);
    const id = await submit(3);
    expect((await guards()).purchaseAlerts[id]).toEqual([]);
    const other = await submit(3);
    const first = (await guards()).purchaseAlerts[id];
    expect(first).toHaveLength(1);
    expect(first[0]).toContain('juga dipesan');
    await record(-1,8400);
    const current = await guards();
    expect(current.evaluations.spikeAlertCount).toBe(1);
    const alerts = current.purchaseAlerts[id];
    expect(alerts).toHaveLength(2);
    expect(alerts.join(' ')).toContain('25.00%');
    expect((await purchase(post(decision(id,first,'Sudah diperiksa')))).status).toBe(409);
    expect((await purchase(post(decision(id,alerts)))).status).toBe(409);
    expect((await purchase(post(decision(id,alerts,'Pesanan tambahan sudah diperiksa')))).status).toBe(200);
    const saved = await guards();
    expect(saved.draftPurchaseOrders.find((o:{id:string})=>o.id===id).review_alerts).toEqual(alerts);
    expect(saved.purchaseAlerts[other]).toHaveLength(2);
  });
  it('mencatat pengingat bertingkat sekali per tahap untuk PO yang masih menunggu', async () => {
    const id = await submit(5);
    const run = async (time: string) => (await (await manage(post({
      action:'trigger_reminders',simulatedTimeWib:time,channel:'dashboard',
    }))).json()).data;
    expect((await run('20:59')).savedCount).toBe(0);
    await run('21:00');
    expect((await run('21:05')).savedCount).toBe(0);
    await run('22:00');
    const { poReminders } = await guards();
    expect(poReminders.filter((r:{draft_po_id:string})=>r.draft_po_id===id)).toHaveLength(2);
  });
});
