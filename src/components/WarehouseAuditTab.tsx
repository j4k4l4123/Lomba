'use client';

import {
  AlertTriangle,
  Calendar,
  Package,
  Plus,
  Trash2,
  Warehouse,
} from 'lucide-react';
import { useState } from 'react';
import type {
  BatchStatus,
  Ingredient,
  InventoryAuditItem,
  IngredientAuditStatus,
  InventoryAuditSummary,
} from '@/lib/domain/types';

interface WarehouseAuditTabProps {
  supabaseConfigured: boolean;
  ingredients: Ingredient[];
  auditItems: InventoryAuditItem[];
  summary: InventoryAuditSummary;
  referenceDate: string;
  onReferenceDateChange: (date: string) => void;
  onRefresh: () => Promise<void>;
}

const STATUS_BADGE: Record<
  IngredientAuditStatus,
  { label: string; className: string }
> = {
  aman: {
    label: 'Aman',
    className: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  },
  segera_kedaluwarsa: {
    label: 'Segera Kedaluwarsa',
    className: 'bg-amber-50 text-amber-700 ring-amber-200',
  },
  kritis: {
    label: 'Stok Kritis',
    className: 'bg-rose-50 text-rose-700 ring-rose-200',
  },
  kedaluwarsa: {
    label: 'Semua Kedaluwarsa',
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
    className: 'bg-amber-50 text-amber-700',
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
}: WarehouseAuditTabProps) {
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

  const activeIngredientId =
    batchIngredientId && ingredients.some((i) => i.id === batchIngredientId)
      ? batchIngredientId
      : (ingredients[0]?.id ?? '');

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

  async function handleDeleteIngredient(id: string) {
    setFeedback(null);
    const res = await fetch(`/api/ingredients/${id}`, { method: 'DELETE' });
    const json = await res.json();
    if (!res.ok || !json.success) {
      setFeedback({
        type: 'error',
        message: json.error ?? 'Gagal menghapus bahan baku.',
      });
      return;
    }
    await onRefresh();
  }

  async function handleDeleteBatch(id: string) {
    setFeedback(null);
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
  }

  return (
    <div className="space-y-6">
      {/* Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-sm text-slate-500">
            <span>Total Master Bahan</span>
            <Package className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-slate-900">
            {summary.totalIngredients}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-sm text-slate-500">
            <span>Batch Layak Pakai</span>
            <Warehouse className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-slate-900">
            {summary.usableBatchesCount}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-sm text-slate-500">
            <span>Bahan Stok Kritis</span>
            <AlertTriangle className="h-4 w-4 text-rose-500" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-rose-600">
            {summary.criticalIngredientsCount}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-sm text-slate-500">
            <span>Batch Kedaluwarsa</span>
            <Calendar className="h-4 w-4 text-amber-500" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-amber-600">
            {summary.expiredBatchesCount}
          </p>
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm ${
            feedback.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {feedback.message}
        </div>
      )}

      {/* Forms Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Form 1: Master Bahan Baku */}
        <form
          onSubmit={handleCreateIngredient}
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4"
        >
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              1. Tambah Master Bahan Baku
            </h2>
            <p className="text-xs text-slate-500">
              Daftarkan bahan segar (misal: Dada Ayam Fillet, Susu UHT) dan
              batas aman stoknya.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Nama Bahan
              </label>
              <input
                type="text"
                required
                value={ingName}
                onChange={(e) => setIngName(e.target.value)}
                placeholder="Contoh: Dada Ayam Fillet"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Satuan
              </label>
              <input
                type="text"
                required
                value={ingUnit}
                onChange={(e) => setIngUnit(e.target.value)}
                placeholder="kg / liter / ikat / gr"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Masa Simpan (Hari)
              </label>
              <input
                type="number"
                min={1}
                required
                value={ingShelfLife}
                onChange={(e) => setIngShelfLife(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Batas Aman / Safety Stock ({ingUnit || 'satuan'})
              </label>
              <input
                type="number"
                min={0}
                step="0.001"
                required
                value={ingSafetyStock}
                onChange={(e) => setIngSafetyStock(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={!supabaseConfigured || ingSubmitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            <Plus className="h-4 w-4" />
            {ingSubmitting ? 'Menyimpan...' : 'Simpan Bahan Baku'}
          </button>
        </form>

        {/* Form 2: Batch Stok Gudang */}
        <form
          onSubmit={handleCreateBatch}
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4"
        >
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              2. Catat Batch Stok Gudang / Kulkas
            </h2>
            <p className="text-xs text-slate-500">
              Setiap batch memiliki tanggal kedaluwarsa agar bahan basi tidak
              ikut terhitung layak pakai.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Pilih Bahan Baku
              </label>
              <select
                value={activeIngredientId}
                onChange={(e) => setBatchIngredientId(e.target.value)}
                disabled={ingredients.length === 0}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none disabled:bg-slate-100"
              >
                {ingredients.length === 0 ? (
                  <option value="">Belum ada master bahan baku</option>
                ) : (
                  ingredients.map((ing) => (
                    <option key={ing.id} value={ing.id}>
                      {ing.name} ({ing.unit})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Jumlah Masuk
              </label>
              <input
                type="number"
                min="0.001"
                step="0.001"
                required
                value={batchQty}
                onChange={(e) => setBatchQty(e.target.value)}
                placeholder="Contoh: 5"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Tanggal Kedaluwarsa
              </label>
              <input
                type="date"
                required
                value={batchExpiry}
                onChange={(e) => setBatchExpiry(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Lokasi Penyimpanan
              </label>
              <input
                type="text"
                required
                value={batchLocation}
                onChange={(e) => setBatchLocation(e.target.value)}
                placeholder="Kulkas Utama / Chiller"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Catatan (Opsional)
              </label>
              <input
                type="text"
                value={batchNotes}
                onChange={(e) => setBatchNotes(e.target.value)}
                placeholder="Batch pagi / supplier"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={
              !supabaseConfigured ||
              ingredients.length === 0 ||
              batchSubmitting
            }
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            <Plus className="h-4 w-4" />
            {batchSubmitting ? 'Menyimpan...' : 'Catat Batch Stok'}
          </button>
        </form>
      </div>

      {/* Audit Table */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Hasil Audit Stok Gudang
            </h2>
            <p className="text-xs text-slate-500">
              Menampilkan pemisahan stok layak pakai vs kedaluwarsa per tanggal
              referensi.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-slate-600">
              Tanggal Audit:
            </label>
            <input
              type="date"
              value={referenceDate}
              onChange={(e) => onReferenceDateChange(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
            />
          </div>
        </div>

        {auditItems.length === 0 ? (
          <div className="p-10 text-center">
            <Warehouse className="mx-auto h-10 w-10 text-slate-300" />
            <h3 className="mt-3 text-sm font-medium text-slate-900">
              Gudang masih kosong
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Belum ada data awal. Mulai dengan menambahkan Master Bahan Baku
              dan Batch Stok di form atas.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {auditItems.map((item) => {
              const badge = STATUS_BADGE[item.status];
              return (
                <div key={item.ingredient.id} className="p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2.5">
                        <h3 className="font-semibold text-slate-900">
                          {item.ingredient.name}
                        </h3>
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        Safety Stock: {item.ingredient.safety_stock}{' '}
                        {item.ingredient.unit} • Masa simpan standar:{' '}
                        {item.ingredient.shelf_life_days} hari
                      </p>
                    </div>

                    <div className="flex items-center gap-4">
                      <div className="text-right">
                        <p className="text-xs text-slate-500">
                          Layak Pakai / Kedaluwarsa
                        </p>
                        <p className="text-sm font-semibold text-slate-900">
                          <span className="text-emerald-700">
                            {item.usableStock} {item.ingredient.unit}
                          </span>{' '}
                          /{' '}
                          <span className="text-rose-600">
                            {item.expiredStock} {item.ingredient.unit}
                          </span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          handleDeleteIngredient(item.ingredient.id)
                        }
                        title="Hapus bahan baku"
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {item.batches.length === 0 ? (
                    <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
                      Belum ada batch stok tercatat untuk bahan ini.
                    </p>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-slate-200">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 text-slate-600">
                          <tr>
                            <th className="px-3 py-2 font-medium">Jumlah</th>
                            <th className="px-3 py-2 font-medium">
                              Kedaluwarsa
                            </th>
                            <th className="px-3 py-2 font-medium">Lokasi</th>
                            <th className="px-3 py-2 font-medium">Status</th>
                            <th className="px-3 py-2 text-right font-medium">
                              Aksi
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {item.batches.map((batch) => {
                            const bBadge = BATCH_BADGE[batch.status];
                            return (
                              <tr key={batch.id}>
                                <td className="px-3 py-2 font-medium text-slate-900">
                                  {batch.quantity} {item.ingredient.unit}
                                </td>
                                <td className="px-3 py-2 text-slate-600">
                                  {batch.expires_at} ({batch.daysUntilExpiry}{' '}
                                  hr)
                                </td>
                                <td className="px-3 py-2 text-slate-600">
                                  {batch.storage_location}
                                  {batch.notes ? ` — ${batch.notes}` : ''}
                                </td>
                                <td className="px-3 py-2">
                                  <span
                                    className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${bBadge.className}`}
                                  >
                                    {bBadge.label}
                                  </span>
                                </td>
                                <td className="px-3 py-2 text-right">
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteBatch(batch.id)}
                                    className="text-slate-400 hover:text-rose-600"
                                    title="Hapus batch"
                                  >
                                    <Trash2 className="inline h-3.5 w-3.5" />
                                  </button>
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
