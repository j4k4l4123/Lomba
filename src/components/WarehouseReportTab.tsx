'use client';

import { ArrowRight, CookingPot, RefreshCw, Trash2, Warehouse } from 'lucide-react';
import { useEffect, useState } from 'react';
import { stockMoney, todayWib } from '@/lib/domain/stock';
import { summarizeWarehouse, wastePercent, type WarehouseReport } from '@/lib/domain/warehouse-report';

const qty = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 3 });
const percent = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });
const field = 'block w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-normal';
const table = 'responsive-table w-full text-left text-sm [&_th]:px-4 [&_th]:py-3 [&_th]:font-semibold [&_td]:px-4 [&_td]:py-3';
type Summary = ReturnType<typeof summarizeWarehouse>;

function value(cell: Summary['total']['stock']) {
  if (cell.unpriced && cell.unpriced === cell.entries) return 'Belum ada harga';
  return stockMoney.format(cell.amount) + (cell.unpriced ? '*' : '');
}

function Valuation({ data, onWarehouse }: { data: Summary; onWarehouse: () => void }) {
  const { stock, usable, expired } = data.total;
  return (
    <section className="panel overflow-hidden">
      <div className="grid gap-5 bg-emerald-950 p-5 text-white sm:grid-cols-[1.25fr_1fr_1fr] sm:items-center sm:p-6">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-medium text-emerald-100">
            <Warehouse size={19} aria-hidden="true" /> Nilai total gudang
          </h2>
          <p className="mt-1 text-3xl font-bold tracking-tight tabular-nums">{value(stock)}</p>
          <p className="mt-1 text-xs text-emerald-100">{stock.entries} batch tersisa · Harga beli</p>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:col-span-2">
          {[
            { label: 'Layak pakai', cell: usable, color: 'bg-lime-300' },
            { label: 'Kedaluwarsa', cell: expired, color: 'bg-amber-300' },
          ].map(({ label, cell, color }) => (
            <div key={label} className="sm:border-l sm:border-white/20 sm:pl-5">
              <p className="flex items-center gap-2 text-xs"><span className={`size-2 rounded-full ${color}`} />{label}</p>
              <p className="mt-1 text-lg font-semibold tabular-nums">{value(cell)}</p>
              <p className="text-xs text-emerald-100">{cell.entries} batch</p>
            </div>
          ))}
        </div>
      </div>
      {stock.unpriced > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-amber-50 px-5 py-2 text-xs text-amber-900">
          <p>* {stock.unpriced} batch belum memiliki harga dan belum masuk nilai stok.</p>
          <button className="font-semibold underline" onClick={onWarehouse}>Isi harga di rincian batch</button>
        </div>
      )}
      {data.locations.length ? (
        <>
          <table className={table} aria-label="Nilai stok per lokasi penyimpanan">
            <thead className="bg-slate-50 text-slate-600"><tr>
              <th>Lokasi penyimpanan</th><th>Batch</th><th>Layak pakai</th><th>Kedaluwarsa</th><th>Total</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {data.locations.map(row => (
                <tr key={row.label}>
                  <td data-label="Lokasi" className="font-semibold">{row.label}</td>
                  <td data-label="Batch">{row.stock.entries}</td>
                  <td data-label="Layak pakai">{value(row.usable)}</td>
                  <td data-label="Kedaluwarsa">{value(row.expired)}</td>
                  <td data-label="Total" className="font-semibold">{value(row.stock)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <details className="border-t border-slate-200">
            <summary className="px-5 py-4 text-sm font-semibold text-emerald-700">Nilai per bahan ({data.inventory.length})</summary>
            <ul className="divide-y divide-slate-100">
              {data.inventory.map(row => (
                <li key={row.key} className="flex flex-wrap justify-between gap-2 px-5 py-3 text-sm">
                  <span>{row.label} · {qty.format(row.stock.quantity)} {row.unit}</span>
                  <strong>{value(row.stock)}</strong>
                </li>
              ))}
            </ul>
          </details>
        </>
      ) : <p className="p-5 text-sm text-slate-600">Belum ada stok tersisa di lokasi ini.</p>}
    </section>
  );
}

function Activity({ data }: { data: Summary }) {
  const unknown = data.total.waste.unpriced + data.total.used.unpriced;
  if (!data.activity.length) return <p className="p-5 text-sm text-slate-600">Belum ada pemakaian atau pembuangan pada periode ini.</p>;
  return (
    <>
      <div className="grid gap-3 px-5 pb-5 sm:grid-cols-2">
        {([
          { key: 'used', label: 'Digunakan', Icon: CookingPot, color: 'bg-emerald-50 text-emerald-950' },
          { key: 'waste', label: 'Terbuang', Icon: Trash2, color: 'bg-amber-50 text-amber-950' },
        ] as const).map(({ key, label, Icon, color }) => (
          <div key={key} className={`rounded-xl p-4 ${color}`}>
            <h3 className="flex items-center gap-2 text-sm font-semibold"><Icon size={18} aria-hidden="true" /> {label}</h3>
            <p className="mt-2 text-2xl font-bold tabular-nums">{value(data.total[key])}</p>
            <p className="mt-1 text-sm">{data.units.filter(row => row[key].quantity > 0)
              .map(row => qty.format(row[key].quantity) + ' ' + row.unit).join(' · ') || 'Tidak ada'}</p>
          </div>
        ))}
      </div>
      {unknown > 0 && <p className="px-5 pb-4 text-xs text-amber-900">
        * {unknown} mutasi belum memiliki harga saat dicatat. Jumlah bahan tetap dihitung.
      </p>}
      <table className={table} aria-label="Jumlah dan biaya pemakaian dan pembuangan per bahan">
        <thead className="bg-slate-50 text-slate-600"><tr>
          <th>Bahan</th><th>Digunakan</th><th>Terbuang</th><th>Persentase terbuang</th>
        </tr></thead>
        <tbody className="divide-y divide-slate-100">
          {data.activity.map(row => {
            const rate = wastePercent(row.used.quantity, row.waste.quantity);
            return (
              <tr key={row.key}>
                <td data-label="Bahan" className="font-semibold">{row.label}</td>
                {(['used', 'waste'] as const).map(key => (
                  <td key={key} data-label={key === 'used' ? 'Digunakan' : 'Terbuang'}>
                    <div><strong>{qty.format(row[key].quantity)} {row.unit}</strong>
                      <p className="text-xs text-slate-500">{value(row[key])}</p></div>
                  </td>
                ))}
                <td data-label="Terbuang (%)">
                  <div className="flex items-center gap-3">
                    <span className="flex h-2 w-24 overflow-hidden rounded-full bg-emerald-600" aria-hidden="true">
                      <span className="ml-auto bg-amber-500" style={{ width: rate + '%' }} />
                    </span>
                    <span className="font-semibold">{percent.format(rate)}%</span>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="border-t border-slate-200 px-5 py-3 text-xs text-slate-600">
        Persentase terbuang dihitung dari jumlah yang dibuang dibagi total yang digunakan dan dibuang per bahan.
      </p>
    </>
  );
}

export function WarehouseReportTab({ onWarehouse }: { onWarehouse: () => void }) {
  const today = todayWib();
  const [start, setStart] = useState(today.slice(0, 8) + '01');
  const [end, setEnd] = useState(today);
  const [location, setLocation] = useState('');
  const [report, setReport] = useState<WarehouseReport>();
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');
  const valid = !!start && !!end && start <= end && end <= today;

  useEffect(() => {
    if (!valid) return;
    const controller = new AbortController();
    fetch(`/api/inventory/report?start=${start}&end=${end}`, { signal: controller.signal, cache: 'no-store' })
      .then(res => res.json())
      .then(result => {
        if (controller.signal.aborted) return;
        if (!result.success) throw new Error(result.error);
        setReport(result.data);
        setError('');
      })
      .catch(err => {
        if (!controller.signal.aborted) setError(err.message ?? 'Gagal memuat laporan.');
      });
    return () => controller.abort();
  }, [start, end, revision, valid]);

  const locations = [...new Set(report?.rows.map(row => row.location))].sort();
  const data = report && summarizeWarehouse(report.rows, location);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">Saldo saat ini</h2>
          <p className="text-xs text-slate-600">Stok fisik termasuk batch kedaluwarsa yang belum dikeluarkan.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select className="min-h-11 max-w-56 rounded-xl border border-slate-300 bg-white px-3 text-sm"
            aria-label="Lokasi gudang" value={location} onChange={e => setLocation(e.target.value)}>
            <option value="">Semua lokasi</option>
            {location && !locations.includes(location) && <option>{location}</option>}
            {locations.map(place => <option key={place}>{place}</option>)}
          </select>
          <button type="button" className="toolbar-button" onClick={() => setRevision(n => n + 1)} aria-label="Muat ulang laporan"><RefreshCw size={17} /></button>
          <button type="button" className="primary-button" onClick={onWarehouse}>Buka stok <ArrowRight size={16} /></button>
        </div>
      </div>
      {error && <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-800">{error}</p>}
      {!data && !error && <p role="status">Memuat laporan…</p>}
      {data && !error && <Valuation data={data} onWarehouse={onWarehouse} />}
      <section className="panel overflow-hidden">
        <header className="flex flex-wrap items-end justify-between gap-3 p-5">
          <div className="min-w-44 flex-1">
            <h2 className="text-lg font-bold">Pemakaian dan bahan terbuang</h2>
            <p className="mt-1 text-xs text-slate-600">Periode WIB · Retur, koreksi, dan penghapusan tidak dihitung.</p>
          </div>
          <div className="flex flex-wrap items-end gap-2 text-xs font-semibold">
            <label>Dari<input type="date" value={start} max={today} onChange={e => setStart(e.target.value)} className={field} /></label>
            <label>Sampai<input type="date" value={end} max={today} onChange={e => setEnd(e.target.value)} className={field} /></label>
          </div>
        </header>
        {!valid ? <p className="px-5 pb-4 text-sm text-rose-700" role="alert">Pilih rentang tanggal yang valid hingga hari ini.</p>
          : !error && (data && report?.start === start && report.end === end ? <Activity data={data} />
            : <p role="status" className="px-5 pb-4 text-sm">Memuat pemakaian…</p>)}
      </section>
    </div>
  );
}
