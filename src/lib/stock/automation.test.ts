import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/automation/route';
import type { AutomationStatus } from '@/lib/domain/automation';
import { localBatches, localQuery } from './local';

const today = "(now() at time zone 'Asia/Jakarta')::date";
const configure = { action: 'configure', daily_enabled: true, daily_at: '00:00', events_enabled: true };
const post = (body: unknown, key = '') => POST(new Request('http://localhost/api/automation', {
  method: 'POST', headers: { 'x-automation-key': key }, body: JSON.stringify(body),
}));
const overview = async () => (await localQuery<AutomationStatus>('select stock_automation_overview() as data'))[0];
const tick = async () => (await localQuery<boolean>('select run_stock_check(false) as data'))[0];

beforeAll(async () => {
  vi.stubEnv('NODE_ENV', 'development');
  for (const key of ['NEXT_PUBLIC_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_ANON_KEY','SUPABASE_SERVICE_ROLE_KEY']) {
    vi.stubEnv(key, '');
  }
  await localQuery("insert into ingredients(name,unit,safety_stock) values ('Cabai','kg',2)");
}, 20000);

beforeEach(async () => {
  await localQuery('delete from inventory_batches');
  await localQuery('update ingredients set safety_stock=2');
  await localQuery('delete from stock_automation_runs');
  await localQuery("update stock_automation_settings set daily_enabled=true, daily_at='20:00', events_enabled=true, last_tick=null");
});

afterAll(() => vi.unstubAllEnvs());

describe('Pemicu otomatis gudang', () => {
  it('memisahkan pemeriksaan manual dari jadwal dan mencegah laporan harian ganda', async () => {
    expect(await overview()).toMatchObject({ daily_at: '20:00', healthy: false });
    await post({ ...configure, daily_enabled: false });
    expect(await tick()).toBe(false);
    expect(await overview()).toMatchObject({ healthy: true, next_at: null, runs: [] });
    await localQuery(`insert into inventory_batches(ingredient_id,quantity,expires_at)
      select id,qty,${today}+offset_days from ingredients cross join
      (values (5,-1),(0.25,0),(0.5,1),(1,2),(0,-2)) b(qty,offset_days)`);
    const before = await localBatches();
    const manual = await (await post({ action: 'check' })).json();
    expect(manual.data.runs[0]).toMatchObject({ kind: 'manual', result: {
      total: 1, low: 1, expired: 1, soon: 2,
      items: [{ name: 'Cabai', available: 1.75, threshold: 2, unit: 'kg', expired: 1, soon: 2 }],
    } });
    const settings = await (await post(configure)).json();
    expect(settings.data).toMatchObject({ daily_at: '00:00', daily_enabled: true, local: true });
    expect(await Promise.all([tick(), tick()])).toEqual([true, false]);
    const status = await overview();
    expect(status.runs.map(row => row.kind)).toEqual(['daily','manual','low']);
    expect(Date.parse(status.next_at!) - Date.parse(settings.data.next_at)).toBe(86400000);
    expect(await localBatches()).toEqual(before);
  });

  it('menilai saldo akhir dan membuka satu peringatan per periode kritis', async () => {
    await localQuery(`insert into inventory_batches(ingredient_id,quantity,expires_at)
      select id,1,${today}+2 from ingredients cross join generate_series(1,2)`);
    expect((await overview()).runs).toHaveLength(0);
    await localQuery('update inventory_batches set quantity=0.75');
    await localQuery('update inventory_batches set quantity=0.5');
    const low = await overview();
    expect(low.active_count).toBe(1);
    expect(low.runs).toMatchObject([{ kind: 'low', result: { available: 1.5, threshold: 2 } }]);
    await localQuery('update inventory_batches set quantity=1');
    expect((await overview()).runs[0].resolved_at).toBeTruthy();
    await localQuery('update ingredients set safety_stock=3');
    expect(await overview()).toMatchObject({ active_count: 1, runs: [{ result: { threshold: 3 } }, { kind: 'low' }] });
    await localQuery('update ingredients set safety_stock=2');
    expect((await overview()).active_count).toBe(0);
  });

  it('menjeda pemicu stok tanpa menghentikan jadwal', async () => {
    await post({ ...configure, events_enabled: false });
    await localQuery(`insert into inventory_batches(ingredient_id,quantity,expires_at)
      select id,1,${today} from ingredients`);
    expect(await tick()).toBe(true);
    expect(await overview()).toMatchObject({ active_count: 0, runs: [{ kind: 'daily', result: { low: 1 } }] });
  });

  it('menolak jam tidak valid dan perubahan kolom internal', async () => {
    expect((await post({ ...configure, daily_at: '24:00' })).status).toBe(400);
    expect((await post({ ...configure, last_tick: null })).status).toBe(400);
    expect((await overview()).daily_at).toBe('20:00');
  });

  it('menutup peringatan saat bahan tanpa batch tersisa dihapus', async () => {
    await localQuery("insert into ingredients(name,unit,safety_stock) values ('Susu','L',1)");
    await localQuery(`insert into inventory_batches(ingredient_id,quantity,expires_at)
      select id,1,${today} from ingredients where name='Susu'`);
    await localQuery('delete from inventory_batches');
    expect((await overview()).active_count).toBe(1);
    await localQuery("delete from ingredients where name='Susu'");
    const status = await overview();
    expect(status.active_count).toBe(0);
    expect(status.runs[0].resolved_at).toBeTruthy();
  });

  it('mewajibkan kunci admin di luar mode lokal', async () => {
    vi.stubEnv('NODE_ENV','production');
    try {
      vi.stubEnv('AUTOMATION_ADMIN_KEY', '');
      expect((await post(configure)).status).toBe(503);
      vi.stubEnv('AUTOMATION_ADMIN_KEY', 'contoh');
      expect((await post(configure)).status).toBe(403);
      expect((await post({ action: 'check' }, 'salah!')).status).toBe(403);
    } finally {
      vi.stubEnv('NODE_ENV','development');
    }
  });
});
