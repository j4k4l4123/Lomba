'use client';

import {
  ArrowRight,
  BookOpen,
  Calculator,
  Plus,
  Search,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { Ingredient, MenuWithRecipe } from '@/lib/domain/types';

interface RecipesTabProps {
  supabaseConfigured: boolean;
  ingredients: Ingredient[];
  menus: MenuWithRecipe[];
  onRefresh: () => Promise<void>;
  onOpenAudit?: () => void;
  createOnOpen?: boolean;
  onOpenBom?: () => void;
}

interface DraftRecipeRow {
  localId: string;
  ingredientId: string;
  quantityPerPortion: string;
}

let nextRecipeRowId = 1;
function createRecipeRow(ingredientId = ''): DraftRecipeRow {
  const localId = `recipe-row-${nextRecipeRowId}`;
  nextRecipeRowId += 1;
  return { localId, ingredientId, quantityPerPortion: '' };
}

export function RecipesTab({
  supabaseConfigured,
  ingredients,
  menus,
  onRefresh,
  onOpenAudit,
  onOpenBom,
  createOnOpen = false,
}: RecipesTabProps) {
  const [showCreateForm, setShowCreateForm] = useState(createOnOpen);
  const [searchQuery, setSearchQuery] = useState('');
  const [menuName, setMenuName] = useState('');
  const [menuDesc, setMenuDesc] = useState('');
  const [rows, setRows] = useState<DraftRecipeRow[]>(() => [
    createRecipeRow(),
  ]);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'error' | 'success';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!showCreateForm) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowCreateForm(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showCreateForm]);

  const filteredMenus = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return menus;
    return menus.filter(
      (menu) =>
        menu.name.toLowerCase().includes(query) ||
        (menu.description ?? '').toLowerCase().includes(query) ||
        menu.recipe_items.some((item) =>
          (item.ingredient?.name ?? '').toLowerCase().includes(query),
        ),
    );
  }, [menus, searchQuery]);

  function addRow() {
    setRows((prev) => [...prev, createRecipeRow(ingredients[0]?.id ?? '')]);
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
      setRows([createRecipeRow(ingredients[0]?.id ?? '')]);
      setShowCreateForm(false);
      setFeedback({
        type: 'success',
        message: 'Menu dan resep berhasil disimpan.',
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

  async function handleDeleteMenu(id: string, name: string) {
    if (!window.confirm(`Hapus menu "${name}" beserta resepnya?`)) {
      return;
    }
    setFeedback(null);
    try {
      const res = await fetch(`/api/menus/${id}`, { method: 'DELETE' });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setFeedback({
          type: 'error',
          message: json.error ?? 'Gagal menghapus menu.',
        });
        return;
      }
      setFeedback({
        type: 'success',
        message: `Menu "${name}" berhasil dihapus.`,
      });
      await onRefresh();
    } catch {
      setFeedback({
        type: 'error',
        message: 'Terjadi kesalahan jaringan saat menghapus menu.',
      });
    }
  }

  return (
    <div className="space-y-5">
      {ingredients.length > 0 && (menus.length > 0 || showCreateForm) && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[220px] flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari menu atau bahan penyusun..."
              aria-label="Cari menu atau bahan"
              className="h-11 w-full rounded-xl border border-slate-300 bg-white pr-3 pl-9 text-sm text-slate-800 placeholder:text-slate-400 transition-[border-color,background-color] duration-150 focus:border-emerald-500 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {menus.length > 0 && onOpenBom && (
              <button
                type="button"
                onClick={onOpenBom}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 transition-[background-color,border-color] duration-150 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700"
              >
                <Calculator className="h-4 w-4" aria-hidden="true" />
                Hitung belanja
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowCreateForm((prev) => !prev)}
              aria-expanded={showCreateForm}
              disabled={!supabaseConfigured || ingredients.length === 0}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white shadow-xs transition-[background-color,transform] duration-150 hover:bg-emerald-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              {showCreateForm ? <X size={16} /> : <Plus size={16} />}
              {showCreateForm ? 'Tutup formulir' : 'Buat resep'}
            </button>
          </div>
        </div>
        )}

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

      {ingredients.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <BookOpen
            className="mx-auto h-10 w-10 text-slate-300"
            aria-hidden="true"
          />
          <h2 className="mt-3 text-sm font-bold text-slate-900">
            Belum ada bahan baku
          </h2>
          <p className="mx-auto mt-1 max-w-sm text-xs text-slate-500">
            Tambahkan minimal 1 bahan baku di Stok gudang terlebih dahulu
            sebelum menyusun takaran resep.
          </p>
          {onOpenAudit && (
            <button
              type="button"
              onClick={onOpenAudit}
              className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Tambah bahan
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      ) : (
        showCreateForm && (
          <form
            onSubmit={handleCreateMenu}
            className="animate-panel-enter space-y-4 rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Buat resep baru
                </h2>
                <p className="text-xs text-slate-500">
                  Gunakan takaran untuk satu porsi.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                aria-label="Tutup form buat menu"
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="menu-name"
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  Nama Menu <span aria-hidden="true">*</span>
                </label>
                <input
                  id="menu-name"
                  type="text"
                  required
                  value={menuName}
                  onChange={(e) => setMenuName(e.target.value)}
                  placeholder="Contoh: Ayam Geprek Original"
                  className="h-10 w-full rounded-xl border border-slate-300 px-3 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="menu-desc"
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  Deskripsi Singkat (Opsional)
                </label>
                <input
                  id="menu-desc"
                  type="text"
                  value={menuDesc}
                  onChange={(e) => setMenuDesc(e.target.value)}
                  placeholder="Catatan resep / kategori menu"
                  className="h-10 w-full rounded-xl border border-slate-300 px-3 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">
                  Komposisi Bahan per 1 Porsi
                </span>
                <button
                  type="button"
                  onClick={addRow}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-slate-100 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-200"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Tambah Bahan
                </button>
              </div>

              <div className="space-y-2">
                {rows.map((row, index) => {
                  const selectedId =
                    row.ingredientId || ingredients[0]?.id || '';
                  const selectedIng = ingredients.find(
                    (i) => i.id === selectedId,
                  );
                  return (
                    <div
                      key={row.localId}
                      className="flex flex-col gap-2 sm:flex-row sm:items-center"
                    >
                      <select
                        aria-label={`Pilih bahan ke-${index + 1}`}
                        value={selectedId}
                        onChange={(e) =>
                          updateRow(index, 'ingredientId', e.target.value)
                        }
                        className="h-10 flex-1 rounded-xl border border-slate-300 bg-white px-3 text-sm focus:border-emerald-500 focus:outline-none"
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
                          aria-label={`Takaran per porsi bahan ke-${index + 1}`}
                          value={row.quantityPerPortion}
                          onChange={(e) =>
                            updateRow(
                              index,
                              'quantityPerPortion',
                              e.target.value,
                            )
                          }
                          placeholder="Takaran / porsi"
                          className="tabular-nums h-10 w-40 rounded-xl border border-slate-300 px-3 text-sm focus:border-emerald-500 focus:outline-none"
                        />
                        <span className="w-14 text-xs font-medium text-slate-500">
                          {selectedIng?.unit ?? ''}
                        </span>
                        {rows.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeRow(index)}
                            aria-label={`Hapus baris bahan ke-${index + 1}`}
                            className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="h-10 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={!supabaseConfigured || submitting}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-600 px-5 text-xs font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-emerald-700 active:scale-[0.98] disabled:bg-slate-300"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                {submitting ? 'Menyimpan...' : 'Simpan Menu & Resep'}
              </button>
            </div>
          </form>
        )
      )}

      {/* Registered Menus Grid */}
      {ingredients.length > 0 && (!showCreateForm || menus.length > 0) && (
        <div className="panel">
          <div className="flex items-center justify-between border-b border-slate-200/80 px-5 py-4">
            <h2 className="text-lg font-semibold">
              Daftar resep{' '}
              <span className="tabular-nums text-slate-600">
                ({filteredMenus.length})
              </span>
            </h2>
          </div>

          {menus.length === 0 ? (
            <div className="p-12 text-center">
              <UtensilsCrossed
                className="mx-auto h-10 w-10 text-slate-300"
                aria-hidden="true"
              />
              <h3 className="mt-3 text-sm font-bold text-slate-900">
                Belum ada menu terdaftar
              </h3>
              <p className="mx-auto mt-1 max-w-sm text-xs text-slate-500">
                Tambahkan menu beserta takaran bahan per porsinya agar siap
                dihitung di Rencana belanja.
              </p>
              {ingredients.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowCreateForm(true)}
                  className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Buat Menu Pertama
                </button>
              )}
            </div>
          ) : filteredMenus.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              Tidak ada menu yang cocok dengan kata kunci &ldquo;{searchQuery}
              &rdquo;.
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {filteredMenus.map((menu) => (
                <div
                  key={menu.id}
                  className="grid items-start gap-2 p-5 sm:grid-cols-[2fr_3fr] sm:gap-8"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-base font-semibold text-slate-900">
                        {menu.name}
                      </h3>
                      {menu.description && (
                        <p className="mt-0.5 text-xs text-slate-500">
                          {menu.description}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteMenu(menu.id, menu.name)}
                      aria-label={`Hapus menu ${menu.name}`}
                      title="Hapus menu"
                      className="inline-flex h-9 w-10 shrink-0 items-center justify-center rounded-xl text-slate-400 transition-[background-color,color] duration-150 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>

                  <ul className="divide-y divide-slate-100 text-sm">
                    {menu.recipe_items.map((item) => (
                      <li
                        key={item.id}
                        className="flex items-center justify-between gap-3 py-1.5 text-slate-700"
                      >
                        <span>{item.ingredient?.name ?? 'Bahan'}</span>
                        <span className="tabular-nums font-semibold text-slate-900 text-right">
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
        )}
    </div>
  );
}
