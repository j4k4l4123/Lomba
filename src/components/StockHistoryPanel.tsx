'use client';

import { RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { stockMoney, type StockHistory } from '@/lib/domain/stock';
import type { InventoryAuditItem } from '@/lib/domain/types';
import { round3 } from '@/lib/domain/inventory-audit';

const labels = {
  in: 'Masuk', out: 'Digunakan', waste: 'Terbuang', count: 'Koreksi', opening: 'Saldo awal',
  delete: 'Batch dihapus', change: 'Perubahan saldo',
};
const when = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta',
});
const qty = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 3 });

export function StockHistoryPanel({ auditItems }: { auditItems: InventoryAuditItem[] }) {
  const [rows, setRows] = useState<StockHistory[]>();
  const [filter, setFilter] = useState('');
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/inventory/movements', { signal: controller.signal, cache: 'no-store' })
      .then(res => res.json())
      .then(result => {
        if (controller.signal.aborted) return;
        if (!result.success) throw new Error(result.error);
        setRows(result.data);
        setError('');
      })
      .catch(err => {
        if (!controller.signal.aborted) setError(err.message ?? 'Gagal memuat riwayat.');
      });
    return () => controller.abort();
  }, [revision, auditItems]);

  const list = rows?.filter(row => [row.ingredient_name, row.storage_location, row.batch_id, row.is_return ? 'Retur' : labels[row.kind], row.notes]
    .some(text => text?.toLowerCase().includes(filter.trim().toLowerCase())));
  return (
    <section className="panel overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 p-4">
        <div className="mr-auto">
          <h2 className="text-lg font-semibold">Riwayat stok</h2>
          <p className="text-xs text-slate-500">100 perubahan terakhir per batch · WIB</p>
        </div>
        <input type="search" aria-label="Cari riwayat stok" placeholder="Cari bahan, batch, atau lokasi"
          value={filter} onChange={e => setFilter(e.target.value)} className="w-64 rounded-xl border border-slate-300 px-3 text-sm" />
        <button type="button" aria-label="Muat ulang riwayat" className="toolbar-button" onClick={() => setRevision(r => r+1)}>
          <RefreshCw size={16} />
        </button>
      </div>
      {error && <p role="alert" className="p-4 text-rose-700">{error}</p>}
      {!error && !list?.length && (
        <p role="status" className="p-5 text-sm text-slate-500">
          {!list ? 'Memuat riwayat…' : filter ? 'Tidak ada mutasi yang cocok.' : 'Belum ada perubahan stok.'}
        </p>
      )}
      <ul className="max-h-96 overflow-auto">
        {list?.map(row => {
          const diff = round3(row.after_qty - row.before_qty);
          return (
            <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-5 py-3 text-sm">
              <div className="min-w-40 flex-1">
                <strong>{row.ingredient_name}</strong> · {row.is_return ? 'Retur' : labels[row.kind]}
                <p className="text-xs text-slate-500">{row.storage_location} · #{row.batch_id.slice(0,6)} · {when.format(new Date(row.created_at))}</p>
                {row.notes && <p className="mt-1 text-xs text-slate-600">{row.notes}</p>}
              </div>
              <div className="text-right tabular-nums">
                <strong className={diff < 0 ? 'text-amber-800' : 'text-emerald-700'}>{diff > 0 ? '+' : ''}{qty.format(diff)} {row.unit}</strong>
                <p className="text-xs text-slate-500">{qty.format(row.before_qty)} → {qty.format(row.after_qty)} {row.unit}</p>
                {row.unit_cost != null && <p className="text-xs">{stockMoney.format(Math.abs(diff) * row.unit_cost)}</p>}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
