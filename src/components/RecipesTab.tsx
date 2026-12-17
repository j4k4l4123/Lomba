'use client';

import { BookOpen, Plus, Trash2, UtensilsCrossed } from 'lucide-react';
import { useState } from 'react';
import type { Ingredient, MenuWithRecipe } from '@/lib/domain/types';

interface RecipesTabProps {
  supabaseConfigured: boolean;
  ingredients: Ingredient[];
  menus: MenuWithRecipe[];
  onRefresh: () => Promise<void>;
}

interface DraftRecipeRow {
  ingredientId: string;
  quantityPerPortion: string;
}

export function RecipesTab({
  supabaseConfigured,
  ingredients,
  menus,
  onRefresh,
}: RecipesTabProps) {
  const [menuName, setMenuName] = useState('');
  const [menuDesc, setMenuDesc] = useState('');
  const [rows, setRows] = useState<DraftRecipeRow[]>([
    { ingredientId: '', quantityPerPortion: '' },
  ]);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'error' | 'success';
    message: string;
  } | null>(null);

  function addRow() {
    setRows((prev) => [
      ...prev,
      { ingredientId: ingredients[0]?.id ?? '', quantityPerPortion: '' },
    ]);
  }

  function removeRow(index: number) {
    setRows((prev) => prev.filter((_, idx) => idx !== index));
  }

  function updateRow(
    index: number,
    field: keyof DraftRecipeRow,
    value: string,
  ) {
    setRows((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, [field]: value } : row)),
    );
  }

  async function handleCreateMenu(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);

    const preparedItems = rows
      .map((row) => ({
        ingredient_id: row.ingredientId || ingredients[0]?.id || '',
        quantity_per_portion: Number(row.quantityPerPortion),
      }))
      .filter((item) => item.ingredient_id && item.quantity_per_portion > 0);

    if (preparedItems.length === 0) {
      setFeedback({
        type: 'error',
        message: 'Isi minimal 1 bahan baku dengan takaran lebih dari 0.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/menus', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: menuName,
          description: menuDesc || null,
          recipe_items: preparedItems,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setFeedback({
          type: 'error',
          message: json.error ?? 'Gagal menyimpan menu & resep.',
        });
        return;
      }

      setMenuName('');
      setMenuDesc('');
      setRows([{ ingredientId: ingredients[0]?.id ?? '', quantityPerPortion: '' }]);
      setFeedback({
        type: 'success',
        message: 'Menu dan takaran resep (BOM) berhasil disimpan.',
      });
      await onRefresh();
    } catch {
      setFeedback({
        type: 'error',
        message: 'Terjadi kesalahan jaringan saat menyimpan menu.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteMenu(id: string) {
    setFeedback(null);
    const res = await fetch(`/api/menus/${id}`, { method: 'DELETE' });
    const json = await res.json();
    if (!res.ok || !json.success) {
      setFeedback({
        type: 'error',
        message: json.error ?? 'Gagal menghapus menu.',
      });
      return;
    }
    await onRefresh();
  }

  return (
    <div className="space-y-6">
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

      {ingredients.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <BookOpen className="mx-auto h-10 w-10 text-slate-300" />
          <h2 className="mt-3 text-sm font-semibold text-slate-900">
            Belum ada Master Bahan Baku
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Untuk menyusun resep (Bill of Materials), silakan tambahkan bahan
            baku terlebih dahulu di tab <strong>Audit Gudang</strong>.
          </p>
        </div>
      ) : (
        <form
          onSubmit={handleCreateMenu}
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4"
        >
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Tambah Menu & Takaran Resep (BOM per 1 Porsi)
            </h2>
            <p className="text-xs text-slate-500">
              Tentukan komposisi gramasi atau satuan bahan baku yang dibutuhkan
              untuk membuat 1 porsi menu.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Nama Menu
              </label>
              <input
                type="text"
                required
                value={menuName}
                onChange={(e) => setMenuName(e.target.value)}
                placeholder="Contoh: Ayam Geprek Original"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Deskripsi Singkat (Opsional)
              </label>
              <input
                type="text"
                value={menuDesc}
                onChange={(e) => setMenuDesc(e.target.value)}
                placeholder="Catatan resep / kategori menu"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-slate-700">
                Komposisi Bahan per 1 Porsi
              </label>
              <button
                type="button"
                onClick={addRow}
                className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200"
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Baris Bahan
              </button>
            </div>

            <div className="space-y-2">
              {rows.map((row, index) => {
                const selectedId = row.ingredientId || ingredients[0]?.id || '';
                const selectedIng = ingredients.find((i) => i.id === selectedId);
                return (
                  <div
                    key={index}
                    className="flex flex-col gap-2 sm:flex-row sm:items-center"
                  >
                    <select
                      value={selectedId}
                      onChange={(e) =>
                        updateRow(index, 'ingredientId', e.target.value)
                      }
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                    >
                      {ingredients.map((ing) => (
                        <option key={ing.id} value={ing.id}>
                          {ing.name} ({ing.unit})
                        </option>
                      ))}
                    </select>

                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min="0.001"
                        step="0.001"
                        required
                        value={row.quantityPerPortion}
                        onChange={(e) =>
                          updateRow(index, 'quantityPerPortion', e.target.value)
                        }
                        placeholder="Takaran / porsi"
                        className="w-40 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                      />
                      <span className="w-14 text-xs text-slate-500">
                        {selectedIng?.unit ?? ''}
                      </span>
                      {rows.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeRow(index)}
                          className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          title="Hapus baris"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <button
            type="submit"
            disabled={!supabaseConfigured || submitting}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            <Plus className="h-4 w-4" />
            {submitting ? 'Menyimpan...' : 'Simpan Menu & Resep'}
          </button>
        </form>
      )}

      {/* Registered Menus List */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-200 p-5">
          <h2 className="text-base font-semibold text-slate-900">
            Daftar Menu & Standar Resep ({menus.length})
          </h2>
        </div>

        {menus.length === 0 ? (
          <div className="p-10 text-center">
            <UtensilsCrossed className="mx-auto h-10 w-10 text-slate-300" />
            <h3 className="mt-3 text-sm font-medium text-slate-900">
              Belum ada menu terdaftar
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Tambahkan menu beserta takaran bahan per porsinya agar bisa
              dihitung di tab Kalkulasi Kebutuhan (BOM).
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-2">
            {menus.map((menu) => (
              <div
                key={menu.id}
                className="rounded-xl border border-slate-200 p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-slate-900">
                      {menu.name}
                    </h3>
                    {menu.description && (
                      <p className="text-xs text-slate-500">
                        {menu.description}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteMenu(menu.id)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    title="Hapus menu"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <ul className="space-y-1.5 rounded-lg bg-slate-50 p-3 text-xs">
                  {menu.recipe_items.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between text-slate-700"
                    >
                      <span>{item.ingredient?.name ?? 'Bahan'}</span>
                      <span className="font-medium text-slate-900">
                        {item.quantity_per_portion}{' '}
                        {item.ingredient?.unit ?? ''} / porsi
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
