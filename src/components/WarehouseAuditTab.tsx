'use client';

import {
  ChartColumn,
  ChevronDown,
  History,
  Minus,
  Plus,
  Search,
  Trash2,
  Warehouse,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type {
  BatchStatus,
  Ingredient,
  IngredientAuditStatus,
  InventoryAuditItem,
  InventoryAuditSummary,
  InventoryBatch,
} from '@/lib/domain/types';

import { stockMoney } from '@/lib/domain/stock';
import { matchesAuditFilter, type AuditStatusFilter } from '@/lib/domain/audit-filters';
import { StockMovementDialog, type StockSelection } from './StockMovementDialog';
import { StockHistoryPanel } from './StockHistoryPanel';

const filters = [
  { key: 'all', label: 'Semua' },
  { key: 'kritis', label: 'Stok kritis' },
  { key: 'segera_kedaluwarsa', label: 'Hampir kedaluwarsa' },
  { key: 'kedaluwarsa', label: 'Kedaluwarsa' },
  { key: 'aman', label: 'Aman' },
] as const;

const dateFormat = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'UTC' });

interface WarehouseAuditTabProps {
  ingredients: Ingredient[];
  auditItems: InventoryAuditItem[];
  summary: InventoryAuditSummary;
  initialForm?: ActiveFormDrawer;
  onRefresh: () => Promise<void>;
  initialFilter?: AuditStatusFilter;
  onOpenReturns?: (batchId: string) => void;
  onReport: () => void;
}

type ActiveFormDrawer = 'none' | 'ingredient' | 'batch';

const STATUS_BADGE: Record<
  IngredientAuditStatus,
  { label: string; className: string }
> = {
  aman: {
    label: 'Aman',
    className: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  },
  segera_kedaluwarsa: {
    label: 'Hampir kedaluwarsa',
    className: 'bg-amber-50 text-amber-800 ring-amber-200',
  },
  kritis: {
    label: 'Stok kritis',
    className: 'bg-rose-50 text-rose-700 ring-rose-200',
  },
  kedaluwarsa: {
    label: 'Kedaluwarsa',
    className: 'bg-rose-50 text-rose-700 ring-rose-200',
  },
};

const BATCH_BADGE: Record<BatchStatus, { label: string; className: string }> = {
  fresh: {
    label: 'Segar',
    className: 'bg-emerald-50 text-emerald-700',
  },
  expiring_soon: {
    label: 'Sisa 0–1 hari',
    className: 'bg-amber-50 text-amber-800',
  },
  expired: {
    label: 'Kedaluwarsa',
    className: 'bg-rose-50 text-rose-700',
  },
};

function BatchCost({ batch, unit, onRefresh }: {
  batch: InventoryBatch; unit: string; onRefresh: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const unit_cost = Number(new FormData(event.currentTarget).get('price'));
    setSaving(true);
    setError('');
    try {
      const res = await fetch('/api/inventory/' + batch.id, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ unit_cost, previous_cost: batch.unit_cost ?? null }),
      });
      const result = await res.json();
      if (!res.ok || !result.success) throw new Error(result.error || 'Gagal menyimpan harga.');
      await onRefresh();
      setEditing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan harga.');
    } finally {
      setSaving(false);
    }
  }
  if (editing) return (
    <form className="my-2 space-y-1.5 text-xs" onSubmit={save}>
      <label className="block">Harga beli per {unit} (Rp)
        <input type="number" name="price" min="0" max="999999999999.99" step="0.01" required
          defaultValue={batch.unit_cost ?? ''} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3" />
      </label>
      <p>Harga berlaku untuk stok tersisa dan mutasi berikutnya.</p>
      {error && <p role="alert" className="text-rose-700">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button className="primary-button" disabled={saving}>{saving ? 'Menyimpan…' : 'Simpan harga'}</button>
        <button className="toolbar-button" type="button" disabled={saving} onClick={() => setEditing(false)}>Batal</button>
      </div>
    </form>
  );
  return (
    <div className="flex flex-wrap items-center gap-x-2 text-xs">
      {batch.unit_cost != null && <span>{stockMoney.format(batch.unit_cost)}/{unit} · <strong>{stockMoney.format(batch.unit_cost * batch.quantity)}</strong></span>}
      <button type="button" className="font-semibold text-emerald-700 underline underline-offset-2"
        onClick={() => { setEditing(true); setError(''); }}>
        {batch.unit_cost == null ? 'Isi harga beli' : 'Ubah harga'}
      </button>
    </div>
  );
}

export function WarehouseAuditTab({
  ingredients,
  auditItems,
  summary,
  initialForm = 'none',
  onRefresh,
  initialFilter = 'all',
  onOpenReturns,
  onReport,
}: WarehouseAuditTabProps) {
  const [statusFilter, setStatusFilter] =
    useState<AuditStatusFilter>(initialFilter);
  const [searchQuery, setSearchQuery] = useState('');
  const [openDrawer, setOpenDrawer] = useState<ActiveFormDrawer>(initialForm);
  const [movement, setMovement] = useState<StockSelection | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  const [ingName, setIngName] = useState('');
  const [ingUnit, setIngUnit] = useState('kg');
  const [ingShelfLife, setIngShelfLife] = useState('3');
  const [ingSafetyStock, setIngSafetyStock] = useState('0');
  const [ingSubmitting, setIngSubmitting] = useState(false);

  const [batchIngredientId, setBatchIngredientId] = useState('');
  const [batchQty, setBatchQty] = useState('');
  const [batchCost, setBatchCost] = useState('');
  const [batchExpiry, setBatchExpiry] = useState('');
  const [batchLocation, setBatchLocation] = useState('Kulkas Utama');
  const [batchNotes, setBatchNotes] = useState('');
  const [batchSubmitting, setBatchSubmitting] = useState(false);

  const [feedback, setFeedback] = useState<{
    type: 'error' | 'success';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (openDrawer === 'none') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenDrawer('none');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openDrawer]);

  const activeIngredientId =
    batchIngredientId && ingredients.some((i) => i.id === batchIngredientId)
      ? batchIngredientId
      : (ingredients[0]?.id ?? '');
  const batchUnit = ingredients.find(i => i.id === activeIngredientId)?.unit ?? 'satuan';

  const filteredItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return auditItems.filter((item) => {
      const matchesStatus = matchesAuditFilter(item, statusFilter);
      const matchesQuery =
        !query ||
        item.ingredient.name.toLowerCase().includes(query) ||
        item.batches.some((b) =>
          b.storage_location.toLowerCase().includes(query),
        );
      return matchesStatus && matchesQuery;
    });
  }, [auditItems, searchQuery, statusFilter]);

  const filterOptions = useMemo(() => filters.map(option => ({
    ...option,
    count: auditItems.filter(item => matchesAuditFilter(item, option.key)).length,
  })), [auditItems]);

  async function handleCreateIngredient(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setIngSubmitting(true);

    try {
      const res = await fetch('/api/ingredients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: ingName,
          unit: ingUnit,
          shelf_life_days: Number(ingShelfLife),
          safety_stock: Number(ingSafetyStock),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setFeedback({
          type: 'error',
          message: json.error ?? 'Gagal menyimpan bahan baku.',
        });
        return;
      }

      if (json.data?.id) {
        setBatchIngredientId(json.data.id);
        setBatchCost('');
      }
      setSearchQuery('');
      setStatusFilter('all');
      setIngName('');
      setIngSafetyStock('0');
      setOpenDrawer('none');
      setFeedback({
        type: 'success',
        message: 'Bahan berhasil ditambahkan. Pilih “Catat stok masuk” untuk mengisi jumlahnya.',
      });
      await onRefresh();
    } catch {
      setFeedback({
        type: 'error',
        message: 'Terjadi kesalahan jaringan saat menambah bahan baku.',
      });
    } finally {
      setIngSubmitting(false);
    }
  }

  async function handleCreateBatch(e: React.FormEvent) {
    e.preventDefault();
    if (!activeIngredientId) {
      setFeedback({
        type: 'error',
        message: 'Tambahkan master bahan baku terlebih dahulu.',
      });
      return;
    }

    setFeedback(null);
    setBatchSubmitting(true);

    try {
      const res = await fetch('/api/inventory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ingredient_id: activeIngredientId,
          quantity: Number(batchQty),
          unit_cost: batchCost === '' ? null : Number(batchCost),
          expires_at: batchExpiry,
          storage_location: batchLocation,
          notes: batchNotes || null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setFeedback({
          type: 'error',
          message: json.error ?? 'Gagal menyimpan batch stok.',
        });
        return;
      }

      setSearchQuery('');
      setStatusFilter('all');
      setBatchQty('');
      setBatchCost('');
      setBatchExpiry('');
      setBatchNotes('');
      setOpenDrawer('none');
      setFeedback({
        type: 'success',
        message: 'Batch stok gudang berhasil dicatat.',
      });
      await onRefresh();
    } catch {
      setFeedback({
        type: 'error',
        message: 'Terjadi kesalahan jaringan saat menambah batch stok.',
      });
    } finally {
      setBatchSubmitting(false);
    }
  }

  async function handleDeleteIngredient(id: string, name: string) {
    if (
      !window.confirm(
        `Hapus bahan baku "${name}" beserta seluruh batch stoknya?`,
      )
    ) {
      return;
    }
    setFeedback(null);
    try {
      const res = await fetch(`/api/ingredients/${id}`, { method: 'DELETE' });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setFeedback({
          type: 'error',
          message: json.error ?? 'Gagal menghapus bahan baku.',
        });
        return;
      }
      setFeedback({
        type: 'success',
        message: `Bahan "${name}" berhasil dihapus.`,
      });
      await onRefresh();
    } catch {
      setFeedback({
        type: 'error',
        message: 'Terjadi kesalahan jaringan saat menghapus bahan baku.',
      });
    }
  }

  async function handleDeleteBatch(id: string) {
    if (!window.confirm('Hapus batch ini dari catatan? Penghapusan tidak masuk laporan bahan terbuang. Gunakan “Buang” untuk mencatat limbah.')) {
      return;
    }
    setFeedback(null);
    try {
      const res = await fetch(`/api/inventory/${id}`, { method: 'DELETE' });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setFeedback({
          type: 'error',
          message: json.error ?? 'Gagal menghapus batch.',
        });
        return;
      }
      await onRefresh();
    } catch {
      setFeedback({
        type: 'error',
        message: 'Terjadi kesalahan jaringan saat menghapus batch.',
      });
    }
  }

  return (
    <div className="space-y-5">
      {movement && (
        <StockMovementDialog selection={movement} onClose={() => setMovement(null)} onRefresh={onRefresh}
          onSaved={message => {
            setMovement(null);
            setFeedback({ type: 'success', message });
            void onRefresh();
          }} />
      )}
      <div className="flex flex-wrap items-center gap-3">
        {auditItems.length > 0 && (
          <div className="relative min-w-52 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-500"
              size={18} aria-hidden="true" />
            <input type="search" value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
              placeholder="Cari bahan atau lokasi" aria-label="Cari bahan atau lokasi"
              className="h-11 w-full rounded-xl border border-slate-300 bg-white pr-3 pl-10 text-sm" />
          </div>
        )}
        <button type="button" className="toolbar-button" onClick={onReport}>
          <ChartColumn size={17} aria-hidden="true" /> Laporan gudang
        </button>
        <button type="button" className="toolbar-button aria-expanded:bg-emerald-50 aria-expanded:text-emerald-700"
          aria-expanded={showHistory} onClick={() => setShowHistory(!showHistory)}>
          <History size={17} aria-hidden="true" /> Riwayat stok
        </button>
        {auditItems.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <button type="button" aria-expanded={openDrawer === 'ingredient'}
              onClick={() => setOpenDrawer(openDrawer === 'ingredient' ? 'none' : 'ingredient')}
              className="toolbar-button max-sm:px-2">
              Tambah bahan
            </button>
            <button type="button" aria-expanded={openDrawer === 'batch'}
              onClick={() => setOpenDrawer(openDrawer === 'batch' ? 'none' : 'batch')}
              className="primary-button max-sm:gap-1 max-sm:px-2">
              <Plus size={17} aria-hidden="true" /> Catat stok masuk
            </button>
          </div>
        )}
      </div>
      {showHistory && <StockHistoryPanel auditItems={auditItems} />}

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          aria-live="polite"
          className={`flex items-center justify-between rounded-2xl border px-4 py-3 text-sm ${
            feedback.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          <span>{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Tutup notifikasi"
            className="rounded-lg p-1 opacity-70 hover:opacity-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* On-Demand Form Drawer: Tambah Master Bahan */}
      {openDrawer === 'ingredient' && (
        <form
          onSubmit={handleCreateIngredient}
          className="animate-panel-enter space-y-4 rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Tambah bahan baku
              </h2>
              <p className="text-xs text-slate-500">
                Daftarkan nama bahan segar, satuan, masa simpan, dan batas aman
                stok.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpenDrawer('none')}
              aria-label="Tutup form tambah bahan"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2">
              <label
                htmlFor="ing-name"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Nama Bahan <span aria-hidden="true">*</span>
              </label>
              <input
                id="ing-name"
                type="text"
                required
                value={ingName}
                onChange={(e) => setIngName(e.target.value)}
                placeholder="Contoh: Dada Ayam Fillet"
                className="h-10 w-full rounded-xl border border-slate-300 px-3 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="ing-unit"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Satuan <span aria-hidden="true">*</span>
              </label>
              <input
                id="ing-unit"
                type="text"
                required
                value={ingUnit}
                onChange={(e) => setIngUnit(e.target.value)}
                placeholder="kg / liter / ikat"
                className="h-10 w-full rounded-xl border border-slate-300 px-3 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="ing-shelf-life"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Masa Simpan (Hari)
              </label>
              <input
                id="ing-shelf-life"
                type="number"
                min={1}
                required
                value={ingShelfLife}
                onChange={(e) => setIngShelfLife(e.target.value)}
                className="tabular-nums h-10 w-full rounded-xl border border-slate-300 px-3 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="ing-safety-stock"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Batas Aman / Safety Stock ({ingUnit || 'satuan'})
              </label>
              <input
                id="ing-safety-stock"
                type="number"
                min={0}
                step="0.001"
                required
                value={ingSafetyStock}
                onChange={(e) => setIngSafetyStock(e.target.value)}
                className="tabular-nums h-10 w-full rounded-xl border border-slate-300 px-3 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setOpenDrawer('none')}
              className="h-10 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={ingSubmitting}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-600 px-5 text-xs font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-emerald-700 active:scale-[0.98] disabled:bg-slate-300"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {ingSubmitting ? 'Menyimpan...' : 'Simpan Bahan Baku'}
            </button>
          </div>
        </form>
      )}

      {/* On-Demand Form Drawer: Catat Batch Masuk */}
      {openDrawer === 'batch' && (
        <form
          onSubmit={handleCreateBatch}
          className="animate-panel-enter space-y-4 rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Catat stok masuk
              </h2>
              <p className="text-xs text-slate-500">
                Catat satu batch untuk setiap tanggal kedaluwarsa dan lokasi penyimpanan.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpenDrawer('none')}
              aria-label="Tutup form catat batch"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label
                htmlFor="batch-ingredient"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Bahan Baku <span aria-hidden="true">*</span>
              </label>
              <select
                id="batch-ingredient"
                value={activeIngredientId}
                onChange={(e) => { setBatchIngredientId(e.target.value); setBatchCost(''); }}
                disabled={ingredients.length === 0}
                className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm focus:border-emerald-500 focus:outline-none disabled:bg-slate-100"
              >
                {ingredients.map((ing) => (
                  <option key={ing.id} value={ing.id}>
                    {ing.name} ({ing.unit})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="batch-qty"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Jumlah Masuk <span aria-hidden="true">*</span>
              </label>
              <input
                id="batch-qty"
                type="number"
                min="0.001"
                step="0.001"
                required
                value={batchQty}
                onChange={(e) => setBatchQty(e.target.value)}
                placeholder="Contoh: 5"
                className="tabular-nums h-10 w-full rounded-xl border border-slate-300 px-3 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="batch-expiry"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Tanggal Kedaluwarsa <span aria-hidden="true">*</span>
              </label>
              <input
                id="batch-expiry"
                type="date"
                required
                value={batchExpiry}
                onChange={(e) => setBatchExpiry(e.target.value)}
                className="tabular-nums h-10 w-full rounded-xl border border-slate-300 px-3 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="batch-location"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Lokasi Penyimpanan
              </label>
              <input
                id="batch-location"
                type="text"
                required
                value={batchLocation}
                onChange={(e) => setBatchLocation(e.target.value)}
                placeholder="Kulkas Utama / Chiller"
                className="h-10 w-full rounded-xl border border-slate-300 px-3 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <label className="block text-xs font-semibold text-slate-700">
              Harga beli per {batchUnit} (Rp)
              <input id="batch-cost" type="number" inputMode="decimal" min="0" max="999999999999.99" step="0.01"
                value={batchCost} onChange={e => setBatchCost(e.target.value)} placeholder="Belum ada harga"
                className="mt-1 block w-full rounded-xl border border-slate-300 px-3 text-sm font-normal tabular-nums" />
              <span className="mt-1 block font-normal text-slate-600">
                {batchCost !== '' && batchQty !== '' ? 'Nilai batch · ' + stockMoney.format(Number(batchCost) * Number(batchQty))
                  : 'Kosongkan bila harga belum diketahui.'}
              </span>
            </label>
            <div>
              <label
                htmlFor="batch-notes"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Catatan (Opsional)
              </label>
              <input
                id="batch-notes"
                type="text"
                value={batchNotes}
                onChange={(e) => setBatchNotes(e.target.value)}
                placeholder="Batch kiriman pagi / catatan kualitas"
                className="h-10 w-full rounded-xl border border-slate-300 px-3 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setOpenDrawer('none')}
              className="h-10 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={
                ingredients.length === 0 ||
                batchSubmitting
              }
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-600 px-5 text-xs font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-emerald-700 active:scale-[0.98] disabled:bg-slate-300"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {batchSubmitting ? 'Menyimpan...' : 'Simpan Batch Stok'}
            </button>
          </div>
        </form>
      )}

      {(auditItems.length > 0 || openDrawer === 'none') && (
        <section className="panel">
          {auditItems.length > 0 && (
            <div className="space-y-3 border-b border-slate-200 p-4 sm:p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-lg font-semibold">Daftar bahan</h2>
                <p className="text-xs text-slate-500">
                  {summary.usableBatchesCount} batch layak pakai · {summary.expiredBatchesCount} kedaluwarsa
                </p>
              </div>
              <label className="block space-y-1 sm:hidden">
                <span className="text-xs font-medium text-slate-600">Filter bahan</span>
                <select value={statusFilter} onChange={e => setStatusFilter(e.target.value as AuditStatusFilter)}
                  className="block h-11 w-full rounded-xl border border-slate-300 bg-white px-3 font-medium text-emerald-800">
                  {filterOptions.map(({ key, label, count }) => (
                    <option key={key} value={key}>{label} ({count})</option>
                  ))}
                </select>
              </label>
              <div className="hidden flex-wrap gap-2 sm:flex" role="group" aria-label="Filter bahan">
                {filterOptions.map(({ key, label, count }) => (
                  <button key={key} type="button" onClick={() => setStatusFilter(key)}
                    aria-pressed={statusFilter === key}
                    className="rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 aria-pressed:border-emerald-700 aria-pressed:bg-emerald-700 aria-pressed:text-white">
                    {label} <span className="ml-1 font-bold tabular-nums">
                      {count}
                    </span>
                  </button>
                ))}
              </div>
              <p role="status" className="text-xs text-slate-500">
                {filteredItems.length} dari {summary.totalIngredients} bahan.<span className="hidden sm:inline"> Satu bahan bisa masuk beberapa kategori.</span>
              </p>
            </div>
          )}

          {auditItems.length === 0 ? (
            <div className="p-12 text-center">
              <Warehouse
                className="mx-auto h-10 w-10 text-slate-300"
                aria-hidden="true"
              />
              <h3 className="mt-3 text-sm font-bold text-slate-900">
                Gudang masih kosong
              </h3>
              <p className="mx-auto mt-1 max-w-sm text-xs text-slate-500">
                Mulai dengan menambahkan bahan baku, lalu catat batch stok
                beserta tanggal kedaluwarsanya.
              </p>
              <button
                type="button"
                onClick={() => setOpenDrawer('ingredient')}
                className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 disabled:bg-slate-300"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Tambah Bahan Pertama
              </button>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              Tidak ada bahan yang cocok dengan filter atau pencarian Anda.{' '}
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('all');
                  setSearchQuery('');
                }}
                className="font-semibold text-emerald-700 underline underline-offset-2"
              >
                Tampilkan semua
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-200/80">
              {filteredItems.map((item) => {
                const { ingredient, batches } = item;
                const expired = matchesAuditFilter(item, 'kedaluwarsa');
                const badge = STATUS_BADGE[expired && item.status === 'aman' ? 'kedaluwarsa' : item.status];
                const showBatches = statusFilter === 'kedaluwarsa' || statusFilter === 'segera_kedaluwarsa';
                return (
                  <div key={ingredient.id} className="p-4 sm:px-5">
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
                      <div className="min-w-48 flex-1">
                        <h3 className="flex flex-wrap items-center gap-2 text-base font-semibold">
                          {ingredient.name}
                          <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${badge.className}`}>
                            {badge.label}
                          </span>
                        </h3>
                        <p className="mt-1 text-xs text-slate-500">
                          Batas aman {ingredient.safety_stock} {ingredient.unit} · Masa simpan {ingredient.shelf_life_days} hari
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 tabular-nums">
                        <div>
                          <p className="text-xs text-slate-500">Layak pakai</p>
                          <strong>{item.usableStock} {ingredient.unit}</strong>
                        </div>
                        <div>
                          <p className="text-xs text-slate-500">Kedaluwarsa</p>
                          <strong className={expired ? 'text-rose-700' : 'text-slate-600'}>
                            {item.expiredStock} {ingredient.unit}
                          </strong>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          <button type="button" className="toolbar-button max-sm:px-2"
                            aria-label={`Tambah stok ${ingredient.name}`}
                            onClick={() => {
                              if (activeIngredientId !== ingredient.id) setBatchCost('');
                              setBatchIngredientId(ingredient.id);
                              setOpenDrawer('batch');
                              window.scrollTo(0, 0);
                            }}>
                            <Plus size={16} aria-hidden="true" /> Masuk
                          </button>
                          {batches.length > 0 && (
                            <button type="button" className="toolbar-button max-sm:px-2"
                              aria-label={`Stok keluar ${ingredient.name}`}
                              onClick={() => { setFeedback(null); setMovement({ item }); }}>
                              <Minus size={16} aria-hidden="true" /> Stok keluar
                            </button>
                          )}
                          <button type="button" aria-label={`Hapus bahan ${ingredient.name}`}
                            onClick={() => void handleDeleteIngredient(ingredient.id, ingredient.name)}
                            className="grid size-11 place-items-center rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-700">
                            <Trash2 size={17} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </div>
                    {!batches.length ? (
                      <p className="mt-2 text-xs text-slate-500">Belum ada stok masuk.</p>
                    ) : (
                      <details key={statusFilter} open={showBatches} className="group mt-1">
                        <summary className="inline-flex min-h-10 items-center gap-2 text-xs font-semibold text-emerald-700">
                          <ChevronDown size={17} className="transition-transform group-open:rotate-180" aria-hidden="true" />
                          Rincian {batches.length} batch
                        </summary>
                        <ul className="divide-y divide-slate-200 rounded-xl bg-slate-50 px-4">
                          {batches.map(batch => {
                            const status = BATCH_BADGE[batch.status];
                            return (
                              <li key={batch.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 py-3 text-sm">
                                <strong>{batch.quantity} {ingredient.unit}</strong>
                                <div className="min-w-44 flex-1">
                                  <p>{batch.storage_location} · #{batch.id.slice(0,6)}</p>
                                  <p className="text-xs text-slate-500">Kedaluwarsa {dateFormat.format(new Date(batch.expires_at))}</p>
                                  {batch.notes && <p className="text-xs text-slate-600">{batch.notes}</p>}
                                  <BatchCost batch={batch} unit={ingredient.unit} onRefresh={onRefresh} />
                                </div>
                                <span className={`rounded-md px-2 py-1 text-xs font-medium ${status.className}`}>
                                  {status.label}
                                </span>
                                <div className="ml-auto flex flex-wrap gap-1">
                                  <button type="button" className="toolbar-button text-amber-800"
                                    aria-label={`Buang ${ingredient.name} di ${batch.storage_location}`}
                                    onClick={() => { setFeedback(null); setMovement({ item, batchId: batch.id, kind: 'waste' }); }}>
                                    Buang
                                  </button>
                                  <button type="button" className="toolbar-button"
                                    aria-label={`Koreksi stok ${ingredient.name} di ${batch.storage_location}`}
                                    onClick={() => { setFeedback(null); setMovement({ item, batchId: batch.id }); }}>
                                    Koreksi
                                  </button>
                                  {batch.status !== 'fresh' && batch.quantity > 0 && onOpenReturns && (
                                    <button type="button" onClick={() => onOpenReturns(batch.id)} className="toolbar-button">Retur</button>
                                  )}
                                  <button type="button" onClick={() => void handleDeleteBatch(batch.id)}
                                    aria-label={`Hapus batch ${ingredient.name} di ${batch.storage_location}`}
                                    className="grid size-11 place-items-center rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-700">
                                    <Trash2 size={17} aria-hidden="true" />
                                  </button>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      </details>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
