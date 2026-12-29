'use client';

import { AlarmClock, ArrowRight, BellRing, CheckCircle2, History, Play, RefreshCw, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AutomationRun, AutomationSettings, AutomationStatus } from '@/lib/domain/automation';

const dateFormat = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short',
});
const time = (value: string) => dateFormat.format(new Date(value)) + ' WIB';
const qty = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 3 });

function RunDetails({ run }: { run: AutomationRun }) {
  if (run.kind === 'low') {
    const { name, available, threshold, unit } = run.result;
    return (
      <div className="space-y-1">
        <strong>{name} di bawah batas aman</strong>
        <p>Saat terpicu, tersisa {qty.format(available)} {unit} dari batas {qty.format(threshold)} {unit}.</p>
        <p className={run.resolved_at ? 'text-emerald-700' : 'font-medium text-rose-700'}>
          {run.resolved_at ? 'Berakhir pada ' + time(run.resolved_at) : 'Peringatan aktif'}
        </p>
      </div>
    );
  }
  const { total, low, soon, expired, items } = run.result;
  return (
    <div className="space-y-1">
      <strong>{total} bahan diperiksa</strong>
      <p>{low} di bawah batas aman · {soon} batch tersisa 0–1 hari · {expired} batch kedaluwarsa</p>
      {items.length > 0 && (
        <details className="pt-1">
          <summary className="font-semibold text-emerald-700">Lihat {items.length} bahan yang perlu diperiksa</summary>
          <ul className="mt-2 divide-y divide-slate-200 rounded-xl bg-slate-50 px-3">
            {items.map(item => (
              <li key={item.name} className="py-2">
                <strong>{item.name}</strong> · Layak pakai {qty.format(item.available)} {item.unit}
                {item.available < item.threshold && <span className="text-rose-700"> · Batas aman {qty.format(item.threshold)} {item.unit}</span>}
                {item.soon > 0 && <span className="text-amber-800"> · {item.soon} batch hampir kedaluwarsa</span>}
                {item.expired > 0 && <span className="text-rose-700"> · {item.expired} batch kedaluwarsa</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Switch({ label, checked, change }: { label: string; checked: boolean; change: (value: boolean) => void }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
      {checked ? 'Aktif' : 'Nonaktif'}
      <input type="checkbox" role="switch" aria-label={label} checked={checked}
        onChange={event => change(event.target.checked)} className="peer sr-only" />
      <span aria-hidden="true" className="h-6 w-11 rounded-full bg-slate-300 p-1 transition-colors after:block after:size-4 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-emerald-700 peer-checked:after:translate-x-5 peer-focus-visible:ring-2 peer-focus-visible:ring-emerald-700 peer-focus-visible:ring-offset-2" />
    </label>
  );
}

const labels = { daily: 'Terjadwal', manual: 'Manual', low: 'Perubahan stok' };

export function AutomationTab({ onWarehouse }: { onWarehouse: () => void }) {
  const [data, setData] = useState<AutomationStatus>();
  const [draft, setDraft] = useState<AutomationSettings>();
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState<'configure' | 'check'>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [filter, setFilter] = useState('all');
  const revision = useRef(0);
  const writing = useRef(false);

  const refresh = useCallback(async (action?: 'configure' | 'check', settings?: AutomationSettings, secret?: string) => {
    if (writing.current) return;
    const id = ++revision.current;
    if (action) {
      writing.current = true;
      setBusy(action);
      setNotice('');
    }
    try {
      const response = await fetch('/api/automation', action ? {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-automation-key': secret ?? '' },
        body: JSON.stringify({ action, ...settings }),
      } : { cache: 'no-store' });
      const json = await response.json();
      if (id !== revision.current) return;
      if (!response.ok || !json.success) throw new Error(json.error || 'Gagal memuat pemicu.');
      setData(json.data);
      if (action === 'configure') {
        setDraft(undefined);
        setNotice('Pengaturan pemicu disimpan.');
      }
      if (action === 'check') {
        setFilter('all');
        setNotice('Pemeriksaan selesai. Hasilnya tersedia di riwayat.');
      }
      if (action) setKey('');
      setError('');
    } catch (err) {
      if (id === revision.current) setError(err instanceof Error ? err.message : 'Periksa koneksi lalu coba lagi.');
    } finally {
      if (action) {
        writing.current = false;
        setBusy(undefined);
      }
    }
  }, []);

  useEffect(() => {
    const update = () => { if (!document.hidden) void refresh(); };
    update();
    const timer = setInterval(update, 20000);
    document.addEventListener('visibilitychange', update);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [refresh]);

  if (!data) return (
    <section className="panel p-6">
      {error ? <div role="alert">{error} <button type="button" className="toolbar-button" onClick={() => void refresh()}>Coba lagi</button></div>
        : <p role="status">Memuat pemicu otomatis…</p>}
    </section>
  );

  const { daily_enabled, daily_at, events_enabled } = draft ?? data;
  const settings = { daily_enabled, daily_at, events_enabled };
  const changed = daily_enabled !== data.daily_enabled || daily_at !== data.daily_at || events_enabled !== data.events_enabled;
  const runs = data.runs.filter(run => filter === 'all' || filter === run.kind);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">Pemeriksaan gudang</h2>
          <p className="mt-1 text-sm text-slate-600">
            {data.local ? 'Server uji lokal' : 'Supabase Cron'} · {data.last_tick ? 'Penjadwal terakhir aktif ' + time(data.last_tick) : 'Menunggu penjadwal'}
          </p>
        </div>
        <button className="toolbar-button" type="button" onClick={onWarehouse}>Buka stok gudang <ArrowRight size={17} /></button>
      </div>
      {!data.healthy && data.daily_enabled && (
        <p role="alert" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
          Penjadwal belum terdeteksi. {data.local ? 'Periksa server pengembangan.' : 'Periksa tugas freshflow-stock-check di Supabase Cron.'}
        </p>
      )}
      <form className="space-y-4" onSubmit={e => {
        e.preventDefault();
        if (changed && daily_at) void refresh('configure', settings, key);
      }}>
        <fieldset disabled={!!busy} className="grid gap-4 md:grid-cols-2">
          <section className="panel space-y-3 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-base font-bold"><AlarmClock className="text-emerald-700" size={20} /> Jadwal harian</h3>
              <Switch label="Aktifkan jadwal harian" checked={daily_enabled}
                change={value => setDraft({ ...settings, daily_enabled: value })} />
            </div>
            <p className="text-sm text-slate-600">Periksa batas aman dan tanggal kedaluwarsa seluruh batch sekali sehari.</p>
            <label className="flex flex-wrap items-center gap-2 text-sm font-medium">Jam pemeriksaan
              <input className="rounded-xl border border-slate-300 px-3" type="time" required value={daily_at}
                onChange={e => setDraft({ ...settings, daily_at: e.target.value })} /> WIB
            </label>
            <p className="text-xs text-slate-600">{changed ? 'Simpan perubahan untuk memperbarui jadwal.' :
              data.next_at ? 'Jadwal berikutnya · ' + time(data.next_at) : 'Jadwal sedang dijeda.'}</p>
          </section>
          <section className="panel space-y-3 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-base font-bold"><BellRing className="text-emerald-700" size={20} /> Pemicu stok kritis</h3>
              <Switch label="Aktifkan pemicu stok kritis" checked={events_enabled}
                change={value => setDraft({ ...settings, events_enabled: value })} />
            </div>
            <p className="text-sm text-slate-600">Setelah mutasi atau perubahan batas aman, catat satu peringatan jika stok layak pakai di bawah batas. Peringatan berakhir saat stok pulih.</p>
            <p className={`inline-flex rounded-xl px-3 py-2 text-sm font-semibold ${data.active_count ? 'bg-rose-50 text-rose-800' : 'bg-emerald-50 text-emerald-800'}`}>
              {data.active_count} peringatan aktif
            </p>
            <p className="text-xs text-slate-500">Semua hasil tercatat di dasbor. Stok dan pesanan tidak diubah.</p>
          </section>
        </fieldset>
        <div className="flex flex-wrap items-center justify-end gap-3">
          {!data.local && <input type="password" aria-label="Kunci admin otomasi" placeholder="Kunci admin otomasi"
            autoComplete="off" value={key} onChange={e => setKey(e.target.value)}
            className="mr-auto rounded-xl border border-slate-300 bg-white px-3 text-sm" />}
          <button type="button" disabled={!!busy} className="toolbar-button disabled:opacity-50"
            onClick={() => void refresh('check', undefined, key)}>
            <Play size={16} /> {busy === 'check' ? 'Memeriksa…' : 'Periksa sekarang'}
          </button>
          <button type="submit" className="primary-button" disabled={!!busy || !changed || !daily_at}>
            {busy === 'configure' ? 'Menyimpan…' : 'Simpan pengaturan'}
          </button>
        </div>
      </form>
      {error && <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-800">{error}</p>}
      {notice && !error && (
        <div role="status" className="flex items-center gap-2 rounded-xl bg-emerald-50 px-4 text-sm text-emerald-800">
          <CheckCircle2 size={18} />{notice}
          <button type="button" aria-label="Tutup pemberitahuan" className="ml-auto px-2" onClick={() => setNotice('')}><X size={16} /></button>
        </div>
      )}
      <section className="panel">
        <header className="flex flex-wrap items-center gap-3 p-5">
          <h2 className="mr-auto flex items-center gap-2 text-lg font-semibold"><History size={19} /> Riwayat 30 aktivitas terakhir</h2>
          <select aria-label="Filter riwayat pemicu" className="rounded-xl border border-slate-200 px-3 text-sm"
            value={filter} onChange={e => setFilter(e.target.value)}>
            <option value="all">Semua pemicu</option>
            {Object.entries(labels).map(([id,label]) => <option key={id} value={id}>{label}</option>)}
          </select>
          <button type="button" className="toolbar-button" aria-label="Muat ulang pemicu" onClick={() => void refresh()}>
            <RefreshCw size={17} />
          </button>
        </header>
        {!runs.length && <p className="border-t border-slate-200 p-5 text-sm text-slate-600">
          {filter === 'all' ? 'Belum ada aktivitas. Pilih “Periksa sekarang” untuk melihat kondisi gudang.' : 'Tidak ada aktivitas yang cocok.'}
        </p>}
        <ul>{runs.map(run => (
          <li key={run.id} className="grid gap-3 border-t border-slate-200 p-5 text-sm sm:grid-cols-[13rem_1fr]">
            <div>
              <span className="font-semibold text-emerald-700">{labels[run.kind]}</span>
              <time className="mt-1 block text-xs text-slate-500" dateTime={run.created_at}>{time(run.created_at)}</time>
            </div>
            <RunDetails run={run} />
          </li>
        ))}</ul>
      </section>
    </div>
  );
}
