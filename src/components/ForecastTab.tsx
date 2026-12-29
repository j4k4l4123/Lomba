'use client';

import { ArrowRight, BrainCircuit, ChartNoAxesCombined, Plus, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { DemandForecast } from '@/lib/domain/forecast';
import type { MenuWithRecipe } from '@/lib/domain/types';

interface Props {
  menus: MenuWithRecipe[];
  onCreateMenu: () => void;
  onPlan: (date: string, portions: Record<string, string>) => void;
}

const formatDate = (date: string, options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }) =>
  new Date(date).toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', ...options });
const fullDate = (date: string) => formatDate(date, { dateStyle: 'full' });
const number = new Intl.NumberFormat('id-ID');
const field = 'mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 text-sm';

function SaleForm({ menus, data, onSaved }: {
  menus: MenuWithRecipe[];
  data: DemandForecast;
  onSaved: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget;
    const fields = new FormData(form);
    const portions = Number(fields.get('portions'));
    setBusy(true);
    setError('');
    setSaved('');
    try {
      const res = await fetch('/api/safety-guards', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'create_sales_transaction', ...Object.fromEntries(fields), portions }),
      });
      const result = await res.json();
      if (!res.ok || !result.success) {
        setError(result.error ?? 'Gagal menyimpan penjualan.');
        return;
      }
      const name = menus.find(menu => menu.id === fields.get('menu_id'))?.name;
      setSaved(`${name} · ${number.format(portions)} porsi pada ${formatDate(String(fields.get('order_date')))} tersimpan.`);
      (form.elements.namedItem('portions') as HTMLInputElement).value = '';
      onSaved();
    } catch {
      setError('Status transaksi belum diketahui. Muat ulang prediksi sebelum mencoba lagi.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel space-y-3 p-5" onSubmit={save}>
      <div>
        <h3 className="text-base font-bold">Catat penjualan</h3>
        <p className="text-sm text-slate-600">Satu entri untuk satu transaksi. Penjualan yang sudah ada di Pengadaan otomatis terbaca.</p>
      </div>
      <fieldset disabled={busy} className="grid min-w-0 gap-3 text-sm font-medium sm:grid-cols-2 xl:grid-cols-[2fr_1.5fr_1fr_1.25fr_auto] xl:items-end">
        <label>Menu
          <select className={field} name="menu_id" required>
            {menus.map(menu => <option key={menu.id} value={menu.id}>{menu.name}</option>)}
          </select>
        </label>
        <label>Tanggal penjualan
          <input type="date" className={field} required min={data.from} max={data.through} defaultValue={data.through} name="order_date" />
        </label>
        <label>Porsi terjual
          <input className={field} type="number" step="1" min="1" max="2147483647" name="portions" required />
        </label>
        <label>Pesanan
          <select className={field} name="order_type">
            <option value="regular">Reguler</option>
            <option value="catering">Katering</option>
            <option value="event">Acara</option>
            <option value="bulk">Partai besar</option>
          </select>
        </label>
        <button type="submit" className="primary-button">{busy ? 'Menyimpan…' : 'Simpan penjualan'}</button>
      </fieldset>
      {saved && <p role="status" className="text-sm font-semibold text-emerald-700">{saved}</p>}
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
    </form>
  );
}

function ForecastResults({ data, menus, onPlan, loading }: Pick<Props, 'menus' | 'onPlan'> & {
  data: DemandForecast;
  loading: boolean;
}) {
  const [index, setIndex] = useState(0);
  const date = data.dates[index];
  const byId = new Map(data.menus.map(row => [row.menuId, row]));
  const rows = menus.map(menu => {
    const model = byId.get(menu.id);
    return { menu, model, estimate: model?.predictions[index] };
  }).sort((a, b) => (b.estimate?.portions ?? 0) - (a.estimate?.portions ?? 0));
  const totals = data.dates.map((_, i) => rows.reduce((sum, row) =>
    sum + (row.model?.predictions[i]?.portions ?? 0), 0));
  const top = rows[0];
  const difference = (top?.estimate?.portions ?? 0) - (top?.model?.recentAverage ?? 0);
  const limited = rows.filter(row => row.estimate && row.model?.limited).length;
  const missing = rows.filter(row => !row.estimate).length;
  const excluded = data.menus.reduce((sum, row) => sum + row.excluded, 0);
  const portions: Record<string, string> = {};
  for (const { menu, estimate } of rows) {
    if (estimate && menu.recipe_items.length) portions[menu.id] = String(estimate.portions);
  }
  const noRecipe = rows.filter(row => row.estimate && !row.menu.recipe_items.length).length;

  return (
    <>
      {top?.estimate ? (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(18rem,1fr)]">
          <section className="panel min-w-0 p-4 sm:p-5">
            <h3 className="font-bold">Perkiraan porsi per hari</h3>
            <p className="mt-1 text-sm text-slate-600">Pilih tanggal untuk melihat rincian menu.</p>
            <div className="mt-4 overflow-x-auto">
              <div className="flex min-w-max gap-1" role="group" aria-label="Tanggal prediksi">
                {data.dates.map((day, i) => (
                  <button key={day} type="button" onClick={() => setIndex(i)}
                    aria-pressed={index === i} aria-label={fullDate(day) + ', ' + totals[i] + ' porsi'}
                    className={`flex flex-1 flex-col items-center gap-1 rounded-xl px-2 py-3 text-sm tabular-nums focus-visible:-outline-offset-4 ${index === i ? 'bg-emerald-50 font-semibold text-emerald-900' : 'text-slate-600 hover:bg-slate-50'}`}>
                    <strong>{number.format(totals[i])}</strong>
                    <span className="flex h-24 w-6 items-end sm:w-8" aria-hidden="true">
                      <span className={`block w-full rounded-t-md ${index === i ? 'bg-emerald-700' : 'bg-emerald-200'}`}
                        style={{ height: Math.max(2, totals[i] / Math.max(...totals) * 100) + '%' }} />
                    </span>
                    {formatDate(day, { weekday: 'short' })}
                    <span className="text-xs">{formatDate(day)}</span>
                  </button>
                ))}
              </div>
            </div>
          </section>
          <section className="flex flex-col items-start gap-3 rounded-2xl bg-emerald-950 p-5 text-white">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-emerald-100"><BrainCircuit size={20} /> Saran agen</h3>
            <div aria-live="polite" className="space-y-2">
              <p className="text-sm">{fullDate(date)}</p>
              <p className="text-3xl font-bold tabular-nums">{number.format(totals[index])} porsi</p>
              <p className="text-sm">Rencanakan <strong>{number.format(top.estimate.portions)} porsi {top.menu.name}</strong> untuk menu dengan perkiraan tertinggi.
                {difference !== 0 && <> Jumlah ini {number.format(Math.abs(difference))} porsi {difference > 0 ? 'di atas' : 'di bawah'} rata-rata 7 hari penjualan terakhir.</>}
              </p>
              {limited > 0 && <p className="text-sm text-amber-100">Tinjau kembali {limited} menu dengan data terbatas.</p>}
              {missing > 0 && <p className="text-sm text-amber-100">{missing} menu belum memiliki prediksi.</p>}
              {noRecipe > 0 && <p className="text-sm text-amber-100">{noRecipe} menu tanpa resep tidak ikut dalam rencana belanja.</p>}
            </div>
            <button type="button" className="toolbar-button mt-auto disabled:opacity-50" disabled={loading || !Object.keys(portions).length}
              onClick={() => onPlan(date, portions)}>Gunakan di rencana belanja <ArrowRight size={17} /></button>
          </section>
        </div>
      ) : (
        <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
          Belum ada penjualan reguler yang bisa digunakan. Catat penjualan sebelumnya untuk melihat prediksi pertama.
        </p>
      )}
      <section className="panel">
        <header className="space-y-1 p-5">
          <h3 className="font-semibold">Rincian menu · {fullDate(date)}</h3>
          <p className="text-sm text-slate-600">{excluded} transaksi khusus atau anomali dan {data.unassigned} transaksi tanpa menu tidak dihitung.</p>
        </header>
        {rows.map(({ menu, model, estimate }) => (
          <div key={menu.id} className="border-t border-slate-200 p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h4 className="font-bold">{menu.name}</h4>
              <strong className="text-emerald-800">{estimate ? number.format(estimate.portions) + ' porsi' : 'Belum ada prediksi'}</strong>
            </div>
            {estimate && model && (
              <p className="mt-1 text-sm text-slate-600">
                {estimate.weekly ? 'Rata-rata ' + estimate.days + ' hari ' + formatDate(date, { weekday: 'long' }) :
                  'Rata-rata ' + estimate.days + ' hari penjualan terakhir'}
                {model.limited && <span className="font-semibold text-amber-800"> · Data terbatas</span>}
              </p>
            )}
            {model && (
              <details className="mt-2 text-sm">
                <summary className="font-medium text-emerald-700">Dasar prediksi · {model.included} transaksi dipakai, {model.excluded} disaring</summary>
                <div className="mt-2 space-y-2 text-slate-700">
                  {model.comparison && (
                    <p>Selisih rata-rata pada {model.comparison.samples} hari pembanding adalah {number.format(model.comparison.recentError)} porsi untuk penjualan terkini dan {number.format(model.comparison.weeklyError)} porsi untuk pola mingguan.</p>
                  )}
                  {model.history.length > 0 && <ul className="flex flex-wrap gap-2">
                    {model.history.map(day => <li key={day.date} className="rounded-lg bg-slate-50 px-2 py-1">
                      {formatDate(day.date)} · {number.format(day.portions)} porsi
                    </li>)}
                  </ul>}
                </div>
              </details>
            )}
          </div>
        ))}
      </section>
    </>
  );
}

export function ForecastTab({ menus, onCreateMenu, onPlan }: Props) {
  const [data, setData] = useState<DemandForecast>();
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [revision, setRevision] = useState(0);
  const [loaded, setLoaded] = useState(-1);
  const loading = revision !== loaded;
  const refresh = () => setRevision(prev => prev + 1);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const res = await fetch('/api/forecast', { cache: 'no-store', signal: controller.signal });
        const json = await res.json();
        if (controller.signal.aborted) return;
        if (!res.ok || !json.success) throw new Error(json.error || 'Prediksi gagal dimuat.');
        setData(json.data);
        setError('');
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Periksa koneksi lalu coba lagi.');
      } finally {
        if (!controller.signal.aborted) setLoaded(revision);
      }
    }
    void load();
    return () => controller.abort();
  }, [revision]);

  if (!menus.length) return (
    <section className="panel space-y-3 p-6">
      <ChartNoAxesCombined className="text-emerald-700" size={32} />
      <h2 className="text-xl font-bold">Mulai dari menu yang kamu jual</h2>
      <p className="max-w-xl text-sm text-slate-600">Buat menu beserta resepnya. Lalu kembali ke sini dan catat penjualan untuk memperkirakan porsi tujuh hari ke depan.</p>
      <button type="button" className="primary-button" onClick={onCreateMenu}>Buka menu &amp; resep <ArrowRight size={16} /></button>
    </section>
  );

  const hasSales = data?.menus.some(row => row.included > 0);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">Permintaan 7 hari ke depan</h2>
          {data && <p className="mt-1 text-sm text-slate-600">Berdasarkan penjualan {formatDate(data.from)} – {formatDate(data.through)} · WIB</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="toolbar-button" type="button" disabled={loading} onClick={refresh}>
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} /> Muat ulang
          </button>
          {data && hasSales && (
            <button type="button" className="primary-button" aria-expanded={showForm} onClick={() => setShowForm(!showForm)}>
              {!showForm && <Plus size={17} />}{showForm ? 'Tutup formulir' : 'Catat penjualan'}
            </button>
          )}
        </div>
      </div>
      {data && (showForm || !hasSales) && (
        <SaleForm menus={menus} data={data} onSaved={() => { setShowForm(true); refresh(); }} />
      )}
      {error && <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-800">{error}</p>}
      {loading && <p role="status" className="text-sm">Menghitung prediksi…</p>}
      {data && !error && (
        <>
          <ForecastResults key={data.today} menus={menus} data={data} onPlan={onPlan} loading={loading} />
          <details className="panel space-y-2 p-5 text-sm text-slate-700">
            <summary className="font-semibold">Cara agen memilih perkiraan</summary>
            <p>Agen menyaring katering, acara, pesanan partai besar, dan transaksi anomali per menu. Penjualan reguler dijumlahkan per tanggal selama 28 hari penuh terakhir. Hari tanpa catatan dilewati sehingga hasil bisa terlalu tinggi untuk menu yang jarang terjual.</p>
            <p>Agen memakai rata-rata hingga 7 hari penjualan terbaru. Setelah ada minimal 3 hari pembanding, agen memilih pola mingguan jika rata-rata selisihnya lebih kecil dan ada setidaknya 2 catatan untuk hari yang sama dalam seminggu.</p>
            <p>Data terbatas berarti kurang dari 7 hari penjualan atau terakhir terjual lebih dari seminggu lalu. Periksa porsi dan tambahkan pesanan khusus secara terpisah sebelum belanja.</p>
          </details>
        </>
      )}
    </div>
  );
}
