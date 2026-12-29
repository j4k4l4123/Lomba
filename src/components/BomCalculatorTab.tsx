'use client';

import {
  ArrowRight,
  Calculator,
  CheckCircle2,
  RotateCcw,
  ShoppingBag,
  Sparkles,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { BomCalculationResult, MenuWithRecipe } from '@/lib/domain/types';

interface BomCalculatorTabProps {
  storageReady: boolean;
  forecastPortions?: Record<string, string>;
  onForecast?: () => void;
  onDraft?: (result: BomCalculationResult) => void;
  menus: MenuWithRecipe[];
  referenceDate: string;
  onOpenRecipes?: () => void;
}

export function BomCalculatorTab({
  storageReady,
  forecastPortions,
  onForecast,
  onDraft,
  menus,
  referenceDate,
  onOpenRecipes,
}: BomCalculatorTabProps) {
  const [portionsByMenu, setPortionsByMenu] = useState<Record<string, string>>(
    forecastPortions ?? {},
  );
  const [calculating, setCalculating] = useState(false);
  const resultsRef = useRef<HTMLDivElement>(null);
  const [calculation, setResult] = useState<BomCalculationResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const result = calculation?.referenceDate === referenceDate ? calculation : null;
  useEffect(() => {
    if (result) {
      resultsRef.current?.focus({ preventScroll: true });
      resultsRef.current?.scrollIntoView({ block: 'start' });
    }
  }, [result]);

  const totalInputPortions = menus.reduce(
    (acc, menu) => acc + (Number(portionsByMenu[menu.id] ?? 0) || 0),
    0,
  );

  function incrementPortions(menuId: string, delta: number) {
    setResult(null);
    setPortionsByMenu((prev) => {
      const current = Number(prev[menuId] ?? 0) || 0;
      return { ...prev, [menuId]: String(Math.max(0, current + delta)) };
    });
  }

  function fillQuickSample() {
    const next: Record<string, string> = {};
    menus.forEach((menu, index) => {
      next[menu.id] = String(index === 0 ? 80 : index === 1 ? 50 : 40);
    });
    setResult(null);
    setPortionsByMenu(next);
  }

  function resetInputs() {
    setPortionsByMenu({});
    setResult(null);
    setErrorMsg(null);
  }

  async function handleCalculate(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setResult(null);
    setCalculating(true);

    try {
      const portionsPayload = menus.map((menu) => ({
        menuId: menu.id,
        portions: Number(portionsByMenu[menu.id] ?? 0) || 0,
      }));

      const res = await fetch('/api/bom/calculate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          portions: portionsPayload,
          referenceDate,
        }),
      });
      const json = await res.json();

      if (!res.ok || !json.success) {
        setErrorMsg(json.error ?? 'Gagal menghitung kalkulasi BOM.');
        return;
      }

      setResult(json.data as BomCalculationResult);
    } catch {
      setErrorMsg('Terjadi kesalahan jaringan saat menghitung BOM.');
    } finally {
      setCalculating(false);
    }
  }

  const itemsToBuyCount =
    result?.items.filter((i) => i.netPurchaseNeeded > 0).length ?? 0;

  return (
    <div className="space-y-5">
      {forecastPortions && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-900">
          <p>Rencana dari prediksi <strong>{new Date(referenceDate).toLocaleDateString('id-ID', {
            dateStyle: 'long', timeZone: 'Asia/Jakarta',
          })}</strong>. Periksa porsi sebelum menghitung belanja. Stok dinilai pada tanggal ini.</p>
          <button className="toolbar-button" type="button" onClick={onForecast}>Kembali ke prediksi</button>
        </div>
      )}
      {menus.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
          <Calculator
            className="mx-auto h-10 w-10 text-slate-300"
            aria-hidden="true"
          />
          <h2 className="mt-3 text-sm font-bold text-slate-900">
            Belum ada menu untuk dihitung
          </h2>
          <p className="mx-auto mt-1 max-w-sm text-xs text-slate-500">
            Buat minimal 1 menu beserta resepnya di halaman{' '}
            <strong>Menu &amp; Resep</strong> terlebih dahulu.
          </p>
          {onOpenRecipes && (
            <button
              type="button"
              onClick={onOpenRecipes}
              className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Ke Menu &amp; Resep
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      ) : (
        <form
          onSubmit={handleCalculate}
          className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Target porsi per menu
              </h2>
              <p className="text-xs text-slate-500">
Isi jumlah porsi yang akan dibuat. Stok layak pakai akan dikurangi dari kebutuhan bahan.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={calculating}
                onClick={fillQuickSample}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 text-xs font-semibold text-emerald-800 transition-[background-color] duration-150 hover:bg-emerald-100"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                Isi contoh
              </button>
              <button
                type="button"
                disabled={calculating}
                onClick={resetInputs}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Reset
              </button>
            </div>
          </div>

          <fieldset disabled={calculating} className="min-w-0 divide-y divide-slate-200 border-t border-slate-200">
            {menus.map((menu) => {
              const inputId = `bom-portion-${menu.id}`;
              return (
                <div
                  key={menu.id}
                  className="grid grid-cols-1 items-center gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_10rem_12rem] sm:gap-5"
                >
                  <div>
                    <label
                      htmlFor={inputId}
                      className="block text-sm font-bold wrap-anywhere text-slate-900"
                    >
                      {menu.name}
                    </label>
                    <p className="text-xs text-slate-500">
                      {menu.recipe_items.length} bahan
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      id={inputId}
                      type="number"
                      min={0}
                      step={1}
                      value={portionsByMenu[menu.id] ?? ''}
                      onChange={(e) => {
                        setResult(null);
                        setPortionsByMenu((prev) => ({
                          ...prev,
                          [menu.id]: e.target.value,
                        }));
                      }}
                      placeholder="0"
                      className="tabular-nums h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none"
                    />
                    <span className="shrink-0 text-xs font-medium text-slate-500">
                      porsi
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {[10, 25, 50].map((step) => (
                      <button
                        key={step}
                        type="button"
                        aria-label={`Tambah ${step} porsi ${menu.name}`}
                        onClick={() => incrementPortions(menu.id, step)}
                        className="tabular-nums flex-1 rounded-lg border border-slate-200 bg-white py-1 text-xs font-semibold text-slate-600 transition-[background-color,border-color,color] duration-150 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700"
                      >
                        +{step}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </fieldset>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
            >
              {errorMsg}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
            <p className="tabular-nums text-xs text-slate-600">
              Total{' '}
              <strong className="text-slate-900">
                {totalInputPortions} porsi
              </strong>
            </p>
            <button
              type="submit"
              disabled={!storageReady || calculating || totalInputPortions <= 0}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-600 px-5 text-xs font-semibold text-white shadow-xs transition-[background-color,transform] duration-150 hover:bg-emerald-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-600"
            >
              <Calculator className="h-4 w-4" aria-hidden="true" />
              {calculating
                ? 'Menghitung…'
                : 'Hitung belanja'}
            </button>
          </div>
        </form>
      )}

      {/* Results */}
      {result && (
        <div ref={resultsRef} tabIndex={-1} role="region" aria-label="Daftar belanja" className="animate-panel-enter rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 p-5">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Daftar belanja
              </h3>
              <p className="tabular-nums text-xs text-slate-500">
                {result.totalPortionsPlanned} porsi dari{' '}
                {result.totalMenusPlanned} menu • Tanggal audit{' '}
                <time className="whitespace-nowrap" dateTime={result.referenceDate}>
                  {new Date(result.referenceDate).toLocaleDateString('id-ID', { dateStyle: 'medium', timeZone: 'UTC' })}
                </time>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="tabular-nums rounded-full bg-amber-50 px-3 py-1 font-semibold text-amber-800 ring-1 ring-inset ring-amber-200">
                {itemsToBuyCount} bahan perlu dibeli
              </span>
              <span className="tabular-nums rounded-full bg-emerald-50 px-3 py-1 font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200">
                {result.items.length - itemsToBuyCount} stok cukup
              </span>
              {itemsToBuyCount > 0 && onDraft && (
                <button type="button" className="primary-button" onClick={() => onDraft(result)}>
                  Buat draf pembelian <ArrowRight size={16} />
                </button>
              )}
            </div>
          </div>

          {result.items.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Masukkan jumlah porsi lebih dari 0 pada salah satu menu lalu klik
              tombol hitung.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="responsive-table w-full text-left text-sm">
                <thead className="bg-slate-50/90 text-xs text-slate-600">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Bahan Baku</th>
                    <th className="px-4 py-3 font-semibold">Butuh Total</th>
                    <th className="px-4 py-3 font-semibold">Stok Layak</th>
                    <th className="px-4 py-3 font-semibold">Kedaluwarsa</th>
                    <th className="px-4 py-3 font-semibold">Perlu dibeli</th>
                    <th className="px-4 py-3 font-semibold">Rincian Menu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80">
                  {result.items.map((item) => (
                    <tr
                      key={item.ingredientId}
                      className="align-top hover:bg-slate-50/50"
                    >
                      <td data-label="Bahan" className="px-4 py-3 font-bold text-slate-900">
                        {item.ingredientName}
                      </td>
                      <td data-label="Kebutuhan" className="tabular-nums px-4 py-3 text-slate-700">
                        {item.totalRequired} {item.unit}
                      </td>
                      <td data-label="Stok layak" className="tabular-nums px-4 py-3 font-semibold text-emerald-700">
                        {item.usableStock} {item.unit}
                      </td>
                      <td data-label="Kedaluwarsa" className="tabular-nums px-4 py-3 text-rose-600">
                        {item.expiredStockIgnored} {item.unit}
                      </td>
                      <td data-label="Perlu dibeli" className="px-4 py-3">
                        {item.netPurchaseNeeded > 0 ? (
                          <span className="tabular-nums inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-800 ring-1 ring-inset ring-amber-200">
                            <ShoppingBag
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            Beli {item.netPurchaseNeeded} {item.unit}
                          </span>
                        ) : (
                          <span className="tabular-nums inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700 ring-1 ring-inset ring-emerald-200">
                            <CheckCircle2
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            Cukup (Sisa {item.projectedRemaining} {item.unit})
                          </span>
                        )}
                      </td>
                      <td data-label="Menu" className="px-4 py-3 text-xs text-slate-600">
                        <ul className="space-y-1">
                          {item.contributions.map((c) => (
                            <li key={c.menuId} className="tabular-nums">
                              {c.menuName}: {c.portions} ×{' '}
                              {c.quantityPerPortion} ={' '}
                              <strong className="text-slate-900">
                                {c.subtotalRequired} {item.unit}
                              </strong>
                            </li>
                          ))}
                        </ul>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
