'use client';

import { Calculator, CheckCircle2, ShoppingBag } from 'lucide-react';
import { useState } from 'react';
import type { BomCalculationResult, MenuWithRecipe } from '@/lib/domain/types';

interface BomCalculatorTabProps {
  supabaseConfigured: boolean;
  menus: MenuWithRecipe[];
  referenceDate: string;
}

export function BomCalculatorTab({
  supabaseConfigured,
  menus,
  referenceDate,
}: BomCalculatorTabProps) {
  const [portionsByMenu, setPortionsByMenu] = useState<Record<string, string>>(
    {},
  );
  const [calculating, setCalculating] = useState(false);
  const [result, setResult] = useState<BomCalculationResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleCalculate(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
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

  return (
    <div className="space-y-6">
      {menus.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <Calculator className="mx-auto h-10 w-10 text-slate-300" />
          <h2 className="mt-3 text-sm font-semibold text-slate-900">
            Belum ada menu untuk dihitung
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Buat minimal 1 menu beserta resepnya di tab{' '}
            <strong>Menu &amp; Resep (BOM)</strong> terlebih dahulu.
          </p>
        </div>
      ) : (
        <form
          onSubmit={handleCalculate}
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Simulasi Target Porsi &amp; Kalkulasi Belanja Bersih
              </h2>
              <p className="text-xs text-slate-500">
                Masukkan target produksi porsi per menu. Sistem otomatis
                mengurangi kebutuhan resep dengan stok gudang layak pakai per{' '}
                <strong>{referenceDate}</strong>.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {menus.map((menu) => (
              <div
                key={menu.id}
                className="rounded-lg border border-slate-200 p-3 space-y-2"
              >
                <label className="block text-sm font-medium text-slate-900">
                  {menu.name}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={portionsByMenu[menu.id] ?? ''}
                    onChange={(e) =>
                      setPortionsByMenu((prev) => ({
                        ...prev,
                        [menu.id]: e.target.value,
                      }))
                    }
                    placeholder="0"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  />
                  <span className="text-xs text-slate-500">porsi</span>
                </div>
              </div>
            ))}
          </div>

          {errorMsg && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={!supabaseConfigured || calculating}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            <Calculator className="h-4 w-4" />
            {calculating
              ? 'Menghitung BOM...'
              : 'Hitung Kebutuhan Belanja Bersih'}
          </button>
        </form>
      )}

      {/* Results */}
      {result && (
        <div className="rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-5">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Hasil Breakdown Kebutuhan Bahan Baku (BOM)
              </h3>
              <p className="text-xs text-slate-500">
                Total rencana: {result.totalPortionsPlanned} porsi dari{' '}
                {result.totalMenusPlanned} menu (Tanggal audit:{' '}
                {result.referenceDate})
              </p>
            </div>
          </div>

          {result.items.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Masukkan jumlah porsi lebih dari 0 pada salah satu menu lalu klik
              tombol hitung.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs text-slate-600">
                  <tr>
                    <th className="px-4 py-3 font-medium">Bahan Baku</th>
                    <th className="px-4 py-3 font-medium">Kebutuhan Total</th>
                    <th className="px-4 py-3 font-medium">
                      Stok Layak Pakai
                    </th>
                    <th className="px-4 py-3 font-medium">
                      Kedaluwarsa Diabaikan
                    </th>
                    <th className="px-4 py-3 font-medium">
                      Kebutuhan Belanja Bersih
                    </th>
                    <th className="px-4 py-3 font-medium">Rincian Menu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {result.items.map((item) => (
                    <tr key={item.ingredientId} className="align-top">
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {item.ingredientName}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {item.totalRequired} {item.unit}
                      </td>
                      <td className="px-4 py-3 text-emerald-700 font-medium">
                        {item.usableStock} {item.unit}
                      </td>
                      <td className="px-4 py-3 text-rose-600">
                        {item.expiredStockIgnored} {item.unit}
                      </td>
                      <td className="px-4 py-3">
                        {item.netPurchaseNeeded > 0 ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 ring-1 ring-inset ring-amber-200">
                            <ShoppingBag className="h-3.5 w-3.5" />
                            Beli {item.netPurchaseNeeded} {item.unit}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Stok Cukup (Sisa {item.projectedRemaining}{' '}
                            {item.unit})
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        <ul className="space-y-1">
                          {item.contributions.map((c) => (
                            <li key={c.menuId}>
                              {c.menuName}: {c.portions} ×{' '}
                              {c.quantityPerPortion} ={' '}
                              <strong>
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
