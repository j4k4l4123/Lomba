'use client';

import {
  AlertTriangle,
  Calendar,
  Package,
  Plus,
  RotateCcw,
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
} from '@/lib/domain/types';

export type AuditStatusFilter = 'all' | IngredientAuditStatus;

interface WarehouseAuditTabProps {
  supabaseConfigured: boolean;
  ingredients: Ingredient[];
  auditItems: InventoryAuditItem[];
  summary: InventoryAuditSummary;
  referenceDate: string;
  onReferenceDateChange: (date: string) => void;
  onRefresh: () => Promise<void>;
  initialFilter?: AuditStatusFilter;
  onOpenReturns?: () => void;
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
    label: 'Segera Basi',
    className: 'bg-amber-50 text-amber-800 ring-amber-200',
  },
  kritis: {
    label: 'Stok Kritis',
    className: 'bg-rose-50 text-rose-700 ring-rose-200',
  },
  kedaluwarsa: {
    label: 'Kedaluwarsa',
    className: 'bg-slate-100 text-slate-700 ring-slate-300',
  },
};

const BATCH_BADGE: Record<BatchStatus, { label: string; className: string }> = {
  fresh: {
    label: 'Segar',
    className: 'bg-emerald-50 text-emerald-700',
  },
  expiring_soon: {
    label: 'Hampir Basi (<=1 hr)',
    className: 'bg-amber-50 text-amber-800',
  },
  expired: {
    label: 'Kedaluwarsa',
    className: 'bg-rose-50 text-rose-700',
  },
};

export function WarehouseAuditTab({
  supabaseConfigured,
  ingredients,
  auditItems,
  summary,
  referenceDate,
  onReferenceDateChange,
  onRefresh,
  initialFilter = 'all',
  onOpenReturns,
}: WarehouseAuditTabProps) {
  const [statusFilter, setStatusFilter] =
    useState<AuditStatusFilter>(initialFilter);
  const [searchQuery, setSearchQuery] = useState('');
  const [openDrawer, setOpenDrawer] = useState<ActiveFormDrawer>('none');

  const [ingName, setIngName] = useState('');
  const [ingUnit, setIngUnit] = useState('kg');
  const [ingShelfLife, setIngShelfLife] = useState('3');
  const [ingSafetyStock, setIngSafetyStock] = useState('0');
  const [ingSubmitting, setIngSubmitting] = useState(false);

  const [batchIngredientId, setBatchIngredientId] = useState('');
  const [batchQty, setBatchQty] = useState('');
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

  const filteredItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return auditItems.filter((item) => {
      const matchesStatus =
        statusFilter === 'all' ||
        (statusFilter === 'kritis'
          ? item.status === 'kritis' || item.status === 'kedaluwarsa'
          : item.status === statusFilter);
      const matchesQuery =
        !query ||
        item.ingredient.name.toLowerCase().includes(query) ||
        item.batches.some((b) =>
          b.storage_location.toLowerCase().includes(query),
        );
      return matchesStatus && matchesQuery;
    });
  }, [auditItems, searchQuery, statusFilter]);

  const statusCounts = useMemo(() => {
    const counts: Record<AuditStatusFilter, number> = {
      all: auditItems.length,
      kritis: 0,
      segera_kedaluwarsa: 0,
      kedaluwarsa: 0,
      aman: 0,
    };
    for (const item of auditItems) {
      if (item.status === 'kedaluwarsa') {
        counts.kedaluwarsa += 1;
        counts.kritis += 1;
      } else {
        counts[item.status] += 1;
      }
    }
    return counts;
  }, [auditItems]);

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

      setIngName('');
      setIngSafetyStock('0');
      setOpenDrawer('none');
      setFeedback({
        type: 'success',
        message: 'Master bahan baku berhasil ditambahkan.',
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

      setBatchQty('');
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
    if (!window.confirm('Hapus batch stok ini dari catatan gudang?')) {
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
      {/* Compact KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Master Bahan</span>
            <Package className="h-4 w-4 text-emerald-600" aria-hidden="true" />
          </div>
          <p className="tabular-nums mt-2 text-2xl font-bold text-slate-900">
            {summary.totalIngredients}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Batch Layak Pakai</span>
            <Warehouse
              className="h-4 w-4 text-emerald-600"
              aria-hidden="true"
            />
          </div>
          <p className="tabular-nums mt-2 text-2xl font-bold text-emerald-700">
            {summary.usableBatchesCount}
          </p>
        </div>

        <button
          type="button"
          onClick={() =>
            setStatusFilter((prev) => (prev === 'kritis' ? 'all' : 'kritis'))
          }
          className={`rounded-2xl border p-4 text-left shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-[border-color,background-color] duration-150 ${
            statusFilter === 'kritis'
              ? 'border-rose-400 bg-rose-50/40'
              : 'border-slate-200/80 bg-white hover:border-rose-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Stok Kritis</span>
            <AlertTriangle
              className="h-4 w-4 text-rose-500"
              aria-hidden="true"
            />
          </div>
          <p className="tabular-nums mt-2 text-2xl font-bold text-rose-600">
            {summary.criticalIngredientsCount}
          </p>
        </button>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Batch Kedaluwarsa</span>
            <Calendar className="h-4 w-4 text-amber-500" aria-hidden="true" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <p className="tabular-nums text-2xl font-bold text-amber-600">
              {summary.expiredBatchesCount}
            </p>
            {summary.expiredBatchesCount > 0 && onOpenReturns && (
              <button
                type="button"
                onClick={onOpenReturns}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800 transition-[background-color] duration-150 hover:bg-amber-100"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                Retur
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Primary Action Toolbar — Clear Primary vs Secondary CTA */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="relative min-w-[220px] flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama bahan atau lokasi chiller..."
            aria-label="Cari bahan baku atau lokasi penyimpanan"
            className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/70 pr-3 pl-9 text-sm text-slate-800 placeholder:text-slate-400 transition-[border-color,background-color] duration-150 focus:border-emerald-500 focus:bg-white focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              setOpenDrawer((prev) =>
                prev === 'ingredient' ? 'none' : 'ingredient',
              )
            }
            disabled={!supabaseConfigured}
            className={`inline-flex h-10 items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 ${
              openDrawer === 'ingredient'
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Tambah Bahan
          </button>

          <button
            type="button"
            onClick={() =>
              setOpenDrawer((prev) => (prev === 'batch' ? 'none' : 'batch'))
            }
            disabled={!supabaseConfigured || ingredients.length === 0}
            className={`inline-flex h-10 items-center gap-2 rounded-xl px-4 text-xs font-semibold text-white shadow-xs transition-[background-color,transform] duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-slate-300 ${
              openDrawer === 'batch'
                ? 'bg-emerald-700'
                : 'bg-emerald-600 hover:bg-emerald-700'
            }`}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Catat Batch Masuk
          </button>
        </div>
      </div>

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
                Tambah Master Bahan Baku Baru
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
              disabled={!supabaseConfigured || ingSubmitting}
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
                Catat Batch Stok Masuk
              </h2>
              <p className="text-xs text-slate-500">
                Setiap batch tercatat tanggal kedaluwarsanya agar stok basi
                tidak terhitung saat kalkulasi BOM.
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
                onChange={(e) => setBatchIngredientId(e.target.value)}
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

            <div className="sm:col-span-2">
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
                !supabaseConfigured ||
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

      {/* Main Data-First Audit Inventory Panel */}
      <div className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        {/* Filter Pills + Audit Date */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 p-4">
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-slate-100/90 p-1">
            {(
              [
                { key: 'all', label: 'Semua' },
                { key: 'kritis', label: 'Kritis' },
                { key: 'segera_kedaluwarsa', label: 'Segera Basi' },
                { key: 'kedaluwarsa', label: 'Kedaluwarsa' },
                { key: 'aman', label: 'Aman' },
              ] as const
            ).map((pill) => {
              const isActive = statusFilter === pill.key;
              return (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => setStatusFilter(pill.key)}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-[background-color,color,box-shadow] duration-150 ${
                    isActive
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span>{pill.label}</span>
                  <span
                    className={`tabular-nums rounded-full px-1.5 py-0.2 text-[10px] ${
                      isActive
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-slate-200/70 text-slate-600'
                    }`}
                  >
                    {statusCounts[pill.key]}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-500">
            <label htmlFor="audit-ref-date" className="font-medium">
              Tanggal Audit:
            </label>
            <input
              id="audit-ref-date"
              type="date"
              value={referenceDate}
              onChange={(e) => onReferenceDateChange(e.target.value)}
              className="tabular-nums h-9 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 focus:border-emerald-500 focus:outline-none"
            />
          </div>
        </div>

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
              Mulai dengan mendaftarkan Master Bahan Baku, lalu catat batch stok
              beserta tanggal kedaluwarsanya.
            </p>
            <button
              type="button"
              onClick={() => setOpenDrawer('ingredient')}
              disabled={!supabaseConfigured}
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
              const badge = STATUS_BADGE[item.status];
              return (
                <div key={item.ingredient.id} className="space-y-3 p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold text-slate-900">
                          {item.ingredient.name}
                        </h3>
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </div>
                      <p className="tabular-nums mt-1 text-xs text-slate-500">
                        Batas aman: {item.ingredient.safety_stock}{' '}
                        {item.ingredient.unit} • Masa simpan standar:{' '}
                        {item.ingredient.shelf_life_days} hari
                      </p>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <p className="text-[11px] text-slate-500">
                          Layak Pakai / Basi
                        </p>
                        <p className="tabular-nums text-sm font-bold text-slate-900">
                          <span className="text-emerald-700">
                            {item.usableStock} {item.ingredient.unit}
                          </span>{' '}
                          <span className="text-slate-300">/</span>{' '}
                          <span className="text-rose-600">
                            {item.expiredStock} {item.ingredient.unit}
                          </span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setBatchIngredientId(item.ingredient.id);
                          setOpenDrawer('batch');
                          window.scrollTo({ top: 0, behavior: 'auto' });
                        }}
                        className="inline-flex h-10 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition-[background-color,border-color] duration-150 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        Batch
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleDeleteIngredient(
                            item.ingredient.id,
                            item.ingredient.name,
                          )
                        }
                        aria-label={`Hapus bahan ${item.ingredient.name}`}
                        title="Hapus bahan baku"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 transition-[background-color,color] duration-150 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {item.batches.length === 0 ? (
                    <p className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs text-slate-500">
                      Belum ada batch stok tercatat untuk bahan ini.
                    </p>
                  ) : (
                    <div className="overflow-x-auto rounded-xl border border-slate-200/80">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50/90 text-slate-600">
                          <tr>
                            <th className="px-3.5 py-2.5 font-semibold">
                              Jumlah
                            </th>
                            <th className="px-3.5 py-2.5 font-semibold">
                              Kedaluwarsa
                            </th>
                            <th className="px-3.5 py-2.5 font-semibold">
                              Lokasi &amp; Catatan
                            </th>
                            <th className="px-3.5 py-2.5 font-semibold">
                              Status
                            </th>
                            <th className="px-3.5 py-2.5 text-right font-semibold">
                              Aksi
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {item.batches.map((batch) => {
                            const bBadge = BATCH_BADGE[batch.status];
                            return (
                              <tr key={batch.id} className="hover:bg-slate-50/60">
                                <td className="tabular-nums px-3.5 py-2.5 font-semibold text-slate-900">
                                  {batch.quantity} {item.ingredient.unit}
                                </td>
                                <td className="tabular-nums px-3.5 py-2.5 text-slate-600">
                                  {batch.expires_at} ({batch.daysUntilExpiry}{' '}
                                  hr)
                                </td>
                                <td className="px-3.5 py-2.5 text-slate-600">
                                  <span className="font-medium text-slate-800">
                                    {batch.storage_location}
                                  </span>
                                  {batch.notes ? ` — ${batch.notes}` : ''}
                                </td>
                                <td className="px-3.5 py-2.5">
                                  <span
                                    className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${bBadge.className}`}
                                  >
                                    {bBadge.label}
                                  </span>
                                </td>
                                <td className="px-3.5 py-2.5 text-right">
                                  <div className="inline-flex items-center gap-1">
                                    {batch.status !== 'fresh' &&
                                      onOpenReturns && (
                                        <button
                                          type="button"
                                          onClick={onOpenReturns}
                                          className="rounded-lg bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                                        >
                                          Retur
                                        </button>
                                      )}
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleDeleteBatch(batch.id)
                                      }
                                      aria-label="Hapus batch stok"
                                      title="Hapus batch"
                                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                    >
                                      <Trash2
                                        className="h-3.5 w-3.5"
                                        aria-hidden="true"
                                      />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
